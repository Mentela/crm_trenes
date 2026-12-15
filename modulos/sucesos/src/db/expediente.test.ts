// Las tablas del expediente del suceso (documentos con sus versiones, firmas, evidencias y medidas) contra una base
// efímera real (ADR 0006), como crm_app y con los tipos de Kysely del módulo: un documento firmado no se modifica
// (corregirlo es otra versión), nada se borra, todo lleva su fecha de conservación y cuelga del suceso por su id.
import { type Insertable, sql } from "@crm/db";
import { type BaseDePrueba, crearBaseDePrueba } from "@crm/db/pruebas";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { conservarHasta } from "../dominio/conservacion.ts";
import type { TablasDeSucesos } from "./esquema.ts";
import { fuenteDeMigracionesSucesos } from "./migraciones.ts";

let base: BaseDePrueba<TablasDeSucesos>;

const SUCESO = "suc_00000000-0000-4000-8000-000000000011";
const OTRO_SUCESO = "suc_00000000-0000-4000-8000-000000000012";
const EXPEDIENTE = "exp_00000000-0000-4000-8000-000000000001";
const DOCUMENTO = "doc_00000000-0000-4000-8000-000000000001";
const VERSION_1 = "ver_00000000-0000-4000-8000-000000000001";
const VERSION_2 = "ver_00000000-0000-4000-8000-000000000002";
const FIRMA = "fir_00000000-0000-4000-8000-000000000001";
const MEDIDA = "med_00000000-0000-4000-8000-000000000001";
const EVIDENCIA = "evi_00000000-0000-4000-8000-000000000001";
const CONSERVAR = conservarHasta({ finDeConcesion: "2077-02-28" });
const HUELLA_1 = "1".repeat(64);
const HUELLA_2 = "2".repeat(64);

/** Las tablas que agrega esta migración. */
const TABLAS = [
  "expedientes_del_suceso",
  "documentos_del_suceso",
  "versiones_de_documento",
  "firmas_de_documento",
  "medidas_del_suceso",
  "evidencias_del_suceso",
] as const;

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

const version = (
  id: string,
  numero: number,
  huella: string,
  extra: Partial<Insertable<TablasDeSucesos["sucesos.versiones_de_documento"]>> = {},
): Insertable<TablasDeSucesos["sucesos.versiones_de_documento"]> => ({
  id,
  suceso_id: SUCESO,
  documento_id: DOCUMENTO,
  numero,
  contenido: JSON.stringify({ hecho: "Descarrilamiento del tren 1234 en el km 138,420" }),
  huella,
  motivo: numero > 1 ? "Corrección del km informado" : null,
  conservar_hasta: CONSERVAR,
  registrado_por: "usuario:referente",
  ...extra,
});

const evidencia = (
  extra: Partial<Insertable<TablasDeSucesos["sucesos.evidencias_del_suceso"]>> = {},
): Insertable<TablasDeSucesos["sucesos.evidencias_del_suceso"]> => ({
  id: EVIDENCIA,
  suceso_id: SUCESO,
  clave: `sucesos/${SUCESO}/evidencias/foto-1.jpg`,
  version_archivo: "v1",
  huella: "e".repeat(64),
  tipo: "image/jpeg",
  tamano: 245_312,
  nombre_de_archivo: "foto-1.jpg",
  autor: "usuario:inspector",
  capturada_en: "2027-04-10T08:40:00-03:00",
  origen_de_captura: "archivo",
  cargada_por: "usuario:inspector",
  conservar_hasta: CONSERVAR,
  ...extra,
});

