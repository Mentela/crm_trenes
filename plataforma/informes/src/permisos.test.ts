// Permisos de crm_app sobre el esquema informes (ADR 0011; T1-231), con la base migrada como crm_migrador
// (`base.migrar`) y `crearInformes` sobre la conexión de la aplicación (`base.dbApp`, `base.poolApp`). La API y
// `modulos/sucesos` emiten informes como crm_app: tiene que poder registrarlos y leerlos, y nada más, porque un
// informe emitido es inalterable (triggers de 0001-informes.sql; arquitectura, «Inalterabilidad»).
// Integración contra PostgreSQL real (base efímera) y S3 real (MinIO en Docker), sin mocks, como informes.test.ts.
import path from "node:path";
import { configuracionDesdeEntorno, crearAlmacen } from "@crm/archivos";
import { levantarS3DePrueba } from "@crm/archivos/pruebas";
import { sql } from "@crm/db";
import { type BaseDePrueba, crearBaseDePrueba } from "@crm/db/pruebas";
import { relojFijo } from "@crm/nucleo";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { crearInformes, type Informes } from "./informes.ts";
import { datosDeEjemplo } from "./plantillas/parte-diario.ejemplo.ts";
import { parteDiarioV1 } from "./plantillas/parte-diario.ts";
import { crearRegistroDePlantillas } from "./plantillas.ts";
import type { TablasDeInformes } from "./tablas.ts";

const s3DePrueba = await levantarS3DePrueba();
afterAll(() => s3DePrueba.detener());
const almacen = crearAlmacen(
  configuracionDesdeEntorno({
    ARCHIVOS_S3_ENDPOINT: s3DePrueba.endpoint,
    ARCHIVOS_S3_ACCESS_KEY_ID: s3DePrueba.accessKeyId,
    ARCHIVOS_S3_SECRET_ACCESS_KEY: s3DePrueba.secretAccessKey,
    ARCHIVOS_S3_BUCKET: "crm-pruebas-informes",
    ARCHIVOS_RETENCION_DIAS: "1",
  }),
);

let base: BaseDePrueba<TablasDeInformes>;
let informes: Informes;
const reloj = relojFijo("2027-03-02T03:10:00.000Z");
const corte = new Date("2027-03-02T02:59:59.000Z");

