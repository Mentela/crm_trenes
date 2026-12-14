// Instalación del esquema de pg-boss por el migrador (ADR 0018, opción ii; T1-248): la migración 0004 aplica con
// `base.migrar()` (crm_migrador) dentro de su transacción, deja la versión que espera la librería (el worker arranca
// con `migrate: false` como crm_worker), es idempotente si pg-boss ya estaba instalado y, si falla a mitad, no deja
// nada.
import { readFile } from "node:fs/promises";
import path from "node:path";
import { crearPool } from "@crm/db";
import { type BaseDePrueba, crearBaseDePrueba } from "@crm/db/pruebas";
import { PgBoss } from "pg-boss";
import { afterEach, describe, expect, it } from "vitest";

const carpeta = path.resolve(import.meta.dirname, "../db/migraciones");
const fuentes = [{ esquema: "eventos", carpeta }];

/** La versión de esquema que espera la librería instalada (`pgboss.schema` de su package.json). */
async function versionEsperada(): Promise<number> {
  const paquete = JSON.parse(
    await readFile(path.resolve(import.meta.dirname, "../node_modules/pg-boss/package.json"), "utf8"),
  ) as { version: string; pgboss: { schema: number } };
  return paquete.pgboss.schema;
}

const bases: BaseDePrueba[] = [];
async function nuevaBase() {
  const base = await crearBaseDePrueba();
  bases.push(base);
  return base;
}

afterEach(async () => {
  await Promise.all(bases.splice(0).map((b) => b.cerrar()));
});

/** pg-boss como lo arranca el worker (apps/worker/src/worker.ts), con la credencial dada. */
async function arrancarPgBoss(url: string, opciones: { migrate: boolean }) {
  const errores: unknown[] = [];
  const boss = new PgBoss({ connectionString: url, max: 2, schedule: true, supervise: true, ...opciones });
  boss.on("error", (error) => errores.push(error));
  await boss.start();
  return { boss, errores };
}

const versionInstalada = async (base: BaseDePrueba) =>
  (await base.pool.query<{ version: number }>("select version from pgboss.version")).rows;

/**
 * Foto del esquema pgboss: cada objeto con su tipo y dueño, las columnas de las tablas, las funciones con su ACL y los
 * privilegios por tabla. Sirve para comparar dos instalaciones.
 */
async function fotoDePgBoss(base: BaseDePrueba) {
  const { rows: objetos } = await base.pool.query(`
    select c.relname as nombre, c.relkind as tipo, pg_get_userbyid(c.relowner) as duenio,
           coalesce(c.relacl::text[], '{}') as acl
      from pg_class c where c.relnamespace = 'pgboss'::regnamespace
     order by c.relname`);
  const { rows: columnas } = await base.pool.query(`
    select table_name as tabla, column_name as columna, data_type as tipo
      from information_schema.columns where table_schema = 'pgboss' order by table_name, ordinal_position`);
  const { rows: funciones } = await base.pool.query(`
    select p.oid::regprocedure::text as funcion, pg_get_userbyid(p.proowner) as duenio,
           coalesce(p.proacl::text[], '{}') as acl, md5(p.prosrc) as cuerpo
      from pg_proc p where p.pronamespace = 'pgboss'::regnamespace order by 1`);
  const { rows: esquema } = await base.pool.query(`
    select pg_get_userbyid(nspowner) as duenio, nspacl::text[] as acl from pg_namespace where nspname = 'pgboss'`);
  return { esquema, objetos, columnas, funciones, version: await versionInstalada(base) };
}

/** Corre el SQL de la migración de pg-boss como crm_migrador, como lo hace el migrador (una transacción). */
async function correrInstalacionDeNuevo(base: BaseDePrueba) {
  const contenido = await readFile(path.join(carpeta, "0004-pg-boss.sql"), "utf8");
  const pool = crearPool({ url: base.urlMigrador, max: 1 });
  const cliente = await pool.connect();
  try {
    await cliente.query("begin");
    await cliente.query("set local search_path to eventos, public");
    await cliente.query(contenido);
    await cliente.query("commit");
  } catch (error) {
    await cliente.query("rollback");
    throw error;
  } finally {
    cliente.release();
    await pool.end();
  }
}

const aplicadas = async (base: BaseDePrueba) =>
  (
    await base.pool.query<{ nombre: string }>(
      "select nombre from plataforma.migraciones where esquema = 'eventos' order by nombre",
    )
  ).rows.map((f) => f.nombre);

