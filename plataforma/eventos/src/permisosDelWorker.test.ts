// Permisos de crm_worker (el worker: despachador y pg-boss) y de crm_app sobre los esquemas eventos y pgboss (ADR 0018,
// opción B; ADR 0011; T1-248), con la base migrada como crm_migrador. Las listas esperadas son cerradas: un privilegio,
// una columna, una tabla o una función de más hace fallar el test. Lo que se prueba de crm_app en permisos.test.ts
// (T1-227) no cambia.
import path from "node:path";
import { crearPool, sql } from "@crm/db";
import { type BaseDePrueba, crearBaseDePrueba } from "@crm/db/pruebas";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { TablasDeEventos } from "./tablas.ts";

const carpeta = path.resolve(import.meta.dirname, "../db/migraciones");

let base: BaseDePrueba<TablasDeEventos>;
let poolWorker: ReturnType<typeof crearPool>;

beforeAll(async () => {
  base = await crearBaseDePrueba<TablasDeEventos>();
  await base.migrar([{ esquema: "eventos", carpeta }]);
  poolWorker = crearPool({ url: base.urlWorker, max: 2 });
});

afterAll(async () => {
  await poolWorker?.end();
  await base?.cerrar();
});

async function codigoDe(promesa: Promise<unknown>): Promise<string | undefined> {
  const error = await promesa.then(
    () => undefined,
    (e: unknown) => e,
  );
  return (error as { code?: string } | undefined)?.code;
}

const filas = async <T>(consulta: string) => (await base.pool.query<T & Record<string, unknown>>(consulta)).rows;

/** Privilegios por columna de eventos que crm_worker recibe directamente (0003): `tabla.columna: privilegio`. */
const DIRECTOS_EN_EVENTOS = [
  "entregas.actualizada_en: SELECT",
  "entregas.actualizada_en: UPDATE",
  "entregas.estado: SELECT",
  "entregas.estado: UPDATE",
  "entregas.evento_id: INSERT",
  "entregas.evento_id: SELECT",
  "entregas.id: INSERT",
  "entregas.id: SELECT",
  "entregas.intentos: SELECT",
  "entregas.intentos: UPDATE",
  "entregas.suscripcion_id: INSERT",
  "entregas.suscripcion_id: SELECT",
  "entregas.ultimo_codigo: SELECT",
  "entregas.ultimo_codigo: UPDATE",
  "entregas.ultimo_error: UPDATE",
  "entregas_agotadas.cerrada_en: UPDATE",
  "entregas_agotadas.cierre: UPDATE",
  "entregas_agotadas.codigo: INSERT",
  "entregas_agotadas.codigo: UPDATE",
  "entregas_agotadas.entrega_id: INSERT",
  "entregas_agotadas.evento_id: INSERT",
  "entregas_agotadas.id: INSERT",
  "entregas_agotadas.intentos: INSERT",
  "entregas_agotadas.intentos: UPDATE",
  "entregas_agotadas.primera_vez_en: INSERT",
  "entregas_agotadas.reenviada_en: UPDATE",
  "entregas_agotadas.suscriptor: INSERT",
  "entregas_agotadas.tipo: INSERT",
  "entregas_agotadas.ultima_vez_en: INSERT",
  "entregas_agotadas.ultima_vez_en: UPDATE",
  "outbox.datos: SELECT",
  "outbox.despachado_en: SELECT",
  "outbox.despachado_en: UPDATE",
  "outbox.externo: SELECT",
  "outbox.id: SELECT",
  "outbox.ocurrido: SELECT",
  "outbox.reservados: SELECT",
  "outbox.seq: SELECT",
  "outbox.tipo: SELECT",
  "outbox.version: SELECT",
  "recepciones.evento_id: INSERT",
  "recepciones.evento_id: SELECT",
  "recepciones.suscriptor: INSERT",
  "recepciones.suscriptor: SELECT",
  "suscripciones.activa: SELECT",
  "suscripciones.id: SELECT",
  "suscripciones.secreto: SELECT",
  "suscripciones.tipos: SELECT",
  "suscripciones.url: SELECT",
];

