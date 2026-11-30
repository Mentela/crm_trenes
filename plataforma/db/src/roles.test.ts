// Roles separados del ADR 0011 en las bases de prueba (T0-40): crm_migrador migra, crm_app solo hace DML según
// grants y crm_auditoria (NOLOGIN) será dueño de la auditoría. Técnico 9.1.4 y 9.2.5; ARO art. 6.
import { randomBytes } from "node:crypto";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  asegurarRolesDePrueba,
  type BaseDePrueba,
  clavesDePrueba,
  crearBaseDePrueba,
  ROLES,
  type RolesDeBase,
} from "./pruebas.ts";

const urlBase = process.env.DATABASE_URL as string;

async function consultar<Fila extends pg.QueryResultRow>(sentencia: string, valores: unknown[] = []) {
  const cliente = new pg.Client({ connectionString: urlBase });
  await cliente.connect();
  try {
    return (await cliente.query<Fila>(sentencia, valores)).rows;
  } finally {
    await cliente.end();
  }
}

/** Roles con nombre propio de un test: se borran al final, así no tocan los compartidos (crm_app…). */
function rolesPropios(): RolesDeBase {
  const sufijo = randomBytes(5).toString("hex");
  return { app: `prueba_${sufijo}_app`, migrador: `prueba_${sufijo}_mig`, auditoria: `prueba_${sufijo}_aud` };
}

async function borrarRoles(roles: RolesDeBase) {
  for (const rol of [roles.migrador, roles.app, roles.auditoria]) await consultar(`drop role if exists "${rol}"`);
}

let base: BaseDePrueba;
let carpeta: string;

beforeAll(async () => {
  base = await crearBaseDePrueba();
  carpeta = await mkdtemp(path.join(tmpdir(), "crm-roles-"));
  await mkdir(path.join(carpeta, "migraciones"));
  await writeFile(path.join(carpeta, "migraciones", "0001-cosas.sql"), "create table cosas (id int primary key);");
});

afterAll(async () => {
  await base?.cerrar();
  if (carpeta) await rm(carpeta, { recursive: true, force: true });
});

