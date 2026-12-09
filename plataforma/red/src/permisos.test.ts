// Permisos de crm_app sobre el esquema red (ADR 0011; ADR 0009 §1; T1-230), con la base migrada como crm_migrador
// (`base.migrar()`), la red sembrada con la credencial dueña (`base.db`) y leída como crm_app (`base.dbApp`). La API
// atiende como crm_app, y toda ruta que ubica por ramal y km lee la red: crm_app la lee igual que la dueña, pero no
// puede escribirla (ninguna ruta de la API escribe la red todavía) y no tiene en el esquema nada más que USAGE.
import { enTransaccion, type Kysely, sql } from "@crm/db";
import { type BaseDePrueba, crearBaseDePrueba } from "@crm/db/pruebas";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { darDeAltaLinea, darDeAltaRamal, registrarEstacion } from "./escritura.ts";
import { fuenteDeMigracionesRed } from "./migraciones.ts";
import {
  type EjeDePrueba,
  type EsquemaDePrueba,
  ejeGeodesico,
  FECHA,
  posicionGeodesica,
  sembrarRamal,
  VIGENTE_DESDE,
} from "./pruebas.test-utils.ts";
import { coordenadaAKm, exigirRamal, kmACoordenada, tramoEntre } from "./ubicacion.ts";

/** Las tablas de la red que leen la API y los módulos: crm_app solo las lee. */
const TABLAS = ["lineas", "ramales", "ejes", "puntos_fijos", "calibracion", "estaciones", "km_de_estaciones"] as const;

/** Una columna de cada tabla, para armar un `update` que no cambie nada. */
const COLUMNA: Record<(typeof TABLAS)[number], string> = {
  lineas: "nombre",
  ramales: "nombre",
  ejes: "ramal",
  puntos_fijos: "km",
  calibracion: "fraccion",
  estaciones: "nombre",
  km_de_estaciones: "km",
};

let base: BaseDePrueba<EsquemaDePrueba>;
let duena: Kysely<EsquemaDePrueba>;
let app: Kysely<EsquemaDePrueba>;
let eje: EjeDePrueba;

beforeAll(async () => {
  base = await crearBaseDePrueba<EsquemaDePrueba>();
  await base.migrar([fuenteDeMigracionesRed]);
  duena = base.db;
  app = base.dbApp;
  await duena.transaction().execute((trx) => darDeAltaLinea(trx, { codigo: "prueba", nombre: "Línea de prueba" }));
  eje = await ejeGeodesico(duena, { lon: -60, lat: -32 }, [
    { azimut: 0, largoKm: 6 },
    { azimut: 30, largoKm: 4 },
  ]);
  await sembrarRamal(duena, { id: "prueba-app", eje, kmInicial: 100 });
  await duena.transaction().execute(async (trx) => {
    await registrarEstacion(trx, { ramal: "prueba-app", nombre: "Dos", km: 102, vigenteDesde: VIGENTE_DESDE });
    await registrarEstacion(trx, { ramal: "prueba-app", nombre: "Siete", km: 107, vigenteDesde: VIGENTE_DESDE });
  });
});

afterAll(async () => {
  await base?.cerrar();
});

/** Código de error de PostgreSQL de una promesa que debe fallar. */
async function codigoDe(promesa: Promise<unknown>): Promise<string | undefined> {
  const error = await promesa.then(
    () => undefined,
    (e: unknown) => e,
  );
  return (error as { code?: string } | undefined)?.code;
}

describe("crm_app lee la red", () => {
  it("REQ-PLA-007: como crm_app, exigirRamal encuentra el ramal y rechaza uno inexistente igual que la dueña", async () => {
    await expect(exigirRamal(app, "prueba-app")).resolves.toBeUndefined();
    await expect(exigirRamal(app, "no-existe")).rejects.toMatchObject({ codigo: "no-encontrado" });
    await expect(exigirRamal(duena, "no-existe")).rejects.toMatchObject({ codigo: "no-encontrado" });
  });

  it("REQ-PLA-007: como crm_app, kmACoordenada da las mismas coordenadas WGS84 y POSGAR 07 que con la dueña", async () => {
    // Lee ejes, puntos_fijos y calibracion, y llama a red.faja_posgar07 y a PostGIS (EXECUTE de PUBLIC).
    const consulta = { ramal: "prueba-app", km: 104.25, fecha: FECHA };
    const comoApp = await kmACoordenada(app, consulta);
    expect(comoApp).toMatchObject({ sinEje: false, posgar07: { faja: 5, epsg: 5347 } });
    expect(comoApp).toEqual(await kmACoordenada(duena, consulta));
  });

  it("REQ-PLA-007: como crm_app, coordenadaAKm da el mismo km y desvío que con la dueña", async () => {
    const coordenada = { wgs84: await posicionGeodesica(duena, eje, 7.5) };
    const consulta = { ramal: "prueba-app", coordenada, fecha: FECHA };
    const comoApp = await coordenadaAKm(app, consulta);
    expect(comoApp.km).toBeCloseTo(107.5, 2);
    expect(comoApp).toEqual(await coordenadaAKm(duena, consulta));
  });

  it("REQ-PLA-007: como crm_app, tramoEntre da la misma geometría, longitud y estaciones que con la dueña", async () => {
    const consulta = { ramal: "prueba-app", kmDesde: 101, kmHasta: 108, fecha: FECHA };
    const comoApp = await tramoEntre(app, consulta);
    expect(comoApp.estaciones.map((e) => e.nombre)).toEqual(["Dos", "Siete"]);
    expect(comoApp.geometria).not.toBeNull();
    expect(comoApp).toEqual(await tramoEntre(duena, consulta));
  });
});