beforeAll(async () => {
  base = await crearBaseDePrueba<TablasDeInformes>();
  await base.migrar([{ esquema: "informes", carpeta: path.resolve(import.meta.dirname, "../db/migraciones") }]);
  await almacen.prepararBucket();
  informes = crearInformes({
    db: base.dbApp,
    almacen,
    plantillas: crearRegistroDePlantillas([parteDiarioV1]),
    reloj,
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

const emitirParteDiario = (empresa: string) =>
  informes.emitir({ empresa, linea: "belgrano", plantilla: "parte-diario", corte, datos: datosDeEjemplo });

describe("permisos de crm_app sobre informes", () => {
  it("REQ-PLA-009: como crm_app, emitir registra el informe, la misma emisión devuelve el mismo y obtener lo lee", async () => {
    const empresa = "emp_permisos_1";
    const primero = await emitirParteDiario(empresa);
    const segundo = await emitirParteDiario(empresa);

    expect(primero).toMatchObject({ nuevo: true, empresa, plantilla: "parte-diario", version: 1, corte });
    expect(segundo).toEqual({ ...primero, nuevo: false });
    const { nuevo: _nuevo, ...registrado } = primero;
    expect(await informes.obtener({ empresa, id: primero.id })).toEqual(registrado);
    const comoDueno = await base.db
      .selectFrom("informes.emitidos")
      .select(["id", "huella"])
      .where("empresa", "=", empresa)
      .execute();
    expect(comoDueno).toEqual([{ id: primero.id, huella: primero.huella }]);
  });

  it("REQ-PLA-009: como crm_app, dos emisiones idénticas a la vez dejan un solo informe (onConflict y relectura)", async () => {
    const empresa = "emp_permisos_2";
    const emitidos = await Promise.all([emitirParteDiario(empresa), emitirParteDiario(empresa)]);

    expect(new Set(emitidos.map((e) => e.id)).size).toBe(1);
    expect(emitidos.map((e) => e.nuevo).sort()).toEqual([false, true]);
  });

  it("REQ-PLA-009: como crm_app, el insert con on conflict do nothing y returning no falla ante un informe ya emitido", async () => {
    const empresa = "emp_permisos_3";
    const emitido = await emitirParteDiario(empresa);
    const { rows } = await base.poolApp.query(
      `insert into informes.emitidos (id, empresa, linea, plantilla, version_plantilla, corte, datos, huella_datos,
         archivo_clave, archivo_version, huella, tamano, emitido_en)
       select 'inf_duplicado', empresa, linea, plantilla, version_plantilla, corte, datos, huella_datos,
         'informes/duplicado.pdf', archivo_version, huella, tamano, emitido_en
       from informes.emitidos where id = $1
       on conflict (empresa, plantilla, version_plantilla, corte, huella_datos) do nothing
       returning *`,
      [emitido.id],
    );
    expect(rows).toEqual([]);
  });

  it.each([
    ["update", "update informes.emitidos set linea = 'mitre'"],
    ["delete", "delete from informes.emitidos"],
    ["truncate", "truncate informes.emitidos"],
  ])("REQ-PLA-009: como crm_app, %s sobre informes.emitidos falla con permiso denegado", async (_caso, sentencia) => {
    // 42501 y no restrict_violation (23001): el permiso corta antes de llegar a los triggers de inalterabilidad.
    expect(await codigoDe(base.poolApp.query(sentencia)), sentencia).toBe("42501");
  });

  it("REQ-PLA-009: el catálogo muestra USAGE en el esquema y solo SELECT e INSERT sobre informes.emitidos", async () => {
    const { rows } = await sql<Record<string, boolean>>`
      select has_schema_privilege('crm_app', 'informes', 'USAGE') as usage_esquema,
             has_schema_privilege('crm_app', 'informes', 'CREATE') as create_esquema,
             has_table_privilege('crm_app', 'informes.emitidos', 'SELECT') as leer,
             has_table_privilege('crm_app', 'informes.emitidos', 'INSERT') as insertar,
             has_table_privilege('crm_app', 'informes.emitidos', 'UPDATE') as actualizar,
             has_table_privilege('crm_app', 'informes.emitidos', 'DELETE') as borrar,
             has_table_privilege('crm_app', 'informes.emitidos', 'TRUNCATE') as truncar,
             has_table_privilege('crm_app', 'informes.emitidos', 'REFERENCES') as referenciar,
             has_table_privilege('crm_app', 'informes.emitidos', 'TRIGGER') as disparar,
             has_any_column_privilege('crm_app', 'informes.emitidos', 'UPDATE') as actualizar_alguna_columna
    `.execute(base.db);

    expect(rows[0]).toEqual({
      usage_esquema: true,
      create_esquema: false,
      leer: true,
      insertar: true,
      actualizar: false,
      borrar: false,
      truncar: false,
      referenciar: false,
      disparar: false,
      actualizar_alguna_columna: false,
    });
  });

  it("REQ-PLA-009: el catálogo completo del esquema informes (aclexplode) da a crm_app solo USAGE en el esquema y SELECT e INSERT en emitidos y en subidas_de_pdf, y nada a PUBLIC", async () => {
    // Lista cerrada (ADR 0011; T1-265): recorre todo lo que vive en el esquema (el esquema, tablas, vistas,
    // secuencias, columnas y funciones), con todos los tipos de privilegio que da el catálogo (MAINTAIN de
    // PostgreSQL 17 incluido). Sin ACL explícita rige `acldefault`, que en una función incluye EXECUTE a PUBLIC.
    const { rows } = await sql<{ grantee: string; objeto: string; privilegio: string }>`
      with privilegios as (
        select 'esquema informes' as objeto, a.grantee, a.privilege_type
          from pg_namespace n, aclexplode(coalesce(n.nspacl, acldefault('n', n.nspowner))) a
         where n.oid = 'informes'::regnamespace
        union all
        select c.relkind::text || ' ' || c.oid::regclass::text, a.grantee, a.privilege_type
          from pg_class c,
               aclexplode(coalesce(c.relacl, acldefault(case when c.relkind = 'S' then 's' else 'r' end::"char", c.relowner))) a
         where c.relnamespace = 'informes'::regnamespace and c.relkind in ('r', 'p', 'v', 'm', 'f', 'S')
        union all
        select 'columna ' || c.oid::regclass::text || '.' || t.attname, a.grantee, a.privilege_type
          from pg_attribute t
          join pg_class c on c.oid = t.attrelid, aclexplode(t.attacl) a
         where c.relnamespace = 'informes'::regnamespace and t.attnum > 0 and not t.attisdropped
        union all
        select 'funcion ' || p.oid::regprocedure::text, a.grantee, a.privilege_type
          from pg_proc p, aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a
         where p.pronamespace = 'informes'::regnamespace
      )
      select case when grantee = 0 then 'PUBLIC' else grantee::regrole::text end as grantee,
             objeto, privilege_type as privilegio
        from privilegios
       where grantee = 0 or grantee = 'crm_app'::regrole
       order by 1, 2, 3
    `.execute(base.db);

    expect(rows).toEqual([
      { grantee: "crm_app", objeto: "esquema informes", privilegio: "USAGE" },
      { grantee: "crm_app", objeto: "r informes.emitidos", privilegio: "INSERT" },
      { grantee: "crm_app", objeto: "r informes.emitidos", privilegio: "SELECT" },
      // T1-666: la clave de cada PDF se anota antes de subirlo.
      { grantee: "crm_app", objeto: "r informes.subidas_de_pdf", privilegio: "INSERT" },
      { grantee: "crm_app", objeto: "r informes.subidas_de_pdf", privilegio: "SELECT" },
    ]);
  });

  it.each([
    ["update", "update informes.emitidos set linea = 'mitre'"],
    ["delete", "delete from informes.emitidos"],
    ["truncate", "truncate informes.emitidos"],
  ])(
    "REQ-PLA-009: sin EXECUTE a PUBLIC en la función del trigger, como dueña %s sobre informes.emitidos sigue fallando con restrict_violation",
    async (_caso, sentencia) => {
      await emitirParteDiario("emp_permisos_dueno");
      // 23001: el trigger corre aunque nadie tenga EXECUTE sobre su función (PostgreSQL no lo pide para disparar).
      expect(await codigoDe(sql.raw(sentencia).execute(base.db)), sentencia).toBe("23001");
    },
  );

  it("REQ-PLA-009: el esquema informes no abre tablas nuevas a crm_app por defecto", async () => {
    const { rows } = await sql<{ cantidad: number }>`
      select count(*)::int as cantidad from pg_default_acl d
      where d.defaclnamespace = 'informes'::regnamespace
    `.execute(base.db);
    expect(rows[0]?.cantidad).toBe(0);
  });
});
