// T1-127: la exportación completa sobre una sola foto de la base (la transacción del llamador) y sin credenciales
// en el archivo aunque se pidan los datos reservados (REQ-PLA-011, técnico 9.2.6; ADR 0015).
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { ErrorDeExportacion, exportarEsquema, exportarEsquemaCompleto, type Manifiesto } from "./exportacion.ts";
import { crearDb, type Kysely, sql } from "./index.ts";
import { type BaseDePrueba, crearBaseDePrueba } from "./pruebas.ts";

let base: BaseDePrueba;
let db: Kysely<Record<string, never>>;
let temporal: string;

beforeAll(async () => {
  base = await crearBaseDePrueba();
  db = crearDb(base.pool);
  temporal = await mkdtemp(path.join(tmpdir(), "crm-exportacion-trx-"));
  await sql`
    create schema foto_a;
    create table foto_a.sucesos (id int primary key, titulo text);
    insert into foto_a.sucesos values (1, 'Arrollamiento');
    create schema foto_b;
    create table foto_b.registros (id int primary key, detalle text);
    insert into foto_b.registros values (1, 'primero');

    create schema cred;
    create table cred.suscripciones (
      id int primary key,
      url text,
      secreto text,
      token text,
      clave text,
      contacto text
    );
    comment on column cred.suscripciones.token is 'credencial: token de acceso';
    comment on column cred.suscripciones.clave is 'credenciales del proveedor';
    comment on column cred.suscripciones.contacto is 'reservado';
    insert into cred.suscripciones values (1, 'https://ejemplo.test/hook', 'secreto-hmac-1', 'token-1', 'clave-1', 'Ana Gómez');
  `.execute(db);
});

afterAll(async () => {
  await base?.cerrar();
  if (temporal) await rm(temporal, { recursive: true, force: true });
});

let carpetas = 0;
const carpetaNueva = () => path.join(temporal, `exportacion-${++carpetas}`);
const filasDe = (manifiesto: Manifiesto, tabla: string) => manifiesto.tablas.find((t) => t.tabla === tabla)?.filas;

describe("exportarEsquemaCompleto dentro de una transacción del llamador", () => {
  it("REQ-PLA-011: dos esquemas exportados en la misma transacción no ven una escritura de otra conexión entre ambos", async () => {
    const [a, b] = await db
      .transaction()
      .setIsolationLevel("repeatable read")
      .setAccessMode("read only")
      .execute(async (trx) => {
        const a = await exportarEsquemaCompleto(trx, { esquema: "foto_a", destino: carpetaNueva() });
        // Otra conexión del pool (la transacción tiene la suya) escribe en los dos esquemas.
        await sql`insert into foto_b.registros values (2, 'segundo'); insert into foto_a.sucesos values (2, 'Otro')`.execute(
          db,
        );
        const b = await exportarEsquemaCompleto(trx, { esquema: "foto_b", destino: carpetaNueva(), formato: "json" });
        return [a, b] as const;
      });

    expect(filasDe(a, "sucesos")).toBe(1);
    expect(filasDe(b, "registros")).toBe(1);
    // Fuera de la foto la escritura sí está: la exportación no abrió una transacción propia.
    const fuera = await exportarEsquemaCompleto(db, { esquema: "foto_b", destino: carpetaNueva() });
    expect(filasDe(fuera, "registros")).toBe(2);
  });

  it("REQ-PLA-011: también acepta una transacción SERIALIZABLE de solo lectura", async () => {
    const manifiesto = await db
      .transaction()
      .setIsolationLevel("serializable")
      .setAccessMode("read only")
      .execute((trx) => exportarEsquemaCompleto(trx, { esquema: "foto_a", destino: carpetaNueva() }));
    expect(manifiesto.tablas.map((t) => t.tabla)).toEqual(["sucesos"]);
  });

  it("REQ-PLA-011: una transacción READ COMMITTED hace fallar la exportación", async () => {
    const intento = db
      .transaction()
      .setIsolationLevel("read committed")
      .setAccessMode("read only")
      .execute((trx) => exportarEsquemaCompleto(trx, { esquema: "foto_a", destino: carpetaNueva() }));
    await expect(intento).rejects.toBeInstanceOf(ErrorDeExportacion);
    await expect(intento).rejects.toThrow(/read committed/i);
  });

  it("REQ-PLA-011: una transacción de escritura hace fallar la exportación", async () => {
    const intento = db
      .transaction()
      .setIsolationLevel("repeatable read")
      .execute((trx) => exportarEsquemaCompleto(trx, { esquema: "foto_a", destino: carpetaNueva() }));
    await expect(intento).rejects.toBeInstanceOf(ErrorDeExportacion);
    await expect(intento).rejects.toThrow(/solo lectura/);
  });

  it("REQ-PLA-011: exportarEsquema también usa la transacción del llamador y la valida", async () => {
    const filtros = { sucesos: { condicion: { enAlias: () => sql<boolean>`true` } } };
    const manifiesto = await db
      .transaction()
      .setIsolationLevel("repeatable read")
      .setAccessMode("read only")
      .execute((trx) => exportarEsquema(trx, { esquema: "foto_a", destino: carpetaNueva(), filtros }));
    expect(manifiesto.tablas.map((t) => t.tabla)).toEqual(["sucesos"]);

    const intento = db
      .transaction()
      .execute((trx) => exportarEsquema(trx, { esquema: "foto_a", destino: carpetaNueva(), filtros }));
    await expect(intento).rejects.toBeInstanceOf(ErrorDeExportacion);
  });

  it("REQ-PLA-011: el formato fijo de la exportación no queda aplicado en la transacción del llamador", async () => {
    const despues = await db
      .transaction()
      .setIsolationLevel("repeatable read")
      .setAccessMode("read only")
      .execute(async (trx) => {
        await sql`set local timezone = 'America/Argentina/Buenos_Aires'; set local datestyle = 'SQL, DMY'`.execute(trx);
        await exportarEsquemaCompleto(trx, { esquema: "foto_a", destino: carpetaNueva() });
        const { rows } = await sql<{
          zona: string;
          estilo: string;
        }>`select current_setting('timezone') as zona, current_setting('datestyle') as estilo`.execute(trx);
        return rows[0];
      });
    expect(despues).toEqual({ zona: "America/Argentina/Buenos_Aires", estilo: "SQL, DMY" });
  });
});

