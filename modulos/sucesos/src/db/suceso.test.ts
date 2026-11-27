// Las tablas del suceso, sus relojes, avisos y comunicaciones contra una base efímera real (ADR 0006): ningún
// registro se borra, cada uno lleva su fecha de conservación, los datos personales reservados viven aparte y la
// autorización por recurso tiene empresa, línea y ramal en el suceso.
import type { Insertable } from "@crm/db";
import { type BaseDePrueba, crearBaseDePrueba } from "@crm/db/pruebas";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { conservarHasta } from "../dominio/conservacion.ts";
import type { TablasDeSucesos } from "./esquema.ts";
import { fuenteDeMigracionesSucesos } from "./migraciones.ts";

let base: BaseDePrueba<TablasDeSucesos>;

const SUCESO = "suc_00000000-0000-4000-8000-000000000001";
const OTRO_SUCESO = "suc_00000000-0000-4000-8000-000000000002";
const PERSONA = "per_00000000-0000-4000-8000-000000000001";
const RELOJ = "rel_00000000-0000-4000-8000-000000000001";
const AVISO = "avi_00000000-0000-4000-8000-000000000001";
const COMUNICACION = "com_00000000-0000-4000-8000-000000000001";
const CONSERVAR = conservarHasta({ finDeConcesion: "2077-02-28" });

/** Las tablas de registros del esquema: todas rechazan el borrado y llevan su fecha de conservación. */
const TABLAS = [
  "sucesos",
  "personas_del_suceso",
  "relojes_del_suceso",
  "avisos_del_suceso",
  "comunicaciones_del_suceso",
] as const;

/** Las que cuelgan del suceso: guardan su id y se autorizan a través de él. */
const HIJAS = TABLAS.filter((t) => t !== "sucesos");

const suceso = (id: string, numero: string): Insertable<TablasDeSucesos["sucesos.sucesos"]> => ({
  id,
  numero,
  empresa_id: "concesionaria",
  linea: "belgrano",
  ramal: "c3",
  km: "138.420",
  clase: "accidente",
  categoria: "descarrilamiento",
  subtipo: null,
  gravedad: "accidente_leve",
  registro: "accidentes",
  hora_suceso: "2027-04-10T08:15:00-03:00",
  hora_conocimiento: "2027-04-10T08:20:00-03:00",
  con_terceros: false,
  interrumpe: true,
  afecta_via_principal: true,
  registrado_por: "usuario:operador",
  conservar_hasta: CONSERVAR,
});

beforeAll(async () => {
  base = await crearBaseDePrueba<TablasDeSucesos>();
  await base.migrar([fuenteDeMigracionesSucesos]);
  // Con los tipos de Kysely del módulo y como crm_app: lo mismo que harán los casos de uso.
  await base.dbApp.insertInto("sucesos.sucesos").values(suceso(SUCESO, "BEL-2027-0001")).execute();
  await base.dbApp
    .insertInto("sucesos.personas_del_suceso")
    .values({
      id: PERSONA,
      suceso_id: SUCESO,
      rol: "conductor",
      nombre: "Juan Pérez",
      documento: "20123456",
      legajo: "L-4512",
      conservar_hasta: CONSERVAR,
      registrado_por: "usuario:operador",
    })
    .execute();
  await base.dbApp
    .insertInto("sucesos.relojes_del_suceso")
    .values({
      id: RELOJ,
      suceso_id: SUCESO,
      clave: "hecho_relevante",
      tipo: "hecho_relevante",
      inicio: "2027-04-10T08:20:00-03:00",
      vence: "2027-04-11T08:20:00-03:00",
      conservar_hasta: CONSERVAR,
    })
    .execute();
  await base.dbApp
    .insertInto("sucesos.avisos_del_suceso")
    .values({
      id: AVISO,
      suceso_id: SUCESO,
      tipo: "derivacion",
      destino: "policia",
      motivo: "Descarrilamiento con interrupción",
      norma: "SO-PE-001 V.2",
      obligatorio: true,
      conservar_hasta: CONSERVAR,
      registrado_por: "usuario:operador",
    })
    .execute();
  await base.dbApp
    .insertInto("sucesos.comunicaciones_del_suceso")
    .values({
      id: COMUNICACION,
      suceso_id: SUCESO,
      tipo: "hecho_relevante",
      destinatario: "cnrt",
      canal: "correo",
      asunto: "Hecho relevante: descarrilamiento en C3 km 138,420",
      texto: "Se informa el descarrilamiento…",
      huella: "a".repeat(64),
      conservar_hasta: CONSERVAR,
      registrado_por: "usuario:operador",
    })
    .execute();
});