/** Lo que crm_worker hereda de crm_app en eventos: publicar en el outbox (0002, T1-227), y ver las entregas agotadas y pedir su reenvío (0008, T1-656). */
const HEREDADOS_EN_EVENTOS = [
  "entregas_agotadas.cerrada_en: SELECT",
  "entregas_agotadas.cierre: SELECT",
  "entregas_agotadas.codigo: SELECT",
  "entregas_agotadas.entrega_id: SELECT",
  "entregas_agotadas.evento_id: SELECT",
  "entregas_agotadas.id: SELECT",
  "entregas_agotadas.intentos: SELECT",
  "entregas_agotadas.primera_vez_en: SELECT",
  "entregas_agotadas.reenviada_en: SELECT",
  "entregas_agotadas.reenvio_pedido_en: SELECT",
  "entregas_agotadas.reenvio_pedido_en: UPDATE",
  "entregas_agotadas.suscriptor: SELECT",
  "entregas_agotadas.tipo: SELECT",
  "entregas_agotadas.ultima_vez_en: SELECT",
  "outbox.datos: INSERT",
  "outbox.externo: INSERT",
  "outbox.id: INSERT",
  "outbox.ocurrido: INSERT",
  "outbox.reservados: INSERT",
  "outbox.tipo: INSERT",
  "outbox.version: INSERT",
];

/** Privilegios por tabla de pgboss que crm_worker recibe directamente (0004). */
const TABLAS_DE_PGBOSS = [
  "instance: DELETE",
  "instance: INSERT",
  "instance: SELECT",
  "instance: UPDATE",
  "job: INSERT",
  "job: SELECT",
  "job: UPDATE",
  "job_common: DELETE",
  "job_common: INSERT",
  "job_common: SELECT",
  "job_common: UPDATE",
  "job_dependency: DELETE",
  "job_dependency: SELECT",
  "queue: INSERT",
  "queue: SELECT",
  "queue: UPDATE",
  "schedule: DELETE",
  "schedule: INSERT",
  "schedule: SELECT",
  "schedule: UPDATE",
  "version: SELECT",
  "version: UPDATE",
];

const FUNCIONES_DE_PGBOSS = ["create_queue: EXECUTE", "job_now: EXECUTE"];