describe("exportación fallida dentro de la transacción del llamador", () => {
  it("REQ-PLA-011: si la exportación falla, la transacción del llamador sigue usable y con su configuración", async () => {
    const despues = await db
      .transaction()
      .setIsolationLevel("repeatable read")
      .setAccessMode("read only")
      .execute(async (trx) => {
        await sql`set local timezone = 'America/Argentina/Buenos_Aires'`.execute(trx);
        const intento = exportarEsquemaCompleto(trx, {
          esquema: "cred",
          destino: carpetaNueva(),
          credenciales: ["suscripciones.no_existe"],
        });
        await expect(intento).rejects.toBeInstanceOf(ErrorDeExportacion);
        const { rows } = await sql<{ zona: string }>`select current_setting('timezone') as zona`.execute(trx);
        return rows[0]?.zona;
      });
    expect(despues).toBe("America/Argentina/Buenos_Aires");
  });
});

describe("exportación sin credenciales", () => {
  const leer = (carpeta: string, archivo: string) => readFile(path.join(carpeta, archivo), "utf8");

  for (const formato of ["csv", "json"] as const) {
    it(`REQ-PLA-011: las columnas de credenciales no salen en ${formato.toUpperCase()} ni con incluirReservados`, async () => {
      const carpeta = carpetaNueva();
      const manifiesto = await exportarEsquemaCompleto(db, {
        esquema: "cred",
        destino: carpeta,
        formato,
        incluirReservados: true,
        credenciales: ["suscripciones.secreto"],
      });

      const contenido = await leer(carpeta, `suscripciones.${formato}`);
      expect(contenido).not.toContain("secreto-hmac-1");
      expect(contenido).not.toContain("token-1");
      expect(contenido).not.toContain("clave-1");
      expect(contenido).toContain("Ana Gómez");
      expect(manifiesto.tablas[0]?.columnas).toEqual(["id", "url", "contacto"]);
      expect(manifiesto.excluidos.credenciales).toEqual([
        "suscripciones.clave",
        "suscripciones.secreto",
        "suscripciones.token",
      ]);
      const enDisco = await leer(carpeta, "manifiesto.json");
      expect(enDisco).not.toContain("secreto-hmac-1");
      expect(enDisco).not.toContain("token-1");
    });
  }

  it("REQ-PLA-011: sin incluirReservados las credenciales van aparte de las columnas reservadas", async () => {
    const manifiesto = await exportarEsquemaCompleto(db, {
      esquema: "cred",
      destino: carpetaNueva(),
      credenciales: ["suscripciones.secreto"],
    });
    expect(manifiesto.tablas[0]?.columnas).toEqual(["id", "url"]);
    expect(manifiesto.excluidos).toEqual({
      tablas: [],
      columnas: ["suscripciones.contacto"],
      credenciales: ["suscripciones.clave", "suscripciones.secreto", "suscripciones.token"],
      // T1-152: la exportación completa siempre lista las tablas sin permiso, aunque no haya ninguna.
      tablasSinPermiso: [],
    });
  });

  it("REQ-PLA-011: una credencial que no existe en el esquema hace fallar la exportación", async () => {
    const intento = exportarEsquemaCompleto(db, {
      esquema: "cred",
      destino: carpetaNueva(),
      credenciales: ["suscripciones.no_existe"],
    });
    await expect(intento).rejects.toBeInstanceOf(ErrorDeExportacion);
    await expect(intento).rejects.toThrow(/suscripciones\.no_existe/);
  });
});
