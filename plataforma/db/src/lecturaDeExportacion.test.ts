// Rol de solo lectura crm_exportacion (T1-124, ADR 0015 opción A; técnico 9.2.6: al final de la concesión se
// entregan datos, configuraciones y bases). Lee todas las tablas de la aplicación, incluida la auditoría, y no
// escribe nada; crm_app no cambia (ADR 0011).
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { otorgarLecturaDeExportacion, ROL_DE_EXPORTACION } from "./lecturaDeExportacion.ts";
import { descubrirFuentes } from "./monorepo.ts";
import { type BaseDePrueba, clavesDePrueba, crearBaseDePrueba, ROLES } from "./pruebas.ts";

const raiz = fileURLToPath(new URL("../../../", import.meta.url));

let base: BaseDePrueba;
let exportacion: pg.Pool;
let carpeta: string;
let esquemasDelMonorepo: string[];

/** Tablas padre (lo que lee `exportarEsquemaCompleto`) de `esquemas`. */
async function tablasPadre(esquemas: string[]) {
  const { rows } = await base.pool.query<{ tabla: string }>(
    `select format('%I.%I', n.nspname, c.relname) as tabla
       from pg_class c join pg_namespace n on n.oid = c.relnamespace
      where n.nspname = any($1) and c.relkind in ('r', 'p') and not c.relispartition
      order by 1`,
    [esquemas],
  );
  return rows.map((f) => f.tabla);
}

async function privilegios(tablas: string[]) {
  const { rows } = await exportacion.query<{
    tabla: string;
    leer: boolean;
    insertar: boolean;
    actualizar: boolean;
    borrar: boolean;
  }>(
    `select t as tabla,
            has_table_privilege(t, 'SELECT') as leer,
            has_table_privilege(t, 'INSERT') as insertar,
            has_table_privilege(t, 'UPDATE') as actualizar,
            has_table_privilege(t, 'DELETE') as borrar
       from unnest($1::text[]) t order by 1`,
    [tablas],
  );
  return rows;
}

beforeAll(async () => {
  base = await crearBaseDePrueba();
  await base.migrar(raiz);
  esquemasDelMonorepo = (await descubrirFuentes(raiz)).map((f) => f.esquema);
  exportacion = new pg.Pool({ connectionString: base.urlExportacion, max: 2 });
  carpeta = await mkdtemp(path.join(tmpdir(), "crm-exportacion-"));
}, 120_000);

afterAll(async () => {
  await exportacion?.end();
  await base?.cerrar();
  if (carpeta) await rm(carpeta, { recursive: true, force: true });
});