describe("permisos de crm_worker", () => {
  it("REQ-PLA-004: lo otorgado directamente a crm_worker en eventos es exactamente lo que usa el despachador, todo por columna", async () => {
    const porTabla = await filas<{ privilegio: string }>(`
      select table_name || ': ' || privilege_type as privilegio from information_schema.table_privileges
       where grantee = 'crm_worker' and table_schema = 'eventos' order by 1`);
    expect(porTabla).toEqual([]);

    const porColumna = await filas<{ privilegio: string }>(`
      select table_name || '.' || column_name || ': ' || privilege_type as privilegio
        from information_schema.column_privileges
       where grantee = 'crm_worker' and table_schema = 'eventos' order by 1`);
    expect(porColumna.map((f) => f.privilegio)).toEqual(DIRECTOS_EN_EVENTOS);

    const rutinas = await filas(`
      select routine_name from information_schema.routine_privileges
       where grantee = 'crm_worker' and routine_schema in ('eventos', 'plataforma')`);
    expect(rutinas).toEqual([]);
  });

  it("REQ-PLA-004: lo efectivo de crm_worker sobre cada columna y tabla de eventos es lo directo más lo que hereda de crm_app, sin DELETE ni TRUNCATE", async () => {
    const columnas = await filas<{ privilegio: string }>(`
      select c.relname || '.' || a.attname || ': ' || p.privilegio as privilegio
        from pg_class c
        join pg_attribute a on a.attrelid = c.oid and a.attnum > 0 and not a.attisdropped
        cross join unnest(array['SELECT', 'INSERT', 'UPDATE', 'REFERENCES']) as p(privilegio)
       where c.relnamespace = 'eventos'::regnamespace and c.relkind in ('r', 'p', 'v', 'm', 'f')
         and has_column_privilege('crm_worker', c.oid, a.attnum, p.privilegio)
       order by 1`);
    expect(columnas.map((f) => f.privilegio)).toEqual([...DIRECTOS_EN_EVENTOS, ...HEREDADOS_EN_EVENTOS].sort());

    const tablas = await filas<{ privilegio: string }>(`
      select c.relname || ': ' || p.privilegio as privilegio
        from pg_class c
        cross join unnest(array['SELECT', 'INSERT', 'UPDATE', 'DELETE', 'TRUNCATE', 'REFERENCES', 'TRIGGER'])
             as p(privilegio)
       where c.relnamespace = 'eventos'::regnamespace and c.relkind in ('r', 'p', 'v', 'm', 'f')
         and has_table_privilege('crm_worker', c.oid, p.privilegio)
       order by 1`);
    expect(tablas).toEqual([]);

    const secuencias = await filas(`
      select c.relname from pg_class c
       where c.relnamespace = 'eventos'::regnamespace and c.relkind = 'S'
         and (has_sequence_privilege('crm_worker', c.oid, 'USAGE') or has_sequence_privilege('crm_worker', c.oid, 'SELECT')
              or has_sequence_privilege('crm_worker', c.oid, 'UPDATE'))`);
    expect(secuencias).toEqual([]);
  });

  it("REQ-PLA-004: en pgboss, crm_worker tiene exactamente USAGE, las tablas y las funciones que usa pg-boss sin migrar, y nada más", async () => {
    const tablas = await filas<{ privilegio: string }>(`
      select table_name || ': ' || privilege_type as privilegio from information_schema.table_privileges
       where grantee = 'crm_worker' and table_schema = 'pgboss' order by 1`);
    expect(tablas.map((f) => f.privilegio)).toEqual(TABLAS_DE_PGBOSS);

    // Lo efectivo, sobre todas las tablas, vistas, particiones y secuencias del esquema (incluidas las que no
    // aparecen arriba, como bam, warning o las particiones de queue_stats).
    const efectivos = await filas<{ privilegio: string }>(`
      select c.relname || ': ' || p.privilegio as privilegio
        from pg_class c
        cross join unnest(array['SELECT', 'INSERT', 'UPDATE', 'DELETE', 'TRUNCATE', 'REFERENCES', 'TRIGGER'])
             as p(privilegio)
       where c.relnamespace = 'pgboss'::regnamespace and c.relkind in ('r', 'p', 'v', 'm', 'f')
         and has_table_privilege('crm_worker', c.oid, p.privilegio)
       order by 1`);
    expect(efectivos.map((f) => f.privilegio)).toEqual(TABLAS_DE_PGBOSS);

    const funciones = await filas<{ privilegio: string }>(`
      select p.proname || ': EXECUTE' as privilegio from pg_proc p
       where p.pronamespace = 'pgboss'::regnamespace and has_function_privilege('crm_worker', p.oid, 'EXECUTE')
       order by 1`);
    expect(funciones.map((f) => f.privilegio)).toEqual(FUNCIONES_DE_PGBOSS);

    const rutinas = await filas<{ privilegio: string }>(`
      select routine_name || ': ' || privilege_type as privilegio from information_schema.routine_privileges
       where grantee = 'crm_worker' and routine_schema = 'pgboss' order by 1`);
    expect(rutinas.map((f) => f.privilegio)).toEqual(FUNCIONES_DE_PGBOSS);

    const secuencias = await filas(`
      select c.relname from pg_class c where c.relnamespace = 'pgboss'::regnamespace and c.relkind = 'S'
         and (has_sequence_privilege('crm_worker', c.oid, 'USAGE') or has_sequence_privilege('crm_worker', c.oid, 'SELECT'))`);
    expect(secuencias).toEqual([]);
  });

  it("REQ-PLA-004: crm_worker no crea nada: ni en pgboss, ni en eventos, ni en la base; y es miembro solo de crm_app", async () => {
    const [privilegios] = await filas(`
      select has_schema_privilege('crm_worker', 'pgboss', 'USAGE') as usage_pgboss,
             has_schema_privilege('crm_worker', 'pgboss', 'CREATE') as create_pgboss,
             has_schema_privilege('crm_worker', 'eventos', 'USAGE') as usage_eventos,
             has_schema_privilege('crm_worker', 'eventos', 'CREATE') as create_eventos,
             has_database_privilege('crm_worker', current_database(), 'CREATE') as create_base,
             has_database_privilege('crm_worker', current_database(), 'TEMPORARY') as temporary_base`);
    expect(privilegios).toEqual({
      usage_pgboss: true,
      create_pgboss: false,
      // Heredado de crm_app (0002).
      usage_eventos: true,
      create_eventos: false,
      create_base: false,
      temporary_base: false,
    });

    const membresias = await filas(`
      select r.rolname as rol, m.inherit_option as hereda, m.set_option as asume
        from pg_auth_members m join pg_roles r on r.oid = m.roleid join pg_roles s on s.oid = m.member
       where s.rolname = 'crm_worker'`);
    expect(membresias).toEqual([{ rol: "crm_app", hereda: true, asume: false }]);
  });

  it.each([
    ["delete en outbox", "delete from eventos.outbox"],
    ["truncate en outbox", "truncate eventos.outbox"],
    ["update de otra columna del outbox", "update eventos.outbox set tipo = 'x'"],
    ["leer publicado_en del outbox", "select publicado_en from eventos.outbox"],
    [
      "insertar un evento ya despachado",
      `insert into eventos.outbox (id, tipo, version, ocurrido, datos, despachado_en)
       values ('evt_w', 'sucesos.suceso-registrado', 1, now(), '{}', now())`,
    ],
    ["update en recepciones", "update eventos.recepciones set suscriptor = 'y'"],
    ["delete en recepciones", "delete from eventos.recepciones"],
    ["leer recibido_en de recepciones", "select recibido_en from eventos.recepciones"],
    ["leer el nombre de una suscripción", "select nombre from eventos.suscripciones"],
    [
      "insert en suscripciones",
      "insert into eventos.suscripciones (id, nombre, url, secreto, tipos) values ('s', 'n', 'https://x', 'k', '{a.b}')",
    ],
    ["update en suscripciones", "update eventos.suscripciones set activa = false"],
    ["delete en suscripciones", "delete from eventos.suscripciones"],
    ["delete en entregas", "delete from eventos.entregas"],
    ["truncate en entregas", "truncate eventos.entregas"],
    ["update del evento de una entrega", "update eventos.entregas set evento_id = 'evt_x'"],
    ["leer ultimo_error de entregas", "select ultimo_error from eventos.entregas"],
    ["delete en entregas agotadas", "delete from eventos.entregas_agotadas"],
    ["truncate en entregas agotadas", "truncate eventos.entregas_agotadas"],
    ["cambiar el evento de una agotada", "update eventos.entregas_agotadas set evento_id = 'evt_x'"],
    ["cambiar el suscriptor de una agotada", "update eventos.entregas_agotadas set suscriptor = 'x.y'"],
    ["cambiar desde cuándo está agotada", "update eventos.entregas_agotadas set primera_vez_en = now()"],
    ["crear una tabla en eventos", "create table eventos.otra (id int)"],
    ["crear una tabla en pgboss", "create table pgboss.otra (id int)"],
    ["crear un esquema", "create schema del_worker"],
    ["crear una tabla temporal", "create temporary table temporal (id int)"],
    ["asumir crm_app", "set role crm_app"],
    ["borrar una cola de pg-boss", "delete from pgboss.queue"],
    ["leer las migraciones asíncronas de pg-boss", "select * from pgboss.bam"],
    ["leer las suscripciones de pg-boss", "select * from pgboss.subscription"],
    ["truncar los trabajos de pg-boss", "truncate pgboss.job"],
    ["borrar trabajos por la tabla padre", "delete from pgboss.job"],
    ["borrar una cola con delete_queue", "select pgboss.delete_queue('eventos-internos')"],
    ["correr DDL con job_table_run", "select pgboss.job_table_run('select 1', 'job_common')"],
  ])("REQ-PLA-004: como crm_worker, %s falla con permiso denegado", async (_caso, sentencia) => {
    expect(await codigoDe(poolWorker.query(sentencia)), sentencia).toBe("42501");
  });
});