describe("crm_app no escribe la red", () => {
  it.each(
    TABLAS.flatMap((tabla) => [
      [`insert en ${tabla}`, `insert into red.${tabla} default values`],
      [`update en ${tabla}`, `update red.${tabla} set ${COLUMNA[tabla]} = ${COLUMNA[tabla]}`],
      [`delete en ${tabla}`, `delete from red.${tabla}`],
      [`truncate en ${tabla}`, `truncate red.${tabla} cascade`],
    ]),
  )("REQ-PLA-007: como crm_app, %s falla con permiso denegado", async (_caso, sentencia) => {
    expect(await codigoDe(base.poolApp.query(sentencia)), sentencia).toBe("42501");
  });

  it("REQ-PLA-007: como crm_app, darDeAltaRamal dentro de la transacción falla con permiso denegado y no deja nada", async () => {
    const intento = enTransaccion(app, (trx) =>
      darDeAltaRamal(trx, { id: "prueba-intruso", linea: "prueba", nombre: "Ramal intruso" }),
    );
    expect(await codigoDe(intento)).toBe("42501");
    const { rows } = await sql`select 1 from red.ramales where id = 'prueba-intruso'`.execute(duena);
    expect(rows).toEqual([]);
  });
});

describe("el catálogo no le da a crm_app más que la lectura", () => {
  it("REQ-PLA-007: USAGE sobre el esquema red y no CREATE", async () => {
    const { rows } = await sql<{ usage: boolean; create: boolean }>`
      select has_schema_privilege('crm_app', 'red', 'USAGE') as usage,
             has_schema_privilege('crm_app', 'red', 'CREATE') as create`.execute(duena);
    expect(rows[0]).toEqual({ usage: true, create: false });
  });

  it.each(TABLAS)("REQ-PLA-007: sobre red.%s, SELECT y ningún otro privilegio", async (tabla) => {
    const { rows } = await sql<Record<string, boolean>>`
      select has_table_privilege('crm_app', ${`red.${tabla}`}, 'SELECT') as select,
             has_table_privilege('crm_app', ${`red.${tabla}`}, 'INSERT') as insert,
             has_table_privilege('crm_app', ${`red.${tabla}`}, 'UPDATE') as update,
             has_table_privilege('crm_app', ${`red.${tabla}`}, 'DELETE') as delete,
             has_table_privilege('crm_app', ${`red.${tabla}`}, 'TRUNCATE') as truncate,
             has_table_privilege('crm_app', ${`red.${tabla}`}, 'REFERENCES') as references,
             has_table_privilege('crm_app', ${`red.${tabla}`}, 'TRIGGER') as trigger,
             has_any_column_privilege('crm_app', ${`red.${tabla}`}, 'INSERT') as insert_columna,
             has_any_column_privilege('crm_app', ${`red.${tabla}`}, 'UPDATE') as update_columna`.execute(duena);
    expect(rows[0]).toEqual({
      select: true,
      insert: false,
      update: false,
      delete: false,
      truncate: false,
      references: false,
      trigger: false,
      insert_columna: false,
      update_columna: false,
    });
  });

  it("REQ-PLA-007: ningún privilegio sobre las secuencias identity del esquema red", async () => {
    const { rows } = await sql<{ secuencia: string; usage: boolean; select: boolean; update: boolean }>`
      select c.relname as secuencia,
             has_sequence_privilege('crm_app', c.oid, 'USAGE') as usage,
             has_sequence_privilege('crm_app', c.oid, 'SELECT') as select,
             has_sequence_privilege('crm_app', c.oid, 'UPDATE') as update
        from pg_class c
       where c.relkind = 'S' and c.relnamespace = 'red'::regnamespace
       order by c.relname`.execute(duena);
    // Las identity de estaciones, ejes, puntos_fijos y km_de_estaciones.
    expect(rows).toHaveLength(4);
    for (const fila of rows) expect(fila, fila.secuencia).toMatchObject({ usage: false, select: false, update: false });
  });

  it("REQ-PLA-007: el esquema red no abre tablas nuevas a crm_app por defecto", async () => {
    const { rows } = await sql<{ cantidad: number }>`
      select count(*)::int as cantidad from pg_default_acl d
       where d.defaclnamespace = 'red'::regnamespace`.execute(duena);
    expect(rows[0]?.cantidad).toBe(0);
  });
});