beforeAll(async () => {
  base = await crearBaseDePrueba<TablasDeSucesos>();
  await base.migrar([fuenteDeMigracionesSucesos]);
  await base.dbApp
    .insertInto("sucesos.sucesos")
    .values([suceso(SUCESO, "BEL-2027-0011"), suceso(OTRO_SUCESO, "BEL-2027-0012")])
    .execute();
  await base.dbApp
    .insertInto("sucesos.expedientes_del_suceso")
    .values({ id: EXPEDIENTE, suceso_id: SUCESO, conservar_hasta: CONSERVAR, registrado_por: "usuario:operador" })
    .execute();
  await base.dbApp
    .insertInto("sucesos.documentos_del_suceso")
    .values({
      id: DOCUMENTO,
      suceso_id: SUCESO,
      tipo: "acta_conjunta",
      conservar_hasta: CONSERVAR,
      registrado_por: "usuario:referente",
    })
    .execute();
  await base.dbApp
    .insertInto("sucesos.versiones_de_documento")
    .values(version(VERSION_1, 1, HUELLA_1))
    .execute();
  await base.dbApp
    .insertInto("sucesos.firmas_de_documento")
    .values({
      id: FIRMA,
      suceso_id: SUCESO,
      version_id: VERSION_1,
      firmante: "concesionario",
      huella: HUELLA_1,
      firmado_por: "usuario:responsable",
      cargo_ocupado: "responsable_concesionario",
      conservar_hasta: CONSERVAR,
    })
    .execute();
  await base.dbApp
    .insertInto("sucesos.medidas_del_suceso")
    .values({
      id: MEDIDA,
      suceso_id: SUCESO,
      origen: "investigacion",
      descripcion: "Reemplazar los durmientes del km 138",
      responsable: "Jefe de Vía y Obras",
      vence: "2027-06-30",
      conservar_hasta: CONSERVAR,
      registrado_por: "usuario:referente",
    })
    .execute();
  await base.dbApp.insertInto("sucesos.evidencias_del_suceso").values(evidencia()).execute();
});

afterAll(() => base?.cerrar());

describe("conservación del expediente", () => {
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

  it("REQ-SUC-016: la aplicación no tiene el permiso de borrar ninguna tabla del expediente", async () => {
    for (const tabla of TABLAS) {
      const { rows } = await base.pool.query(
        "select has_table_privilege('crm_app', $1, 'DELETE') as borra, has_table_privilege('crm_app', $1, 'INSERT') as agrega",
        [`sucesos.${tabla}`],
      );
      expect(rows[0], tabla).toEqual({ borra: false, agrega: true });
    }
    await expect(
      base.dbApp.deleteFrom("sucesos.evidencias_del_suceso").where("id", "=", EVIDENCIA).execute(),
    ).rejects.toMatchObject({ code: "42501" });
  });

  it.each(TABLAS)("REQ-SUC-016: sucesos.%s lleva su fecha de conservación obligatoria", async (tabla) => {
    const { rows } = await base.pool.query(
      `select is_nullable, data_type from information_schema.columns
        where table_schema = 'sucesos' and table_name = $1 and column_name = 'conservar_hasta'`,
      [tabla],
    );
    expect(rows).toEqual([{ is_nullable: "NO", data_type: "date" }]);
    await expect(base.pool.query(`update sucesos.${tabla} set conservar_hasta = '2080-01-01'`)).rejects.toMatchObject({
      code: "42501",
      message: expect.stringContaining("no se acorta"),
    });
  });

  it("REQ-SUC-016: la conservación de un registro inalterable se puede extender", async () => {
    await base.dbApp
      .updateTable("sucesos.evidencias_del_suceso")
      .set({ conservar_hasta: "2097-02-28" })
      .where("id", "=", EVIDENCIA)
      .execute();
    await base.dbApp
      .updateTable("sucesos.firmas_de_documento")
      .set({ conservar_hasta: "2097-02-28" })
      .where("id", "=", FIRMA)
      .execute();
    const fila = await base.dbApp
      .selectFrom("sucesos.evidencias_del_suceso")
      .select((eb) => eb.cast<string>("conservar_hasta", "text").as("conservar"))
      .where("id", "=", EVIDENCIA)
      .executeTakeFirstOrThrow();
    expect(fila.conservar).toBe("2097-02-28");
  });

  it("REQ-SUC-016: toda tabla del esquema sucesos lleva conservar_hasta y rechaza el borrado", async () => {
    const { rows } = await base.pool.query(
      `select t.table_name,
              exists (select 1 from information_schema.columns c
                       where c.table_schema = t.table_schema and c.table_name = t.table_name
                         and c.column_name = 'conservar_hasta' and c.is_nullable = 'NO') as conserva,
              exists (select 1 from information_schema.triggers g
                       where g.event_object_schema = t.table_schema and g.event_object_table = t.table_name
                         and g.trigger_name = 'rechazar_borrado') as rechaza
         from information_schema.tables t
        where t.table_schema = 'sucesos' and t.table_type = 'BASE TABLE'
        order by t.table_name`,
    );
    expect(rows.map((r) => r.table_name)).toEqual(expect.arrayContaining([...TABLAS]));
    for (const fila of rows) expect(fila, fila.table_name).toMatchObject({ conserva: true, rechaza: true });
  });
});