describe("crm_app no recibió nada del worker", () => {
  it("REQ-PLA-004: en todo el esquema eventos, crm_app tiene exactamente USAGE, INSERT en las siete columnas del outbox y, en las entregas agotadas, SELECT y UPDATE del pedido de reenvío", async () => {
    const acl = await filas<{ objeto: string; privilegio: string }>(`
      with app as (select oid from pg_roles where rolname = 'crm_app')
      select 'esquema eventos' as objeto, a.privilege_type as privilegio
        from pg_namespace n, aclexplode(n.nspacl) a, app
       where n.nspname = 'eventos' and a.grantee = app.oid
      union all
      select c.relname, a.privilege_type
        from pg_class c, aclexplode(c.relacl) a, app
       where c.relnamespace = 'eventos'::regnamespace and a.grantee = app.oid
      union all
      select c.relname || '.' || att.attname, a.privilege_type
        from pg_class c join pg_attribute att on att.attrelid = c.oid, aclexplode(att.attacl) a, app
       where c.relnamespace = 'eventos'::regnamespace and a.grantee = app.oid
      union all
      select p.oid::regprocedure::text, a.privilege_type
        from pg_proc p, aclexplode(p.proacl) a, app
       where p.pronamespace = 'eventos'::regnamespace and a.grantee = app.oid
      order by 1, 2`);
    expect(acl).toEqual([
      { objeto: "entregas_agotadas.cerrada_en", privilegio: "SELECT" },
      { objeto: "entregas_agotadas.cierre", privilegio: "SELECT" },
      { objeto: "entregas_agotadas.codigo", privilegio: "SELECT" },
      { objeto: "entregas_agotadas.entrega_id", privilegio: "SELECT" },
      { objeto: "entregas_agotadas.evento_id", privilegio: "SELECT" },
      { objeto: "entregas_agotadas.id", privilegio: "SELECT" },
      { objeto: "entregas_agotadas.intentos", privilegio: "SELECT" },
      { objeto: "entregas_agotadas.primera_vez_en", privilegio: "SELECT" },
      { objeto: "entregas_agotadas.reenviada_en", privilegio: "SELECT" },
      { objeto: "entregas_agotadas.reenvio_pedido_en", privilegio: "SELECT" },
      { objeto: "entregas_agotadas.reenvio_pedido_en", privilegio: "UPDATE" },
      { objeto: "entregas_agotadas.suscriptor", privilegio: "SELECT" },
      { objeto: "entregas_agotadas.tipo", privilegio: "SELECT" },
      { objeto: "entregas_agotadas.ultima_vez_en", privilegio: "SELECT" },
      { objeto: "esquema eventos", privilegio: "USAGE" },
      { objeto: "outbox.datos", privilegio: "INSERT" },
      { objeto: "outbox.externo", privilegio: "INSERT" },
      { objeto: "outbox.id", privilegio: "INSERT" },
      { objeto: "outbox.ocurrido", privilegio: "INSERT" },
      { objeto: "outbox.reservados", privilegio: "INSERT" },
      { objeto: "outbox.tipo", privilegio: "INSERT" },
      { objeto: "outbox.version", privilegio: "INSERT" },
    ]);
  });

  it("REQ-PLA-004: crm_app no tiene nada sobre recepciones, suscripciones ni entregas, ni SELECT o UPDATE en el outbox, y sobre las agotadas solo lo de la 0008", async () => {
    const efectivos = await filas<{ privilegio: string }>(`
      select c.relname || coalesce('.' || a.attname, '') || ': ' || p.privilegio as privilegio
        from pg_class c
        left join pg_attribute a on a.attrelid = c.oid and a.attnum > 0 and not a.attisdropped
        cross join unnest(array['SELECT', 'INSERT', 'UPDATE', 'REFERENCES']) as p(privilegio)
       where c.relnamespace = 'eventos'::regnamespace and c.relkind in ('r', 'p')
         and has_column_privilege('crm_app', c.oid, a.attnum, p.privilegio)
       order by 1`);
    expect(efectivos.map((f) => f.privilegio)).toEqual(HEREDADOS_EN_EVENTOS);
  });

  it("REQ-PLA-004: crm_app no tiene USAGE ni ningún privilegio en pgboss, en sus tablas ni en sus funciones", async () => {
    const acl = await filas(`
      with app as (select oid from pg_roles where rolname = 'crm_app')
      select n.nspname as objeto, a.privilege_type as privilegio
        from pg_namespace n, aclexplode(n.nspacl) a, app where n.nspname = 'pgboss' and a.grantee = app.oid
      union all
      select c.relname, a.privilege_type from pg_class c, aclexplode(c.relacl) a, app
       where c.relnamespace = 'pgboss'::regnamespace and a.grantee = app.oid
      union all
      select c.relname || '.' || att.attname, a.privilege_type
        from pg_class c join pg_attribute att on att.attrelid = c.oid, aclexplode(att.attacl) a, app
       where c.relnamespace = 'pgboss'::regnamespace and a.grantee = app.oid
      union all
      select p.proname, a.privilege_type from pg_proc p, aclexplode(p.proacl) a, app
       where p.pronamespace = 'pgboss'::regnamespace and a.grantee = app.oid`);
    expect(acl).toEqual([]);

    const [esquema] = await filas(`
      select has_schema_privilege('crm_app', 'pgboss', 'USAGE') as usage_pgboss,
             has_schema_privilege('crm_app', 'pgboss', 'CREATE') as create_pgboss`);
    expect(esquema).toEqual({ usage_pgboss: false, create_pgboss: false });

    const funciones = await filas(`
      select p.proname from pg_proc p
       where p.pronamespace = 'pgboss'::regnamespace and has_function_privilege('crm_app', p.oid, 'EXECUTE')`);
    expect(funciones).toEqual([]);
  });

  it("REQ-PLA-004: lo otorgado directamente a crm_worker no figura como otorgado a crm_app en information_schema", async () => {
    const otorgados = await filas(`
      select table_schema || '.' || table_name || ': ' || privilege_type as privilegio
        from information_schema.table_privileges
       where grantee = 'crm_app' and table_schema in ('eventos', 'pgboss')
      union all
      select table_schema || '.' || table_name || '.' || column_name || ': ' || privilege_type
        from information_schema.column_privileges
       where grantee = 'crm_app' and table_schema in ('eventos', 'pgboss')
      union all
      select routine_schema || '.' || routine_name || ': ' || privilege_type
        from information_schema.routine_privileges
       where grantee = 'crm_app' and routine_schema in ('eventos', 'pgboss')
      order by 1`);
    expect(otorgados.map((f) => f.privilegio)).toEqual(HEREDADOS_EN_EVENTOS.map((p) => `eventos.${p}`));
  });
});

describe("sin privilegios abiertos", () => {
  it("REQ-PLA-004: ninguna función de pgboss tiene el EXECUTE por omisión ni EXECUTE para PUBLIC", async () => {
    const abiertas = await filas(`
      select p.oid::regprocedure::text as funcion from pg_proc p
       where p.pronamespace = 'pgboss'::regnamespace
         and (p.proacl is null or exists (select from aclexplode(p.proacl) a where a.grantee = 0))`);
    expect(abiertas).toEqual([]);
    const { rows } = await sql<{ n: number }>`
      select count(*)::int as n from pg_proc p where p.pronamespace = 'pgboss'::regnamespace`.execute(base.db);
    expect(rows[0]?.n).toBeGreaterThan(0);
  });

  it("REQ-PLA-004: no hay privilegios por defecto en eventos ni en pgboss", async () => {
    const porDefecto = await filas(`
      select defaclnamespace::regnamespace::text as esquema from pg_default_acl
       where defaclnamespace in ('eventos'::regnamespace, 'pgboss'::regnamespace)`);
    expect(porDefecto).toEqual([]);
  });
});