afterAll(() => base?.cerrar());

describe("tablas del suceso", () => {
  it.each(TABLAS)("REQ-SUC-016: la base rechaza el DELETE y el TRUNCATE en sucesos.%s", async (tabla) => {
    await expect(base.pool.query(`delete from sucesos.${tabla}`)).rejects.toMatchObject({
      code: "42501",
      message: expect.stringContaining("no admite DELETE"),
    });
    await expect(base.pool.query(`truncate sucesos.${tabla} cascade`)).rejects.toMatchObject({
      code: "42501",
      message: expect.stringContaining("no admite TRUNCATE"),
    });
    const { rows } = await base.pool.query(`select count(*)::int as n from sucesos.${tabla}`);
    expect(rows[0]?.n).toBeGreaterThan(0);
  });

  it("REQ-SUC-016: la aplicación tampoco puede borrar: ni siquiera tiene el permiso", async () => {
    for (const tabla of TABLAS) {
      const { rows } = await base.pool.query(
        "select has_table_privilege('crm_app', $1, 'DELETE') as borra, has_table_privilege('crm_app', $1, 'INSERT') as agrega",
        [`sucesos.${tabla}`],
      );
      expect(rows[0], tabla).toEqual({ borra: false, agrega: true });
    }
    await expect(base.dbApp.deleteFrom("sucesos.sucesos").where("id", "=", SUCESO).execute()).rejects.toMatchObject({
      code: "42501",
    });
  });

  it("REQ-SUC-016: cada registro lleva su fecha de conservación obligatoria", async () => {
    const { rows } = await base.pool.query(
      `select table_name, is_nullable, data_type from information_schema.columns
        where table_schema = 'sucesos' and column_name = 'conservar_hasta' and table_name = any($1)
        order by table_name`,
      [[...TABLAS]],
    );
    // Las tablas del expediente (0003) las cubre expediente.test.ts, que además exige la columna en todo el esquema.
    expect(rows).toEqual([...TABLAS].sort().map((t) => ({ table_name: t, is_nullable: "NO", data_type: "date" })));
    const sinFecha = { ...suceso(OTRO_SUCESO, "BEL-2027-0002"), conservar_hasta: undefined };
    await expect(
      base.dbApp
        .insertInto("sucesos.sucesos")
        .values(sinFecha as never)
        .execute(),
    ).rejects.toMatchObject({
      code: "23502",
    });
  });

  it("REQ-SUC-016: la fecha de conservación se puede extender pero nunca acortar", async () => {
    await expect(
      base.dbApp
        .updateTable("sucesos.sucesos")
        .set({ conservar_hasta: "2080-01-01" })
        .where("id", "=", SUCESO)
        .execute(),
    ).rejects.toMatchObject({ code: "42501", message: expect.stringContaining("no se acorta") });
    await expect(
      base.dbApp
        .updateTable("sucesos.avisos_del_suceso")
        .set({ conservar_hasta: "2080-01-01" })
        .where("id", "=", AVISO)
        .execute(),
    ).rejects.toMatchObject({ code: "42501", message: expect.stringContaining("no se acorta") });
    await base.dbApp
      .updateTable("sucesos.sucesos")
      .set({ conservar_hasta: "2097-02-28" })
      .where("id", "=", SUCESO)
      .execute();
    const fila = await base.dbApp
      .selectFrom("sucesos.sucesos")
      .select((eb) => eb.cast<string>("conservar_hasta", "text").as("conservar"))
      .where("id", "=", SUCESO)
      .executeTakeFirstOrThrow();
    expect(fila.conservar).toBe("2097-02-28");
  });

  it("la ubicación es ramal y km, nunca solo un texto: sin ramal o sin km no entra", async () => {
    const { ramal: _sinRamal, ...sinRamal } = suceso(OTRO_SUCESO, "BEL-2027-0002");
    await expect(
      base.dbApp
        .insertInto("sucesos.sucesos")
        .values(sinRamal as never)
        .execute(),
    ).rejects.toMatchObject({ code: "23502" });
    await expect(
      base.dbApp
        .insertInto("sucesos.sucesos")
        .values({ ...suceso(OTRO_SUCESO, "BEL-2027-0002"), km: "-1" })
        .execute(),
    ).rejects.toMatchObject({ code: "23514" });
    const { rows } = await base.pool.query(
      `select column_name from information_schema.columns
        where table_schema = 'sucesos' and table_name = 'sucesos' and column_name in ('ramal', 'km', 'ubicacion')`,
    );
    expect(rows.map((r) => r.column_name).sort()).toEqual(["km", "ramal"]);
  });

  it("el suceso lleva empresa, línea y ramal con índice para autorizar por recurso (contrato 7.2.10.2)", async () => {
    const { rows } = await base.pool.query(
      "select indexdef from pg_indexes where schemaname = 'sucesos' and tablename = 'sucesos'",
    );
    expect(rows.map((r) => r.indexdef)).toContainEqual(expect.stringMatching(/\(empresa_id, linea, ramal\)/));
  });

  it("la empresa de un suceso no cambia nunca, aunque el código lo intentara", async () => {
    await expect(
      base.dbApp.updateTable("sucesos.sucesos").set({ empresa_id: "otra" }).where("id", "=", SUCESO).execute(),
    ).rejects.toMatchObject({ code: "42501", message: expect.stringContaining("la empresa de un registro") });
    await base.dbApp.updateTable("sucesos.sucesos").set({ estado: "informado" }).where("id", "=", SUCESO).execute();
  });

  it.each(HIJAS)("sucesos.%s cuelga del suceso por su id y no se pasa a otro suceso", async (tabla) => {
    const { rows } = await base.pool.query(
      `select ccu.table_name as referida, ccu.column_name as columna
         from information_schema.table_constraints tc
         join information_schema.constraint_column_usage ccu using (constraint_schema, constraint_name)
        where tc.table_schema = 'sucesos' and tc.table_name = $1 and tc.constraint_type = 'FOREIGN KEY'`,
      [tabla],
    );
    expect(rows).toContainEqual({ referida: "sucesos", columna: "id" });
    // Las hijas no repiten empresa, línea ni ramal: se autorizan a través del suceso.
    const { rows: columnas } = await base.pool.query(
      `select column_name from information_schema.columns
        where table_schema = 'sucesos' and table_name = $1 and column_name in ('empresa_id', 'linea', 'ramal')`,
      [tabla],
    );
    expect(columnas).toEqual([]);
    await base.dbApp
      .insertInto("sucesos.sucesos")
      .values(suceso(OTRO_SUCESO, "BEL-2027-0002"))
      .onConflict((oc) => oc.doNothing())
      .execute();
    await expect(base.pool.query(`update sucesos.${tabla} set suceso_id = $1`, [OTRO_SUCESO])).rejects.toMatchObject({
      code: "42501",
      message: expect.stringContaining("no cambia de suceso"),
    });
  });

  it("un registro que cuelga de un suceso inexistente no entra", async () => {
    await expect(
      base.dbApp
        .insertInto("sucesos.avisos_del_suceso")
        .values({
          id: "avi_00000000-0000-4000-8000-000000000009",
          suceso_id: "suc_00000000-0000-4000-8000-000000000009",
          tipo: "derivacion",
          destino: "policia",
          motivo: "x",
          norma: "SO-PE-001 V.2",
          obligatorio: true,
          conservar_hasta: CONSERVAR,
          registrado_por: "usuario:operador",
        })
        .execute(),
    ).rejects.toMatchObject({ code: "23503" });
  });

  it("el número del suceso es único dentro de la empresa", async () => {
    await expect(
      base.dbApp
        .insertInto("sucesos.sucesos")
        .values(suceso("suc_00000000-0000-4000-8000-000000000003", "BEL-2027-0001"))
        .execute(),
    ).rejects.toMatchObject({ code: "23505" });
  });

  it("un reloj no se repite dentro del suceso", async () => {
    await expect(
      base.dbApp
        .insertInto("sucesos.relojes_del_suceso")
        .values({
          id: "rel_00000000-0000-4000-8000-000000000002",
          suceso_id: SUCESO,
          clave: "hecho_relevante",
          tipo: "hecho_relevante",
          inicio: "2027-04-10T08:20:00-03:00",
          vence: "2027-04-11T08:20:00-03:00",
          conservar_hasta: CONSERVAR,
        })
        .execute(),
    ).rejects.toMatchObject({ code: "23505" });
  });

  it("una comunicación guardada no cambia su texto ni su huella: es la constancia de lo enviado", async () => {
    await expect(
      base.dbApp
        .updateTable("sucesos.comunicaciones_del_suceso")
        .set({ texto: "Otro texto" })
        .where("id", "=", COMUNICACION)
        .execute(),
    ).rejects.toMatchObject({ code: "42501", message: expect.stringContaining("no cambia") });
    await base.dbApp
      .updateTable("sucesos.comunicaciones_del_suceso")
      .set({ enviada_en: "2027-04-10T09:00:00-03:00", constancia: "Recibido CNRT 2027-123" })
      .where("id", "=", COMUNICACION)
      .execute();
  });
});