describe("cada tabla del expediente cuelga del suceso", () => {
  it.each(TABLAS)("sucesos.%s guarda el id del suceso, sin empresa ni ubicación propias", async (tabla) => {
    const { rows } = await base.pool.query(
      `select ccu.table_name as referida, ccu.column_name as columna
         from information_schema.table_constraints tc
         join information_schema.constraint_column_usage ccu using (constraint_schema, constraint_name)
        where tc.table_schema = 'sucesos' and tc.table_name = $1 and tc.constraint_type = 'FOREIGN KEY'`,
      [tabla],
    );
    expect(rows).toContainEqual({ referida: "sucesos", columna: "id" });
    const { rows: columnas } = await base.pool.query(
      `select column_name, is_nullable from information_schema.columns
        where table_schema = 'sucesos' and table_name = $1
          and column_name in ('suceso_id', 'empresa_id', 'linea', 'ramal')`,
      [tabla],
    );
    expect(columnas).toEqual([{ column_name: "suceso_id", is_nullable: "NO" }]);
    await expect(base.pool.query(`update sucesos.${tabla} set suceso_id = $1`, [OTRO_SUCESO])).rejects.toMatchObject({
      code: "42501",
    });
  });

  it("una versión, firma o evidencia no puede declarar un suceso distinto del de su documento o medida", async () => {
    await expect(
      base.dbApp
        .insertInto("sucesos.versiones_de_documento")
        .values(version("ver_00000000-0000-4000-8000-000000000009", 2, HUELLA_2, { suceso_id: OTRO_SUCESO }))
        .execute(),
    ).rejects.toMatchObject({ code: "23503" });
    await expect(
      base.dbApp
        .insertInto("sucesos.firmas_de_documento")
        .values({
          id: "fir_00000000-0000-4000-8000-000000000009",
          suceso_id: OTRO_SUCESO,
          version_id: VERSION_1,
          firmante: "operador",
          huella: HUELLA_1,
          firmado_por: "usuario:operador",
          cargo_ocupado: "responsable_operador",
          conservar_hasta: CONSERVAR,
        })
        .execute(),
    ).rejects.toMatchObject({ code: "23503" });
    await expect(
      base.dbApp
        .insertInto("sucesos.evidencias_del_suceso")
        .values(
          evidencia({
            id: "evi_00000000-0000-4000-8000-000000000009",
            suceso_id: OTRO_SUCESO,
            clave: "sucesos/otra/foto.jpg",
            medida_id: MEDIDA,
          }),
        )
        .execute(),
    ).rejects.toMatchObject({ code: "23503" });
  });

  it("un suceso tiene un solo expediente", async () => {
    await expect(
      base.dbApp
        .insertInto("sucesos.expedientes_del_suceso")
        .values({
          id: "exp_00000000-0000-4000-8000-000000000009",
          suceso_id: SUCESO,
          conservar_hasta: CONSERVAR,
          registrado_por: "usuario:operador",
        })
        .execute(),
    ).rejects.toMatchObject({ code: "23505" });
  });
});

