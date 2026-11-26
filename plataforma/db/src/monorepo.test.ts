import { execFile } from "node:child_process";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { descubrirFuentes, migrarMonorepo } from "./index.ts";
import { type BaseDePrueba, crearBaseDePrueba } from "./pruebas.ts";

let base: BaseDePrueba;
let raiz: string;

/** Un paquete del monorepo de prueba: carpeta, nombre, dependencias @crm y sus migraciones. */
async function paquete(carpeta: string, nombre: string, dependencias: string[], migraciones?: Record<string, string>) {
  const dir = path.join(raiz, carpeta);
  await mkdir(dir, { recursive: true });
  const deps = Object.fromEntries(dependencias.map((d) => [d, "workspace:*"]));
  await writeFile(path.join(dir, "package.json"), JSON.stringify({ name: nombre, dependencies: deps }));
  if (!migraciones) return;
  await mkdir(path.join(dir, "db", "migraciones"), { recursive: true });
  for (const [archivo, sql] of Object.entries(migraciones)) {
    await writeFile(path.join(dir, "db", "migraciones", archivo), sql);
  }
}

beforeAll(async () => {
  base = await crearBaseDePrueba();
  raiz = await mkdtemp(path.join(tmpdir(), "crm-monorepo-"));
  await paquete("plataforma/nucleo", "@crm/nucleo", []);
  await paquete("plataforma/red", "@crm/red", ["@crm/nucleo"], {
    "0001-ramales.sql": "create table ramales (id text primary key);",
  });
  await paquete("plataforma/auditoria", "@crm/auditoria", [], {
    "0001-registros.sql": "create table registros (id bigint primary key);",
  });
  await paquete("modulos/material-rodante", "@crm/material-rodante", ["@crm/sucesos"], {
    "0001-vehiculos.sql": "create table vehiculos (id text primary key, suceso text references sucesos.sucesos (id));",
  });
  await paquete("modulos/sucesos", "@crm/sucesos", ["@crm/red", "@crm/auditoria"], {
    "0001-sucesos.sql": "create table sucesos (id text primary key, ramal text references red.ramales (id));",
    "0002-km.sql": "alter table sucesos add column km numeric;",
  });
  await paquete("modulos/sin-base", "@crm/sin-base", ["@crm/red"]);
});

afterAll(async () => {
  await base?.cerrar();
  if (raiz) await rm(raiz, { recursive: true, force: true });
});

describe("migraciones de todo el monorepo", () => {
  it("REQ-PLA-002: descubre db/migraciones de cada paquete, con su esquema, después de las de sus dependencias", async () => {
    const fuentes = await descubrirFuentes(raiz);

    expect(fuentes.map((f) => f.esquema)).toEqual(["auditoria", "red", "sucesos", "material_rodante"]);
    expect(fuentes[2]?.carpeta).toBe(path.join(raiz, "modulos", "sucesos", "db", "migraciones"));
  });

  it("REQ-PLA-002: aplica las migraciones de todos los paquetes en una única base, cada uno en su esquema", async () => {
    const aplicadas = await migrarMonorepo(base.pool, raiz);

    expect(aplicadas.map((m) => `${m.esquema}/${m.nombre}`)).toEqual([
      "auditoria/0001-registros.sql",
      "red/0001-ramales.sql",
      "sucesos/0001-sucesos.sql",
      "sucesos/0002-km.sql",
      "material_rodante/0001-vehiculos.sql",
    ]);
    const { rows } = await base.pool.query<{ tabla: string }>(
      "select to_regclass('material_rodante.vehiculos')::text as tabla",
    );
    expect(rows[0]?.tabla).toBe("material_rodante.vehiculos");
  });

  it("rechaza dos paquetes que reclaman el mismo esquema", async () => {
    const otra = await mkdtemp(path.join(tmpdir(), "crm-duplicado-"));
    try {
      for (const carpeta of ["plataforma/red", "modulos/red"]) {
        await mkdir(path.join(otra, carpeta, "db", "migraciones"), { recursive: true });
        await writeFile(path.join(otra, carpeta, "package.json"), JSON.stringify({ name: `@crm/${carpeta}` }));
      }
      await expect(descubrirFuentes(otra)).rejects.toThrow(/esquema "red"/);
    } finally {
      await rm(otra, { recursive: true, force: true });
    }
  });

  it("db:migrar corre sobre el monorepo real contra DATABASE_URL", async () => {
    // Base propia: la compartida ya tiene registradas las migraciones del monorepo de mentira (red/0001-ramales,
    // auditoria/0001-registros…). Si un paquete real migra el mismo esquema, el migrador ve una migración
    // aplicada sin archivo y se niega a arrancar, con razón (lo encontró T0-07).
    const propia = await crearBaseDePrueba();
    try {
      const bin = fileURLToPath(new URL("../bin/migrar.ts", import.meta.url));
      const { stdout } = await promisify(execFile)(process.execPath, ["--import", "tsx", bin], {
        cwd: path.dirname(path.dirname(bin)),
        env: { ...process.env, DATABASE_URL: propia.url },
      });

      expect(stdout).toMatch(/migraciones: \d+ aplicada\(s\)/);
      const segunda = await promisify(execFile)(process.execPath, ["--import", "tsx", bin], {
        cwd: path.dirname(path.dirname(bin)),
        env: { ...process.env, DATABASE_URL: propia.url },
      });
      expect(segunda.stdout).toMatch(/migraciones: 0 aplicada\(s\)/);
    } finally {
      await propia.cerrar();
    }
  });
});
