import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { ErrorDeMigracion, huellaDe } from "./migrador.ts";
import { type BaseDePrueba, crearBaseDePrueba } from "./pruebas.ts";

async function existeBase(nombre: string) {
  const cliente = new pg.Client({ connectionString: process.env.DATABASE_URL });
  await cliente.connect();
  try {
    const { rowCount } = await cliente.query("select 1 from pg_database where datname = $1", [nombre]);
    return rowCount === 1;
  } finally {
    await cliente.end();
  }
}

describe("base de prueba efímera", () => {
  it("crea una base propia con PostGIS y la borra al cerrar", async () => {
    const base = await crearBaseDePrueba();
    try {
      expect(await existeBase(base.nombre)).toBe(true);
      expect(new URL(base.url).pathname).toBe(`/${base.nombre}`);
      const { rows } = await base.pool.query<{ version: string }>("select postgis_version() as version");
      expect(rows[0]?.version).toMatch(/^3\./);
    } finally {
      await base.cerrar();
    }

    expect(await existeBase(base.nombre)).toBe(false);
  });

  it("cada llamada usa una base distinta, así los archivos de test corren en paralelo sin pisarse", async () => {
    const [a, b] = await Promise.all([crearBaseDePrueba(), crearBaseDePrueba()]);
    try {
      expect(a.nombre).toMatch(/^crm_prueba_\d{10}_[0-9a-f]{16}$/);
      expect(new Set([a.nombre, b.nombre]).size).toBe(2);
    } finally {
      await Promise.all([a.cerrar(), b.cerrar()]);
    }
  });

  it("al cerrar espera a que se vayan las conexiones que todavía están abiertas", async () => {
    const base = await crearBaseDePrueba();
    const rezagada = new pg.Client({ connectionString: base.url });
    await rezagada.connect();

    const cierre = base.cerrar();
    setTimeout(() => void rezagada.end(), 150);
    await cierre;

    expect(await existeBase(base.nombre)).toBe(false);
  });

  // PostgreSQL espera 5 s a que se vayan las otras sesiones antes de rechazar el DROP DATABASE.
  it("si una conexión no se cierra nunca, cerrar falla en lugar de colgarse", { timeout: 15_000 }, async () => {
    const base = await crearBaseDePrueba();
    const colgada = new pg.Client({ connectionString: base.url });
    await colgada.connect();
    try {
      await expect(base.cerrar()).rejects.toMatchObject({ code: "55006" });
    } finally {
      await colgada.end();
      const admin = new pg.Client({ connectionString: process.env.DATABASE_URL });
      await admin.connect();
      await admin.query(`drop database if exists "${base.nombre}"`);
      await admin.end();
    }
  });

  it("sin DATABASE_URL falla con un mensaje claro", async () => {
    await expect(crearBaseDePrueba({ urlBase: "" })).rejects.toThrow(/DATABASE_URL/);
  });
});

// T1-183: un test que necesita filas que una migración posterior rechaza (T1-180) migra hasta una versión, carga
// los datos y después migra el resto. Solo existe en `BaseDePrueba.migrar`; el migrador de producción no tiene tope.
describe("base de prueba migrada hasta una versión", () => {
  const archivos = {
    "0001-tabla.sql": "create table cosas (id int primary key);",
    "0002-columna.sql": "alter table cosas add column nombre text;",
    "0003-obligatoria.sql": "alter table cosas alter column nombre set not null;",
    "0004-indice.sql": "create index cosas_nombre on cosas (nombre);",
  };
  let base: BaseDePrueba;
  let temporal: string;

  async function carpetaCon(nombre: string, contenido: Record<string, string>) {
    const carpeta = path.join(temporal, nombre);
    await mkdir(carpeta, { recursive: true });
    for (const [archivo, texto] of Object.entries(contenido)) await writeFile(path.join(carpeta, archivo), texto);
    return carpeta;
  }

  async function registradas(esquema: string) {
    const { rows } = await base.pool.query<{ nombre: string; huella: string }>(
      "select nombre, huella from plataforma.migraciones where esquema = $1 order by id",
      [esquema],
    );
    return rows;
  }

  beforeAll(async () => {
    base = await crearBaseDePrueba();
    temporal = await mkdtemp(path.join(tmpdir(), "crm-hasta-"));
  });

  afterAll(async () => {
    await base?.cerrar();
    if (temporal) await rm(temporal, { recursive: true, force: true });
  });

  it("REQ-PLA-011: hasta 0002 deja aplicadas 0001 y 0002; la llamada siguiente sin tope aplica el resto y respeta las huellas", async () => {
    const carpeta = await carpetaCon("hasta", archivos);

    const primeras = await base.migrar([{ esquema: "hasta_prueba", carpeta, hasta: "0002" }]);
    expect(primeras.map((m) => m.nombre)).toEqual(["0001-tabla.sql", "0002-columna.sql"]);
    expect(await registradas("hasta_prueba")).toEqual([
      { nombre: "0001-tabla.sql", huella: huellaDe(archivos["0001-tabla.sql"]) },
      { nombre: "0002-columna.sql", huella: huellaDe(archivos["0002-columna.sql"]) },
    ]);
    // Entre una y otra se cargan filas que la 0003 no aceptaría tal cual.
    await base.pool.query("insert into hasta_prueba.cosas (id, nombre) values (1, 'uno')");

    const resto = await base.migrar([{ esquema: "hasta_prueba", carpeta }]);
    expect(resto.map((m) => m.nombre)).toEqual(["0003-obligatoria.sql", "0004-indice.sql"]);
    expect(await registradas("hasta_prueba")).toEqual(
      Object.entries(archivos).map(([nombre, texto]) => ({ nombre, huella: huellaDe(texto) })),
    );
    const { rows } = await base.pool.query("select id, nombre from hasta_prueba.cosas");
    expect(rows).toEqual([{ id: 1, nombre: "uno" }]);
  });

  it("REQ-PLA-011: con tope igual rechaza arrancar si una migración ya aplicada cambió", async () => {
    const carpeta = await carpetaCon("hasta_alterada", archivos);
    await base.migrar([{ esquema: "hasta_alterada", carpeta, hasta: "0001" }]);
    await writeFile(path.join(carpeta, "0001-tabla.sql"), "create table cosas (id bigint primary key);");

    await expect(base.migrar([{ esquema: "hasta_alterada", carpeta, hasta: "0002" }])).rejects.toThrow(
      /hasta_alterada\/0001-tabla\.sql cambió después de aplicarse/,
    );
    expect((await registradas("hasta_alterada")).map((m) => m.nombre)).toEqual(["0001-tabla.sql"]);
  });

  it("REQ-PLA-011: un tope que no es una versión de la carpeta falla sin aplicar nada", async () => {
    const carpeta = await carpetaCon("hasta_inexistente", archivos);
    for (const hasta of ["0009", "2", "0002-columna.sql"]) {
      await expect(base.migrar([{ esquema: "hasta_inexistente", carpeta, hasta }])).rejects.toBeInstanceOf(
        ErrorDeMigracion,
      );
    }
    const { rows } = await base.pool.query("select to_regnamespace('hasta_inexistente') is null as sin_esquema");
    expect(rows[0]).toEqual({ sin_esquema: true });
  });
});