describe("documentos, versiones y firmas", () => {
  it("REQ-SUC-016: una versión firmada no se modifica, aunque el código lo intentara", async () => {
    await expect(
      base.dbApp
        .updateTable("sucesos.versiones_de_documento")
        .set({ contenido: JSON.stringify({ hecho: "Otro texto" }), huella: HUELLA_2 })
        .where("id", "=", VERSION_1)
        .execute(),
    ).rejects.toMatchObject({ code: "42501", message: expect.stringContaining("firmada") });
  });

  it("REQ-SUC-016: corregir un documento firmado crea una versión nueva y la anterior queda con su firma", async () => {
    await base.dbApp
      .insertInto("sucesos.versiones_de_documento")
      .values(version(VERSION_2, 2, HUELLA_2))
      .execute();
    const versiones = await base.dbApp
      .selectFrom("sucesos.versiones_de_documento as v")
      .leftJoin("sucesos.firmas_de_documento as f", "f.version_id", "v.id")
      .select(["v.numero", "v.huella", "f.firmante"])
      .where("v.documento_id", "=", DOCUMENTO)
      .orderBy("v.numero")
      .execute();
    expect(versiones).toEqual([
      { numero: 1, huella: HUELLA_1, firmante: "concesionario" },
      { numero: 2, huella: HUELLA_2, firmante: null },
    ]);
  });

  it("una versión sin firmas se puede completar; su número y su documento no cambian", async () => {
    await base.dbApp
      .updateTable("sucesos.versiones_de_documento")
      .set({ contenido: JSON.stringify({ hecho: "Descarrilamiento en el km 138,520" }) })
      .where("id", "=", VERSION_2)
      .execute();
    await expect(
      base.dbApp.updateTable("sucesos.versiones_de_documento").set({ numero: 5 }).where("id", "=", VERSION_2).execute(),
    ).rejects.toMatchObject({ code: "42501" });
  });

  it("las versiones son consecutivas y la corrección dice su motivo", async () => {
    await expect(
      base.dbApp
        .insertInto("sucesos.versiones_de_documento")
        .values(version("ver_00000000-0000-4000-8000-000000000004", 4, HUELLA_2))
        .execute(),
    ).rejects.toMatchObject({ code: "23514", message: expect.stringContaining("consecutiv") });
    await expect(
      base.dbApp
        .insertInto("sucesos.versiones_de_documento")
        .values(version("ver_00000000-0000-4000-8000-000000000003", 3, HUELLA_2, { motivo: " " }))
        .execute(),
    ).rejects.toMatchObject({ code: "23514" });
  });

  it("una firma va sobre la versión vigente y con la huella de su contenido", async () => {
    await expect(
      base.dbApp
        .insertInto("sucesos.firmas_de_documento")
        .values({
          id: "fir_00000000-0000-4000-8000-000000000002",
          suceso_id: SUCESO,
          version_id: VERSION_1,
          firmante: "operador",
          huella: HUELLA_1,
          firmado_por: "usuario:operador",
          cargo_ocupado: "responsable_operador",
          conservar_hasta: CONSERVAR,
        })
        .execute(),
    ).rejects.toMatchObject({ code: "23514", message: expect.stringContaining("vigente") });
    await expect(
      base.dbApp
        .insertInto("sucesos.firmas_de_documento")
        .values({
          id: "fir_00000000-0000-4000-8000-000000000003",
          suceso_id: SUCESO,
          version_id: VERSION_2,
          firmante: "operador",
          huella: HUELLA_1,
          firmado_por: "usuario:operador",
          cargo_ocupado: "responsable_operador",
          conservar_hasta: CONSERVAR,
        })
        .execute(),
    ).rejects.toMatchObject({ code: "23514", message: expect.stringContaining("huella") });
  });

  it("una firma no cambia y no se repite el mismo firmante en la misma versión", async () => {
    await expect(
      base.dbApp
        .updateTable("sucesos.firmas_de_documento")
        .set({ firmado_por: "usuario:otro" })
        .where("id", "=", FIRMA)
        .execute(),
    ).rejects.toMatchObject({ code: "42501" });
    const { rows } = await base.pool.query(
      `select pg_get_constraintdef(oid) as def from pg_constraint
        where conrelid = 'sucesos.firmas_de_documento'::regclass and contype = 'u'`,
    );
    expect(rows.map((r) => r.def)).toContainEqual("UNIQUE (version_id, firmante)");
  });

  it("REQ-SUC-008: una firma nueva guarda el cargo que ocupaba quien firmó, y es el cargo del firmante (ADR 0013)", async () => {
    const firma = (id: string, firmante: "referente_so" | "concesionario", cargo: string | null) =>
      base.dbApp
        .insertInto("sucesos.firmas_de_documento")
        .values({
          id,
          suceso_id: SUCESO,
          version_id: VERSION_2,
          firmante,
          huella: HUELLA_2,
          firmado_por: `usuario:${id}`,
          cargo_ocupado: cargo,
          conservar_hasta: CONSERVAR,
        })
        .execute();
    // Sin el cargo ocupado, la base la rechaza aunque el código lo olvidara.
    await expect(firma("fir_00000000-0000-4000-8000-000000000031", "referente_so", null)).rejects.toMatchObject({
      code: "23514",
      message: expect.stringContaining("cargo"),
    });
    // El cargo ocupado es el del firmante: «concesionario» lo firma el responsable del concesionario, no un jefe.
    await expect(
      firma("fir_00000000-0000-4000-8000-000000000032", "concesionario", "jefe_up@belgrano"),
    ).rejects.toMatchObject({ code: "23514" });
    await expect(
      firma("fir_00000000-0000-4000-8000-000000000033", "referente_so", "referente_so@belgrano/c3/otro"),
    ).rejects.toMatchObject({ code: "23514" });
    const columna = await base.pool.query(
      `select is_nullable from information_schema.columns
        where table_schema = 'sucesos' and table_name = 'firmas_de_documento' and column_name = 'cargo_ocupado'`,
    );
    // Nulo solo en las firmas anteriores a T1-91, que no comprobaban el cargo.
    expect(columna.rows).toEqual([{ is_nullable: "YES" }]);
  });

  it("REQ-SUC-011: una misma persona no firma dos cargos de la misma versión, aunque el código lo intentara", async () => {
    const { rows } = await base.pool.query(
      `select pg_get_constraintdef(oid) as def from pg_constraint
        where conrelid = 'sucesos.firmas_de_documento'::regclass and contype = 'u'`,
    );
    expect(rows.map((r) => r.def)).toContainEqual("UNIQUE (version_id, firmado_por)");
  });

  it("un documento no cambia de tipo", async () => {
    await expect(
      base.dbApp
        .updateTable("sucesos.documentos_del_suceso")
        .set({ tipo: "denuncia" })
        .where("id", "=", DOCUMENTO)
        .execute(),
    ).rejects.toMatchObject({ code: "42501" });
  });

  it("una firma que llega mientras otra transacción corrige la versión no queda sobre un contenido que no firmó", async () => {
    const documento = "doc_00000000-0000-4000-8000-000000000002";
    const borrador = "ver_00000000-0000-4000-8000-000000000021";
    await base.dbApp
      .insertInto("sucesos.documentos_del_suceso")
      .values({
        id: documento,
        suceso_id: SUCESO,
        tipo: "informe_incidente",
        conservar_hasta: CONSERVAR,
        registrado_por: "usuario:referente",
      })
      .execute();
    await base.dbApp
      .insertInto("sucesos.versiones_de_documento")
      .values(version(borrador, 1, HUELLA_1, { documento_id: documento }))
      .execute();
    const edicion = await base.poolApp.connect();
    try {
      await edicion.query("begin");
      await edicion.query("update sucesos.versiones_de_documento set huella = $1 where id = $2", [HUELLA_2, borrador]);
      // La firma espera a la edición; cuando la edición confirma, la huella firmada ya no es la de la versión.
      const firma = base.dbApp
        .insertInto("sucesos.firmas_de_documento")
        .values({
          id: "fir_00000000-0000-4000-8000-000000000021",
          suceso_id: SUCESO,
          version_id: borrador,
          firmante: "referente_so",
          huella: HUELLA_1,
          firmado_por: "usuario:referente",
          cargo_ocupado: "referente_so",
          conservar_hasta: CONSERVAR,
        })
        .execute();
      const resultado = expect(firma).rejects.toMatchObject({
        code: "23514",
        message: expect.stringContaining("huella"),
      });
      await new Promise((r) => setTimeout(r, 200));
      await edicion.query("commit");
      await resultado;
    } finally {
      edicion.release();
    }
  });
});

