// Credencial del migrador (ADR 0011, T0-40): las migraciones corren con DATABASE_URL_MIGRACION, nunca en producción
// con la credencial de la aplicación.
import { execFile } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { describe, expect, it } from "vitest";
import { migrarMonorepo, urlDeMigracion } from "./index.ts";
import { crearBaseDePrueba } from "./pruebas.ts";

const bin = fileURLToPath(new URL("../bin/migrar.ts", import.meta.url));

function dbMigrar(entorno: Record<string, string | undefined>) {
  const { DATABASE_URL: _, DATABASE_URL_MIGRACION: __, NODE_ENV: ___, ...heredado } = process.env;
  return promisify(execFile)(process.execPath, ["--import", "tsx", bin], {
    cwd: path.dirname(path.dirname(bin)),
    env: { ...heredado, ...entorno },
  });
}

describe("credencial de migración", () => {
  it("REQ-PLA-003: usa DATABASE_URL_MIGRACION cuando está", () => {
    const avisos: string[] = [];
    const url = urlDeMigracion(
      { DATABASE_URL_MIGRACION: "postgres://migrador@h/b", DATABASE_URL: "postgres://app@h/b", NODE_ENV: "production" },
      (aviso) => avisos.push(aviso),
    );
    expect(url).toBe("postgres://migrador@h/b");
    expect(avisos).toEqual([]);
  });

  it("REQ-PLA-003: en desarrollo y tests, sin DATABASE_URL_MIGRACION cae a DATABASE_URL con un aviso", () => {
    const avisos: string[] = [];
    expect(
      urlDeMigracion({ DATABASE_URL: "postgres://app@h/b", DATABASE_URL_MIGRACION: "" }, (a) => avisos.push(a)),
    ).toBe("postgres://app@h/b");
    expect(avisos).toHaveLength(1);
    expect(avisos[0]).toMatch(/DATABASE_URL_MIGRACION/);
  });

  it("REQ-PLA-003: en producción, sin DATABASE_URL_MIGRACION se niega a migrar", () => {
    expect(() => urlDeMigracion({ DATABASE_URL: "postgres://app@h/b", NODE_ENV: "production" }, () => {})).toThrow(
      /DATABASE_URL_MIGRACION/,
    );
  });

  it("sin ninguna de las dos falla con un mensaje claro", () => {
    expect(() => urlDeMigracion({}, () => {})).toThrow(/DATABASE_URL/);
  });

  it("REQ-PLA-003: migrarMonorepo(raiz) abre su propio pool con la credencial del migrador y lo cierra", async () => {
    const base = await crearBaseDePrueba();
    try {
      const raiz = fileURLToPath(new URL("../../../", import.meta.url));
      const aplicadas = await migrarMonorepo(raiz, { entorno: { DATABASE_URL_MIGRACION: base.urlMigrador } });

      expect(aplicadas.length).toBeGreaterThan(0);
      const { rows } = await base.pool.query<{ dueno: string }>(
        "select pg_get_userbyid(relowner) as dueno from pg_class where oid = 'plataforma.migraciones'::regclass",
      );
      expect(rows).toEqual([{ dueno: "crm_migrador" }]);
    } finally {
      await base.cerrar();
    }
  });

  it("REQ-PLA-003: db:migrar migra el monorepo real como crm_migrador con DATABASE_URL_MIGRACION", async () => {
    const base = await crearBaseDePrueba();
    try {
      // DATABASE_URL apunta a una base que no existe: si db:migrar la usara, fallaría.
      const inexistente = new URL(base.url);
      inexistente.pathname = "/crm_no_existe";
      const { stdout, stderr } = await dbMigrar({
        DATABASE_URL: inexistente.toString(),
        DATABASE_URL_MIGRACION: base.urlMigrador,
      });

      expect(stdout).toMatch(/migraciones: [1-9]\d* aplicada\(s\)/);
      expect(stderr).not.toMatch(/DATABASE_URL_MIGRACION/);
      const { rows } = await base.pool.query<{ dueno: string }>(
        "select distinct pg_get_userbyid(nspowner) as dueno from pg_namespace where nspname in ('plataforma', 'red')",
      );
      expect(rows).toEqual([{ dueno: "crm_migrador" }]);
    } finally {
      await base.cerrar();
    }
  });

  it("REQ-PLA-003: db:migrar en producción sin DATABASE_URL_MIGRACION termina con error y no migra", async () => {
    const base = await crearBaseDePrueba();
    try {
      await expect(dbMigrar({ DATABASE_URL: base.url, NODE_ENV: "production" })).rejects.toMatchObject({
        code: 1,
        stderr: expect.stringMatching(/DATABASE_URL_MIGRACION/),
      });
      const { rows } = await base.pool.query("select to_regclass('plataforma.migraciones') as tabla");
      expect(rows[0]?.tabla).toBeNull();
    } finally {
      await base.cerrar();
    }
  });
});