describe("rol de solo lectura crm_exportacion", () => {
  it("REQ-PLA-011: las bases de prueba crean crm_exportacion con LOGIN y clave de prueba, sin superusuario, CREATEROLE, BYPASSRLS ni membresías de los otros roles", async () => {
    expect(ROLES.exportacion).toBe(ROL_DE_EXPORTACION);
    expect(clavesDePrueba({ CRM_CLAVE_EXPORTACION: "x" }).exportacion).toBe("x");
    expect(new URL(base.urlExportacion).password).toBe(clavesDePrueba().exportacion);

    const { rows } = await exportacion.query(
      `select current_user as usuario, rolsuper, rolcreaterole, rolbypassrls, rolcreatedb, rolreplication,
              pg_has_role(current_user, 'crm_app', 'MEMBER') as app,
              pg_has_role(current_user, 'crm_migrador', 'MEMBER') as migrador,
              pg_has_role(current_user, 'crm_auditoria', 'MEMBER') as auditoria,
              (select count(*)::int from pg_auth_members m where m.member = r.oid) as membresias
         from pg_roles r where rolname = current_user`,
    );
    expect(rows[0]).toEqual({
      usuario: "crm_exportacion",
      rolsuper: false,
      rolcreaterole: false,
      rolbypassrls: false,
      rolcreatedb: false,
      rolreplication: false,
      app: false,
      migrador: false,
      auditoria: false,
      membresias: 0,
    });
  });

  it("REQ-PLA-011: con todas las migraciones del monorepo, lee todas las tablas padre (auditoria.registro y auditoria.cabeza incluidas) y no tiene DML", async () => {
    const tablas = await tablasPadre(esquemasDelMonorepo);
    expect(tablas).toEqual(expect.arrayContaining(["auditoria.registro", "auditoria.cabeza"]));

    const filas = await privilegios(tablas);
    expect(filas.filter((f) => !f.leer).map((f) => f.tabla)).toEqual([]);
    expect(filas.filter((f) => f.insertar || f.actualizar || f.borrar).map((f) => f.tabla)).toEqual([]);
    expect(filas).toHaveLength(tablas.length);

    // En auditoria los grants son explícitos y los otorga su dueño, crm_auditoria (ADR 0011).
    const { rows: otorgantes } = await base.pool.query(
      `select c.oid::regclass::text as tabla, a.grantor::regrole::text as otorgante, a.privilege_type as privilegio
         from pg_class c, aclexplode(c.relacl) a
        where c.oid in ('auditoria.registro'::regclass, 'auditoria.cabeza'::regclass)
          and a.grantee = (select oid from pg_roles where rolname = 'crm_exportacion')
        order by c.relname collate "C"`,
    );
    expect(otorgantes).toEqual([
      { tabla: "auditoria.cabeza", otorgante: "crm_auditoria", privilegio: "SELECT" },
      { tabla: "auditoria.registro", otorgante: "crm_auditoria", privilegio: "SELECT" },
    ]);

    const { rows } = await exportacion.query<{ secuencia: string }>("select secuencia from auditoria.cabeza");
    expect(rows).toHaveLength(1);
    await expect(exportacion.query("update auditoria.cabeza set secuencia = secuencia")).rejects.toMatchObject({
      code: "42501",
    });
    await expect(exportacion.query("delete from auditoria.registro")).rejects.toMatchObject({ code: "42501" });
  });

  it("REQ-PLA-011: una tabla que agrega una migración posterior también queda legible, en un esquema nuevo y en uno ya migrado", async () => {
    const nuevo = path.join(carpeta, "nuevo");
    await mkdir(nuevo);
    await writeFile(path.join(nuevo, "0001-cosas.sql"), "create table cosas (id int primary key);");
    await base.migrar([{ esquema: "posterior_exp", carpeta: nuevo }]);
    expect((await privilegios(["posterior_exp.cosas"]))[0]).toMatchObject({ leer: true, insertar: false });

    await writeFile(
      path.join(nuevo, "0002-mas-cosas.sql"),
      "create table mas_cosas (id int primary key) partition by range (id);" +
        "create table mas_cosas_1 partition of mas_cosas for values from (0) to (100);" +
        "insert into mas_cosas values (7);",
    );
    await base.migrar([{ esquema: "posterior_exp", carpeta: nuevo }]);
    expect(await privilegios(["posterior_exp.mas_cosas"])).toEqual([
      { tabla: "posterior_exp.mas_cosas", leer: true, insertar: false, actualizar: false, borrar: false },
    ]);
    // La partición no recibe grant propio: se lee por la padre.
    expect((await privilegios(["posterior_exp.mas_cosas_1"]))[0]?.leer).toBe(false);
    expect((await exportacion.query("select id from posterior_exp.mas_cosas")).rows).toEqual([{ id: 7 }]);
  });

  it("REQ-PLA-011: no hay ningún privilegio por defecto para crm_exportacion, ni por esquema ni global", async () => {
    const { rows } = await base.pool.query(
      `select d.defaclrole::regrole::text as dueno, d.defaclnamespace::regnamespace::text as esquema
         from pg_default_acl d, aclexplode(d.defaclacl) a
        where a.grantee = (select oid from pg_roles where rolname = 'crm_exportacion')`,
    );
    expect(rows).toEqual([]);
  });

  it("REQ-PLA-011: lee de auditoria.registro las filas de una partición que crear_particiones() crea después de migrar", async () => {
    const mes = "2020-02-01";
    const registradoEn = "2020-02-15T12:00:00.000Z";
    const cliente = await base.pool.connect();
    try {
      await cliente.query("select auditoria.crear_particiones($1::date, 1)", [mes]);
      await cliente.query(
        `insert into auditoria.registro
           (secuencia, registrado_en, actor, accion, recurso, antes, despues, huella_anterior, huella)
         select c.secuencia + 1, $1::timestamptz, 'prueba', 'exportar', 'exportacion/1', null, null, c.huella,
                auditoria.huella_de(c.secuencia + 1, $1::timestamptz, 'prueba', 'exportar', 'exportacion/1',
                                    null, null, c.huella)
           from auditoria.cabeza c`,
        [registradoEn],
      );
    } finally {
      cliente.release();
    }

    const { rows } = await exportacion.query<{ particion: string; recurso: string }>(
      "select tableoid::regclass::text as particion, recurso from auditoria.registro where recurso = 'exportacion/1'",
    );
    expect(rows).toEqual([{ particion: "auditoria.registro_2020_02", recurso: "exportacion/1" }]);
  });

  it("REQ-PLA-011: si el rol no existe, el paso no hace nada y la migración sigue", async () => {
    const cliente = await base.pool.connect();
    try {
      await otorgarLecturaDeExportacion(cliente, ["auditoria"], "rol_que_no_existe_t1_124");
      const { rows } = await cliente.query(
        "select count(*)::int as n from pg_roles where rolname = 'rol_que_no_existe_t1_124'",
      );
      expect(rows[0]).toEqual({ n: 0 });
    } finally {
      cliente.release();
    }
  });

  it("REQ-PLA-011: crm_app no gana nada: sigue sin leer auditoria.cabeza", async () => {
    const { rows } = await base.poolApp.query(
      "select has_table_privilege('auditoria.cabeza', 'SELECT') as cabeza, has_table_privilege('auditoria.registro', 'UPDATE') as actualizar",
    );
    expect(rows[0]).toEqual({ cabeza: false, actualizar: false });
  });
});