describe("instalación de pg-boss por el migrador", () => {
  it("REQ-PLA-004: base.migrar() instala pgboss con la versión que espera la librería, y el worker arranca sin migrar como crm_worker", async () => {
    const base = await nuevaBase();
    await base.migrar(fuentes);

    expect(await versionInstalada(base)).toEqual([{ version: await versionEsperada() }]);
    const { rows } = await base.pool.query<{ duenio: string }>(
      "select pg_get_userbyid(nspowner) as duenio from pg_namespace where nspname = 'pgboss'",
    );
    expect(rows).toEqual([{ duenio: "crm_migrador" }]);

    // `migrate: false`: no falla con «pg-boss is not installed» ni «requires migrations».
    const { boss, errores } = await arrancarPgBoss(base.urlWorker, { migrate: false });
    try {
      expect(await boss.schemaVersion()).toBe(await versionEsperada());
      await boss.createQueue("prueba.instalacion");
      const id = await boss.send("prueba.instalacion", { hola: 1 });
      const [trabajo] = await boss.fetch("prueba.instalacion");
      expect(trabajo?.id).toBe(id);
      await boss.complete("prueba.instalacion", String(id));

      // Lo que hace apps/worker con pg-boss: tareas programadas (tareas.ts), trabajos a demanda con su cola, un
      // trabajo cancelado y uno que falla y se reintenta (trabajos.ts), y el mantenimiento.
      await boss.createQueue("prueba.tarea", { policy: "singleton" });
      await boss.schedule("prueba.tarea", "0 3 * * *", null, { tz: "America/Argentina/Buenos_Aires" });
      expect((await boss.getSchedules()).map((s) => s.name)).toEqual(["prueba.tarea"]);
      await boss.unschedule("prueba.tarea");
      expect(await boss.getSchedules()).toEqual([]);
      await boss.createQueue("prueba.demanda", { policy: "exclusive", retryLimit: 2, expireInSeconds: 60 });
      expect(await boss.getQueue("prueba.demanda")).toMatchObject({ name: "prueba.demanda", policy: "exclusive" });
      const cancelado = await boss.send("prueba.demanda", { n: 1 }, { singletonKey: "a" });
      await boss.cancel("prueba.demanda", String(cancelado));
      const fallido = await boss.send("prueba.demanda", { n: 2 }, { singletonKey: "b" });
      const [tomado] = await boss.fetch("prueba.demanda");
      expect(tomado?.id).toBe(fallido);
      await boss.fail("prueba.demanda", String(fallido), { motivo: "prueba" });
      expect(await boss.getJobById("prueba.demanda", String(fallido))).toMatchObject({ state: "retry" });
      await boss.supervise();
    } finally {
      await boss.stop({ graceful: false, close: true });
    }
    expect(errores).toEqual([]);
  }, 30_000);

  it("REQ-PLA-004: correr la instalación dos veces sobre la misma base no falla y deja el mismo esquema y los mismos grants", async () => {
    const base = await nuevaBase();
    await base.migrar(fuentes);
    const antes = await fotoDePgBoss(base);

    await correrInstalacionDeNuevo(base);

    expect(await fotoDePgBoss(base)).toEqual(antes);
  });

  it("REQ-PLA-004: sobre una base donde la librería ya instaló pg-boss, la migración no lo reinstala y deja el mismo esquema y los mismos grants", async () => {
    const limpia = await nuevaBase();
    await limpia.migrar(fuentes);

    const base = await nuevaBase();
    // Como lo hacía el worker al arrancar antes de esta tarea (`migrate: true`), con el rol que después migra.
    const { boss } = await arrancarPgBoss(base.urlMigrador, { migrate: true });
    await boss.stop({ graceful: false, close: true });
    expect(await versionInstalada(base)).toEqual([{ version: await versionEsperada() }]);

    await base.migrar(fuentes);

    expect(await aplicadas(base)).toContain("0004-pg-boss.sql");
    const { objetos, columnas, funciones, esquema, version } = await fotoDePgBoss(base);
    expect({ objetos, columnas, funciones, esquema, version }).toEqual(await fotoDePgBoss(limpia));
  }, 30_000);

  it("REQ-PLA-004: si pg-boss está instalado con otra versión, la migración falla, dice cuál encontró y cuál espera, y no queda aplicada", async () => {
    const base = await nuevaBase();
    const { boss } = await arrancarPgBoss(base.urlMigrador, { migrate: true });
    await boss.stop({ graceful: false, close: true });
    await base.pool.query("update pgboss.version set version = 45");

    await expect(base.migrar(fuentes)).rejects.toThrow(
      new RegExp(`versión de esquema 45 y esta migración instala la ${await versionEsperada()}`),
    );
    expect(await aplicadas(base)).not.toContain("0004-pg-boss.sql");
    expect(await versionInstalada(base)).toEqual([{ version: 45 }]);
  }, 30_000);

  it("REQ-PLA-004: si el esquema pgboss es de otro rol, la migración falla y dice de quién es", async () => {
    const base = await nuevaBase();
    // El administrador de la base (una base de desarrollo donde el worker arrancó con esa credencial).
    const { boss } = await arrancarPgBoss(base.url, { migrate: true });
    await boss.stop({ graceful: false, close: true });
    const { rows } = await base.pool.query<{ duenio: string }>(
      "select pg_get_userbyid(nspowner) as duenio from pg_namespace where nspname = 'pgboss'",
    );

    await expect(base.migrar(fuentes)).rejects.toThrow(
      `El esquema pgboss es de ${rows[0]?.duenio} y esta migración corre como crm_migrador`,
    );
    expect(await aplicadas(base)).not.toContain("0004-pg-boss.sql");
  }, 30_000);

  it("REQ-PLA-004: si pgboss lo instaló el administrador, el error dice de quién es, quién migra y cómo recuperarlo, y con esa recuperación la base queda como una limpia", async () => {
    const limpia = await nuevaBase();
    await limpia.migrar(fuentes);

    const base = await nuevaBase();
    // Una base de desarrollo donde el worker arrancó con `migrate: true` y la credencial del administrador.
    const { boss } = await arrancarPgBoss(base.url, { migrate: true });
    await boss.stop({ graceful: false, close: true });
    const { rows } = await base.pool.query<{ duenio: string }>(
      "select pg_get_userbyid(nspowner) as duenio from pg_namespace where nspname = 'pgboss'",
    );
    const administrador = rows[0]?.duenio;
    expect(administrador).toBeTruthy();
    expect(administrador).not.toBe("crm_migrador");

    // ADR 0018 y T1-281: no se reasigna; falla con el dueño, quien migra y la recuperación.
    const error = await base.migrar(fuentes).then(
      () => undefined,
      (e: unknown) => e,
    );
    expect(error).toBeInstanceOf(Error);
    const mensaje = (error as Error).message;
    expect(mensaje).toContain(`El esquema pgboss es de ${administrador} y esta migración corre como crm_migrador`);
    expect(mensaje).toContain("drop schema pgboss cascade");
    expect(mensaje).toContain("volvé a migrar");
    expect(await aplicadas(base)).toEqual([
      "0001-eventos.sql",
      "0002-app-publica-en-outbox.sql",
      "0003-worker-despacha.sql",
    ]);
    const { rows: siguen } = await base.pool.query<{ duenio: string }>(
      "select pg_get_userbyid(nspowner) as duenio from pg_namespace where nspname = 'pgboss'",
    );
    expect(siguen).toEqual([{ duenio: administrador }]);

    // La recuperación de SPEC.md («Esquema de pg-boss»): como administrador, borrar el esquema y volver a migrar.
    await base.pool.query("drop schema pgboss cascade");
    await base.migrar(fuentes);

    expect(await aplicadas(base)).toContain("0004-pg-boss.sql");
    const { objetos, columnas, funciones, esquema, version } = await fotoDePgBoss(base);
    expect({ objetos, columnas, funciones, esquema, version }).toEqual(await fotoDePgBoss(limpia));
  }, 30_000);

  it("REQ-PLA-004: con una falla forzada a mitad de la instalación no queda nada de pgboss ni la migración marcada como aplicada", async () => {
    const base = await nuevaBase();
    // Un disparador de eventos de la base que rechaza la creación de una tabla de pg-boss del medio del script.
    await base.pool.query(`
      create function public.chocar_en_pgboss() returns event_trigger language plpgsql as $$
      begin
        if exists (select from pg_event_trigger_ddl_commands()
                    where object_identity = 'pgboss.warning' and command_tag = 'CREATE TABLE') then
          raise exception 'choque forzado con pgboss.warning';
        end if;
      end $$;
      create event trigger chocar_en_pgboss on ddl_command_end execute function public.chocar_en_pgboss();`);

    try {
      await expect(base.migrar(fuentes)).rejects.toThrow(/0004-pg-boss\.sql falló y se revirtió: .*choque forzado/s);
    } finally {
      await base.pool.query("drop event trigger chocar_en_pgboss; drop function public.chocar_en_pgboss()");
    }

    expect(await aplicadas(base)).toEqual([
      "0001-eventos.sql",
      "0002-app-publica-en-outbox.sql",
      "0003-worker-despacha.sql",
    ]);
    const { rows } = await base.pool.query<{ n: number }>(
      "select count(*)::int as n from pg_namespace where nspname = 'pgboss'",
    );
    expect(rows).toEqual([{ n: 0 }]);

    // Sin el choque, la siguiente corrida la instala completa.
    await base.migrar(fuentes);
    expect(await versionInstalada(base)).toEqual([{ version: await versionEsperada() }]);
  }, 30_000);
});
