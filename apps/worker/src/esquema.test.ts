// Cómo deja el worker la base al arrancar (ADR 0011): en producción no migra, solo comprueba con la credencial de
// la aplicación (crm_app) que el despliegue ya migró; en desarrollo migra para no sumar pasos. Contra bases efímeras
// reales con los tres roles de `@crm/db/pruebas` y un monorepo de juguete en una carpeta temporal.
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { type BaseDePrueba, crearBaseDePrueba } from "@crm/db/pruebas";
import pino from "pino";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Configuracion } from "./configuracion.ts";
import { EsquemaDesactualizado, prepararEsquema } from "./esquema.ts";

let raiz: string;
const bases: BaseDePrueba[] = [];

beforeAll(async () => {
  raiz = await mkdtemp(path.join(tmpdir(), "crm-worker-esquema-"));
  const carpeta = path.join(raiz, "plataforma", "red");
  await mkdir(path.join(carpeta, "db", "migraciones"), { recursive: true });
  await writeFile(path.join(carpeta, "package.json"), JSON.stringify({ name: "@crm/red" }));
  await writeFile(
    path.join(carpeta, "db", "migraciones", "0001-ramales.sql"),
    "create table ramales (id text primary key);",
  );
});

afterAll(async () => {
  await Promise.all(bases.map((b) => b.cerrar()));
  if (raiz) await rm(raiz, { recursive: true, force: true });
});

async function nuevaBase() {
  const base = await crearBaseDePrueba();
  bases.push(base);
  return base;
}

/** Un log de pino real que guarda cada línea para poder leer los avisos. */
function logEnMemoria() {
  const lineas: { level: number; msg: string }[] = [];
  const log = pino({ level: "info" }, { write: (linea: string) => void lineas.push(JSON.parse(linea)) });
  const avisos = () => lineas.filter((l) => l.level === 40).map((l) => l.msg);
  return { log, lineas, avisos };
}

function configuracion(cambios: Partial<Configuracion>): Configuracion {
  return {
    produccion: false,
    databaseUrl: "postgres://sin-usar@localhost/sin-usar",
    databaseUrlMigracion: undefined,
    despachoCadaMs: 1000,
    sondeoSegundos: 2,
    cronSegundos: 30,
    apagadoMaxMs: 30_000,
    nivelDeLog: "silent",
    ...cambios,
  };
}

async function existeTabla(base: BaseDePrueba) {
  const { rows } = await base.pool.query<{ tabla: string | null }>("select to_regclass('red.ramales')::text as tabla");
  return rows[0]?.tabla !== null;
}

async function duenoDelEsquema(base: BaseDePrueba, esquema: string) {
  const { rows } = await base.pool.query<{ dueno: string }>(
    "select nspowner::regrole::text as dueno from pg_namespace where nspname = $1",
    [esquema],
  );
  return rows[0]?.dueno;
}

describe("esquema al arrancar el worker", () => {
  it("REQ-PLA-003: en producción, con migraciones pendientes, no migra y falla con un mensaje claro", async () => {
    const base = await nuevaBase();
    const { log } = logEnMemoria();

    const preparacion = prepararEsquema({
      configuracion: configuracion({ produccion: true, databaseUrl: base.urlApp }),
      pool: base.poolApp,
      raiz,
      log,
    });

    await expect(preparacion).rejects.toBeInstanceOf(EsquemaDesactualizado);
    await expect(preparacion).rejects.toThrow(
      "El esquema de la base no está al día: falta 1 migración (red/0001-ramales.sql). En producción el worker no " +
        "migra (ADR 0011): corré `pnpm --filter @crm/db db:migrar` con DATABASE_URL_MIGRACION antes de levantarlo.",
    );
    await preparacion.catch((error: EsquemaDesactualizado) =>
      expect(error.pendientes.map((m) => `${m.esquema}/${m.nombre}`)).toEqual(["red/0001-ramales.sql"]),
    );
    expect(await existeTabla(base)).toBe(false);
  });

  it("REQ-PLA-003: en producción, con el esquema al día, arranca sin migrar y comprueba con la credencial de la aplicación", async () => {
    const base = await nuevaBase();
    await base.migrar(raiz);
    const { log, avisos } = logEnMemoria();

    const aplicadas = await prepararEsquema({
      configuracion: configuracion({ produccion: true, databaseUrl: base.urlApp }),
      pool: base.poolApp,
      raiz,
      log,
    });

    expect(aplicadas).toEqual([]);
    expect(avisos()).toEqual([]);
  });

  it("REQ-PLA-003: en producción no usa DATABASE_URL_MIGRACION aunque esté en el entorno, y avisa", async () => {
    const base = await nuevaBase();
    const { log, avisos } = logEnMemoria();

    await expect(
      prepararEsquema({
        configuracion: configuracion({
          produccion: true,
          databaseUrl: base.urlApp,
          databaseUrlMigracion: base.urlMigrador,
        }),
        pool: base.poolApp,
        raiz,
        log,
      }),
    ).rejects.toBeInstanceOf(EsquemaDesactualizado);

    expect(await existeTabla(base)).toBe(false);
    expect(avisos()).toEqual([
      "El worker no usa DATABASE_URL_MIGRACION en producción (ADR 0011): migrar es un paso del despliegue; sacala de su entorno",
    ]);
  });

  it("REQ-PLA-003: en desarrollo, sin DATABASE_URL_MIGRACION, migra con la credencial de desarrollo y avisa", async () => {
    const base = await nuevaBase();
    const { log, avisos, lineas } = logEnMemoria();

    const aplicadas = await prepararEsquema({
      configuracion: configuracion({ databaseUrl: base.url }),
      pool: base.pool,
      raiz,
      log,
    });

    expect(aplicadas.map((m) => `${m.esquema}/${m.nombre}`)).toEqual(["red/0001-ramales.sql"]);
    expect(await existeTabla(base)).toBe(true);
    expect(avisos()).toEqual([
      "Aviso: falta DATABASE_URL_MIGRACION; se migra con DATABASE_URL (solo en desarrollo y tests, ADR 0011)",
    ]);
    expect(lineas.find((l) => l.msg === "migraciones aplicadas")).toMatchObject({ migraciones: 1 });
  });

  it("REQ-PLA-003: en desarrollo, con DATABASE_URL_MIGRACION, migra con la credencial del migrador", async () => {
    const base = await nuevaBase();
    const { log, avisos } = logEnMemoria();

    await prepararEsquema({
      configuracion: configuracion({ databaseUrl: base.url, databaseUrlMigracion: base.urlMigrador }),
      pool: base.pool,
      raiz,
      log,
    });

    expect(await existeTabla(base)).toBe(true);
    expect(await duenoDelEsquema(base, "red")).toBe("crm_migrador");
    expect(avisos()).toEqual([]);
  });
});