describe("evidencias", () => {
  it("REQ-SUC-016: cada evidencia guarda su huella SHA-256, autor, hora de carga y hora de captura", async () => {
    const { rows } = await base.pool.query(
      `select column_name, is_nullable from information_schema.columns
        where table_schema = 'sucesos' and table_name = 'evidencias_del_suceso'
          and column_name in ('huella', 'autor', 'cargada_en', 'capturada_en') order by column_name`,
    );
    expect(rows).toEqual([
      { column_name: "autor", is_nullable: "NO" },
      { column_name: "capturada_en", is_nullable: "NO" },
      { column_name: "cargada_en", is_nullable: "NO" },
      { column_name: "huella", is_nullable: "NO" },
    ]);
    const fila = await base.dbApp
      .selectFrom("sucesos.evidencias_del_suceso")
      .select(["huella", "autor", "cargada_en", "capturada_en"])
      .where("id", "=", EVIDENCIA)
      .executeTakeFirstOrThrow();
    expect(fila.huella).toBe("e".repeat(64));
    expect(fila.autor).toBe("usuario:inspector");
    expect(fila.capturada_en.toISOString()).toBe("2027-04-10T11:40:00.000Z");
    expect(fila.cargada_en).toBeInstanceOf(Date);
    await expect(
      base.dbApp
        .insertInto("sucesos.evidencias_del_suceso")
        .values(evidencia({ id: "evi_00000000-0000-4000-8000-000000000002", clave: "x/2", huella: "no-es-sha" }))
        .execute(),
    ).rejects.toMatchObject({ code: "23514" });
    const { capturada_en: _sinCaptura, ...sinCaptura } = evidencia({
      id: "evi_00000000-0000-4000-8000-000000000003",
      clave: "x/3",
    });
    await expect(
      base.dbApp
        .insertInto("sucesos.evidencias_del_suceso")
        .values(sinCaptura as never)
        .execute(),
    ).rejects.toMatchObject({ code: "23502" });
  });

  it("REQ-SUC-016: una evidencia guardada no se reemplaza: ni su huella ni su referencia al archivo cambian", async () => {
    for (const cambio of [
      { huella: "f".repeat(64) },
      { version_archivo: "v2" },
      { capturada_en: "2027-04-10T09:00:00Z" },
    ]) {
      await expect(
        base.dbApp.updateTable("sucesos.evidencias_del_suceso").set(cambio).where("id", "=", EVIDENCIA).execute(),
      ).rejects.toMatchObject({ code: "42501", message: expect.stringContaining("no se modifica") });
    }
    await expect(
      base.dbApp
        .insertInto("sucesos.evidencias_del_suceso")
        .values(evidencia({ id: "evi_00000000-0000-4000-8000-000000000004" }))
        .execute(),
    ).rejects.toMatchObject({ code: "23505" });
  });

  it("el autor de una evidencia es un identificador, no un nombre de persona", async () => {
    await expect(
      base.dbApp
        .insertInto("sucesos.evidencias_del_suceso")
        .values(evidencia({ id: "evi_00000000-0000-4000-8000-000000000005", clave: "x/5", autor: "Juan Pérez" }))
        .execute(),
    ).rejects.toMatchObject({ code: "23514" });
  });
});