describe("datos personales reservados del suceso", () => {
  const COLUMNAS_PERSONALES = ["nombre", "documento", "legajo", "contacto", "lesiones", "conductor", "jefe_tren"];

  /** Las únicas tablas con datos personales, todas marcadas «reservado»: las del suceso y el padrón del PRE (T1-33). */
  const TABLAS_RESERVADAS = ["personas_del_suceso", "personal_del_pre"];

  it("el suceso y las tablas generales no tienen columnas de datos personales", async () => {
    const { rows } = await base.pool.query(
      `select table_name, column_name from information_schema.columns
        where table_schema = 'sucesos' and table_name <> all($2) and column_name = any($1)`,
      [COLUMNAS_PERSONALES, TABLAS_RESERVADAS],
    );
    expect(rows).toEqual([]);
  });

  it("cada tabla que guarda datos personales está marcada «reservado» para la exportación", async () => {
    const { rows } = await base.pool.query(
      `select c.relname as tabla, obj_description(c.oid, 'pg_class') as comentario from pg_class c
        join pg_namespace n on n.oid = c.relnamespace where n.nspname = 'sucesos' and c.relname = any($1)
        order by c.relname`,
      [TABLAS_RESERVADAS],
    );
    expect(rows.map((r) => r.tabla)).toEqual([...TABLAS_RESERVADAS].sort());
    for (const { comentario } of rows) expect(comentario).toMatch(/^reservado\b/);
  });

  it("van en una tabla aparte marcada «reservado»: una consulta general del suceso no los trae", async () => {
    const { rows } = await base.pool.query(
      "select obj_description('sucesos.personas_del_suceso'::regclass, 'pg_class') as comentario",
    );
    expect(rows[0]?.comentario).toMatch(/^reservado\b/);
    const general = await base.dbApp.selectFrom("sucesos.sucesos").selectAll().where("id", "=", SUCESO).execute();
    // El suceso está (no es un falso negativo de una consulta vacía), pero sin los datos de su conductor.
    expect(general).toHaveLength(1);
    expect(general[0]?.numero).toBe("BEL-2027-0001");
    expect(JSON.stringify(general)).not.toMatch(/Juan Pérez|20123456|L-4512/);
    // Los datos siguen guardados, en su tabla reservada.
    const reservados = await base.dbApp
      .selectFrom("sucesos.personas_del_suceso")
      .select(["rol", "legajo"])
      .where("suceso_id", "=", SUCESO)
      .execute();
    expect(reservados).toEqual([{ rol: "conductor", legajo: "L-4512" }]);
  });
});