describe("roles de base separados en las bases de prueba", () => {
  it("REQ-PLA-003: crm_app y crm_migrador entran con contraseña; crm_auditoria no puede iniciar sesión", async () => {
    const filas = await consultar<{ rolname: string; rolcanlogin: boolean }>(
      "select rolname, rolcanlogin from pg_roles where rolname = any($1) order by rolname",
      [[ROLES.app, ROLES.migrador, ROLES.auditoria]],
    );
    expect(filas).toEqual([
      { rolname: "crm_app", rolcanlogin: true },
      { rolname: "crm_auditoria", rolcanlogin: false },
      { rolname: "crm_migrador", rolcanlogin: true },
    ]);

    const { rows } = await base.poolApp.query<{ usuario: string }>("select current_user as usuario");
    expect(rows[0]?.usuario).toBe("crm_app");
    const migrador = new pg.Client({ connectionString: base.urlMigrador });
    await migrador.connect();
    try {
      expect((await migrador.query("select current_user as usuario")).rows[0]?.usuario).toBe("crm_migrador");
    } finally {
      await migrador.end();
    }
  });

  it("REQ-PLA-003: crm_app no tiene DDL ni membresías", async () => {
    const [atributos] = await consultar(
      `select rolsuper, rolcreaterole, rolcreatedb, rolreplication, rolbypassrls,
              (select count(*)::int from pg_auth_members m where m.member = r.oid) as membresias
         from pg_roles r where rolname = 'crm_app'`,
    );
    expect(atributos).toEqual({
      rolsuper: false,
      rolcreaterole: false,
      rolcreatedb: false,
      rolreplication: false,
      rolbypassrls: false,
      membresias: 0,
    });

    const [privilegios] = (
      await base.poolApp.query(
        `select has_database_privilege(current_database(), 'CREATE') as crear_esquema,
                has_database_privilege(current_database(), 'TEMPORARY') as temporales,
                has_schema_privilege('public', 'CREATE') as crear_en_public`,
      )
    ).rows;
    expect(privilegios).toEqual({ crear_esquema: false, temporales: false, crear_en_public: false });
    await expect(base.poolApp.query("create schema intruso")).rejects.toMatchObject({ code: "42501" });
    await expect(base.poolApp.query("create table public.intrusa (id int)")).rejects.toMatchObject({
      code: "42501",
    });
  });

  it("REQ-PLA-003: crm_migrador es miembro de crm_auditoria y crm_app no puede heredarlo ni usarlo", async () => {
    const [roles] = await consultar(
      `select pg_has_role('crm_migrador', 'crm_auditoria', 'MEMBER') as migrador_miembro,
              pg_has_role('crm_migrador', 'crm_auditoria', 'SET') as migrador_set,
              pg_has_role('crm_app', 'crm_auditoria', 'MEMBER') as app_miembro,
              pg_has_role('crm_app', 'crm_auditoria', 'USAGE') as app_hereda,
              pg_has_role('crm_app', 'crm_auditoria', 'SET') as app_set,
              pg_has_role('crm_app', 'crm_migrador', 'MEMBER') as app_migrador`,
    );
    expect(roles).toEqual({
      migrador_miembro: true,
      migrador_set: true,
      app_miembro: false,
      app_hereda: false,
      app_set: false,
      app_migrador: false,
    });
    await expect(base.poolApp.query("set role crm_auditoria")).rejects.toMatchObject({ code: "42501" });
  });

  it("REQ-PLA-003: migra como crm_migrador, que queda dueño de los esquemas y del registro de migraciones", async () => {
    const aplicadas = await base.migrar([{ esquema: "deposito", carpeta: path.join(carpeta, "migraciones") }]);

    expect(aplicadas.map((m) => `${m.esquema}/${m.nombre}`)).toEqual(["deposito/0001-cosas.sql"]);
    const { rows } = await base.pool.query<{ objeto: string; dueno: string }>(
      `select c.relnamespace::regnamespace::text || '.' || c.relname as objeto, pg_get_userbyid(c.relowner) as dueno
         from pg_class c where c.oid in ('deposito.cosas'::regclass, 'plataforma.migraciones'::regclass)
       union all
       select nspname, pg_get_userbyid(nspowner) from pg_namespace where nspname in ('deposito', 'plataforma')
       order by objeto`,
    );
    expect(rows).toEqual([
      { objeto: "deposito", dueno: "crm_migrador" },
      { objeto: "deposito.cosas", dueno: "crm_migrador" },
      { objeto: "plataforma", dueno: "crm_migrador" },
      { objeto: "plataforma.migraciones", dueno: "crm_migrador" },
    ]);
    // Sin grants explícitos, la aplicación no ve las tablas del módulo.
    await expect(base.poolApp.query("select * from deposito.cosas")).rejects.toMatchObject({ code: "42501" });
  });

  it("REQ-PLA-003: los roles se aseguran una sola vez aunque varios procesos los pidan a la vez", async () => {
    const roles = rolesPropios();
    try {
      await Promise.all(Array.from({ length: 6 }, () => asegurarRolesDePrueba(urlBase, roles)));

      const filas = await consultar<{ rolname: string; rolcanlogin: boolean }>(
        "select rolname, rolcanlogin from pg_roles where rolname = any($1) order by rolname",
        [Object.values(roles)],
      );
      expect(filas).toEqual([
        { rolname: roles.app, rolcanlogin: true },
        { rolname: roles.auditoria, rolcanlogin: false },
        { rolname: roles.migrador, rolcanlogin: true },
      ]);
      const [miembro] = await consultar(
        "select pg_has_role($1, $2, 'MEMBER') as migrador, pg_has_role($3, $2, 'MEMBER') as app",
        [roles.migrador, roles.auditoria, roles.app],
      );
      expect(miembro).toEqual({ migrador: true, app: false });
      // Si ya están, asegurarlos de nuevo no cambia nada.
      await asegurarRolesDePrueba(urlBase, roles);
    } finally {
      await borrarRoles(roles);
    }
  });

  it("REQ-PLA-003: un rol que ya existía con otros atributos u otra contraseña queda como lo pide el ADR 0011", async () => {
    const roles = rolesPropios();
    try {
      await consultar(`create role "${roles.app}" login createdb password 'otra_clave'`);
      await consultar(`create role "${roles.auditoria}" login`);

      await asegurarRolesDePrueba(urlBase, roles);

      const filas = await consultar(
        "select rolname, rolcanlogin, rolcreatedb from pg_roles where rolname = any($1) order by rolname",
        [[roles.app, roles.auditoria]],
      );
      expect(filas).toEqual([
        { rolname: roles.app, rolcanlogin: true, rolcreatedb: false },
        { rolname: roles.auditoria, rolcanlogin: false, rolcreatedb: false },
      ]);
      const url = new URL(urlBase);
      url.username = roles.app;
      url.password = clavesDePrueba().app;
      const cliente = new pg.Client({ connectionString: url.toString() });
      await cliente.connect();
      await cliente.end();
    } finally {
      await borrarRoles(roles);
    }
  });

  it("REQ-PLA-003: se niega a seguir si la aplicación es miembro de otro rol", async () => {
    const roles = rolesPropios();
    try {
      await asegurarRolesDePrueba(urlBase, roles);
      await consultar(`grant "${roles.auditoria}" to "${roles.app}"`);

      await expect(asegurarRolesDePrueba(urlBase, roles)).rejects.toThrow(/no hereda roles/);
    } finally {
      await borrarRoles(roles);
    }
  });

  it("las contraseñas de prueba salen de CRM_CLAVE_APP, CRM_CLAVE_MIGRADOR y CRM_CLAVE_EXPORTACION, y los nombres se validan", async () => {
    expect(clavesDePrueba({ CRM_CLAVE_APP: "a", CRM_CLAVE_MIGRADOR: "m", CRM_CLAVE_EXPORTACION: "e" })).toEqual({
      app: "a",
      migrador: "m",
      exportacion: "e",
    });
    expect(clavesDePrueba({})).toEqual({ app: "crm_app", migrador: "crm_migrador", exportacion: "crm_exportacion" });
    await expect(
      asegurarRolesDePrueba(urlBase, { app: 'x"; drop role crm; --', migrador: "m", auditoria: "a" }),
    ).rejects.toThrow(/inválido/);
  });
});