describe("medidas", () => {
  it("una medida tiene origen, responsable y vencimiento; otra autoridad dice cuál", async () => {
    const medida = {
      id: "med_00000000-0000-4000-8000-000000000002",
      suceso_id: SUCESO,
      origen: "otra_autoridad" as const,
      descripcion: "Señalizar el cruce",
      responsable: "Jefe de UP",
      vence: "2027-05-30",
      conservar_hasta: CONSERVAR,
      registrado_por: "usuario:referente",
    };
    await expect(base.dbApp.insertInto("sucesos.medidas_del_suceso").values(medida).execute()).rejects.toMatchObject({
      code: "23514",
    });
    await base.dbApp
      .insertInto("sucesos.medidas_del_suceso")
      .values({ ...medida, autoridad: "Municipio de Rosario" })
      .execute();
  });

  it("una medida verificada lleva la evaluación de eficacia", async () => {
    await expect(
      base.dbApp
        .updateTable("sucesos.medidas_del_suceso")
        .set({
          estado: "verificada",
          cumplida_en: "2027-06-01T10:00:00-03:00",
          verificada_en: "2027-06-15T10:00:00-03:00",
        })
        .where("id", "=", MEDIDA)
        .execute(),
    ).rejects.toMatchObject({ code: "23514" });
  });
});

describe("presentación y documentos reservados (T1-24)", () => {
  it("el informe /03 y la denuncia quedan marcados reservados por la base, y la marca no se cambia", async () => {
    const tercero = "doc_00000000-0000-4000-8000-000000000031";
    const denuncia = "doc_00000000-0000-4000-8000-000000000032";
    const otro = "doc_00000000-0000-4000-8000-000000000033";
    const documentos = [
      { id: tercero, tipo: "informe_tercero" },
      { id: denuncia, tipo: "denuncia" },
      { id: otro, tipo: "planilla_recursos" },
    ] as const;
    await base.dbApp
      .insertInto("sucesos.documentos_del_suceso")
      .values(
        documentos.map((d) => ({
          ...d,
          suceso_id: OTRO_SUCESO,
          conservar_hasta: CONSERVAR,
          registrado_por: "usuario:referente",
        })),
      )
      .execute();
    const filas = await base.dbApp
      .selectFrom("sucesos.documentos_del_suceso")
      .select(["id", "reservado"])
      .where("id", "in", [tercero, denuncia, otro])
      .orderBy("id")
      .execute();
    expect(filas).toEqual([
      { id: tercero, reservado: true },
      { id: denuncia, reservado: true },
      { id: otro, reservado: false },
    ]);
    await expect(
      sql`update sucesos.documentos_del_suceso set reservado = false where id = ${tercero}`.execute(base.dbApp),
    ).rejects.toMatchObject({ code: "42501" });
  });

  it("un expediente presentado no cambia: solo se extiende su conservación", async () => {
    const presentado = "exp_00000000-0000-4000-8000-000000000031";
    await base.dbApp
      .insertInto("sucesos.expedientes_del_suceso")
      .values({
        id: presentado,
        suceso_id: OTRO_SUCESO,
        con_operador: true,
        presentado_en: "2027-04-12T10:00:00-03:00",
        presentado_por: "usuario:referente",
        conservar_hasta: CONSERVAR,
        registrado_por: "usuario:referente",
      })
      .execute();
    const cambios = [{ con_operador: false }, { presentado_en: null, presentado_por: null }, { version: 2 }];
    for (const cambio of cambios) {
      await expect(
        base.dbApp.updateTable("sucesos.expedientes_del_suceso").set(cambio).where("id", "=", presentado).execute(),
      ).rejects.toMatchObject({ code: "42501" });
    }
    await base.dbApp
      .updateTable("sucesos.expedientes_del_suceso")
      .set({ conservar_hasta: "2090-01-01" })
      .where("id", "=", presentado)
      .execute();
  });
});
