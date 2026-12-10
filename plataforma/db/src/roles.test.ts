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

/** Como `rolesPropios`, con un rol de worker propio (ADR 0018). */
function rolesPropiosConWorker(): RolesDeBase {
  const roles = rolesPropios();
  return { ...roles, worker: roles.app.replace(/_app$/, "_wrk") };
}

async function borrarRoles(roles: RolesDeBase) {
  for (const rol of [roles.worker, roles.migrador, roles.app, roles.auditoria]) {
    if (rol) await consultar(`drop role if exists "${rol}"`);
  }
}

/** Membresías de `miembro` en `pg_auth_members`, con sus opciones (PostgreSQL 16 o más). */
async function membresiasDe(miembro: string) {
  return consultar<{ rol: string; inherit: boolean; set: boolean; admin: boolean }>(
    `select r.rolname as rol, m.inherit_option as inherit, m.set_option as set, m.admin_option as admin
       from pg_auth_members m join pg_roles r on r.oid = m.roleid join pg_roles s on s.oid = m.member
      where s.rolname = $1 order by r.rolname`,
    [miembro],
  );
}

/** Abre una conexión con `url`, corre `trabajo` y la cierra. */
async function conectadoCon<T>(url: string, trabajo: (cliente: pg.Client) => Promise<T>) {
  const cliente = new pg.Client({ connectionString: url });
  await cliente.connect();
  try {
    return await trabajo(cliente);
  } finally {
    await cliente.end();
  }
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

  it("las contraseñas de prueba salen de CRM_CLAVE_APP, CRM_CLAVE_MIGRADOR, CRM_CLAVE_EXPORTACION y CRM_CLAVE_WORKER, y los nombres se validan", async () => {
    expect(
      clavesDePrueba({
        CRM_CLAVE_APP: "a",
        CRM_CLAVE_MIGRADOR: "m",
        CRM_CLAVE_EXPORTACION: "e",
        CRM_CLAVE_WORKER: "w",
      }),
    ).toEqual({
      app: "a",
      migrador: "m",
      exportacion: "e",
      worker: "w",
    });
    expect(clavesDePrueba({})).toEqual({
      app: "crm_app",
      migrador: "crm_migrador",
      exportacion: "crm_exportacion",
      worker: "crm_worker",
    });
    await expect(
      asegurarRolesDePrueba(urlBase, { app: 'x"; drop role crm; --', migrador: "m", auditoria: "a" }),
    ).rejects.toThrow(/inválido/);
  });
});

// Rol del worker (ADR 0018, opción B; T1-250): atiende con su propio rol, miembro de crm_app con herencia y sin SET,
// para que los handlers escriban con el DML de crm_app en la transacción de la recepción, sin DDL (ADR 0011).
describe("rol crm_worker en las bases de prueba (ADR 0018)", () => {
  it("REQ-PLA-003: crm_worker entra con la clave de prueba y no es superusuario ni crea bases, roles, replica o saltea RLS", async () => {
    expect(ROLES.worker).toBe("crm_worker");
    const [atributos] = await consultar(
      `select rolcanlogin, rolsuper, rolcreatedb, rolcreaterole, rolreplication, rolbypassrls, rolinherit
         from pg_roles where rolname = 'crm_worker'`,
    );
    expect(atributos).toEqual({
      rolcanlogin: true,
      rolsuper: false,
      rolcreatedb: false,
      rolcreaterole: false,
      rolreplication: false,
      rolbypassrls: false,
      rolinherit: true,
    });
    const usuario = await conectadoCon(
      base.urlWorker,
      async (c) => (await c.query("select current_user as u")).rows[0]?.u,
    );
    expect(usuario).toBe("crm_worker");
  });

  it("REQ-PLA-003: crm_worker es miembro solo de crm_app, con herencia, sin SET ni ADMIN; crm_app sigue sin membresías", async () => {
    expect(await membresiasDe("crm_worker")).toEqual([{ rol: "crm_app", inherit: true, set: false, admin: false }]);
    expect(await membresiasDe("crm_app")).toEqual([]);
  });

  it("REQ-PLA-003: crm_worker hereda el DML de crm_app: lee y escribe una tabla con grants solo a crm_app", async () => {
    await base.pool.query(`
      create schema prueba_worker;
      create table prueba_worker.cosas (id int primary key);
      grant usage on schema prueba_worker to crm_app;
      grant select, insert on prueba_worker.cosas to crm_app;`);
    // En la base de prueba (no en la de DATABASE_URL): crm_worker no tiene grants propios sobre la tabla.
    const { rows: propios } = await base.pool.query(
      `select count(*)::int as grants from information_schema.role_table_grants
        where grantee = 'crm_worker' and table_schema = 'prueba_worker'`,
    );
    expect(propios).toEqual([{ grants: 0 }]);
    const { rows: deLaApp } = await base.pool.query(
      `select count(*)::int as grants from information_schema.role_table_grants
        where grantee = 'crm_app' and table_schema = 'prueba_worker'`,
    );
    expect(deLaApp).toEqual([{ grants: 2 }]);

    const filas = await conectadoCon(base.urlWorker, async (c) => {
      await c.query("insert into prueba_worker.cosas (id) values (1)");
      return (await c.query("select id from prueba_worker.cosas")).rows;
    });
    expect(filas).toEqual([{ id: 1 }]);
  });

  it("REQ-PLA-003: crm_worker no puede asumir crm_app con set role", async () => {
    await conectadoCon(base.urlWorker, async (c) => {
      await expect(c.query("set role crm_app")).rejects.toMatchObject({ code: "42501" });
    });
  });

  it("REQ-PLA-003: crm_worker no tiene CREATE ni TEMPORARY en la base ni CREATE en public", async () => {
    const [privilegios] = await consultar(
      `select has_database_privilege('crm_worker', $1, 'CREATE') as crear_esquema,
              has_database_privilege('crm_worker', $1, 'TEMPORARY') as temporales,
              has_database_privilege('crm_worker', $1, 'CONNECT') as conectarse`,
      [base.nombre],
    );
    expect(privilegios).toEqual({ crear_esquema: false, temporales: false, conectarse: true });
    await conectadoCon(base.urlWorker, async (c) => {
      expect((await c.query("select has_schema_privilege('public', 'CREATE') as crear")).rows[0]).toEqual({
        crear: false,
      });
      await expect(c.query("create schema intruso")).rejects.toMatchObject({ code: "42501" });
      await expect(c.query("create temporary table intrusa (id int)")).rejects.toMatchObject({ code: "42501" });
      await expect(c.query("create table public.intrusa (id int)")).rejects.toMatchObject({ code: "42501" });
    });
  });

  it("REQ-PLA-003: el worker se asegura una sola vez aunque varios procesos lo pidan a la vez", async () => {
    const roles = rolesPropiosConWorker();
    try {
      await Promise.all(Array.from({ length: 6 }, () => asegurarRolesDePrueba(urlBase, roles)));
      expect(await membresiasDe(roles.worker as string)).toEqual([
        { rol: roles.app, inherit: true, set: false, admin: false },
      ]);
      await asegurarRolesDePrueba(urlBase, roles);
      expect(await membresiasDe(roles.worker as string)).toHaveLength(1);
    } finally {
      await borrarRoles(roles);
    }
  });

  it("REQ-PLA-003: un worker que ya existía con otros atributos, otra contraseña o la membresía con SET queda como lo pide el ADR 0018", async () => {
    const roles = rolesPropiosConWorker();
    const worker = roles.worker as string;
    try {
      await consultar(`create role "${roles.app}" login`);
      await consultar(`create role "${worker}" login createdb noinherit password 'otra_clave'`);
      await consultar(`grant "${roles.app}" to "${worker}" with inherit false, set true, admin true`);

      await asegurarRolesDePrueba(urlBase, roles);

      const [atributos] = await consultar(
        "select rolcanlogin, rolcreatedb, rolinherit from pg_roles where rolname = $1",
        [worker],
      );
      expect(atributos).toEqual({ rolcanlogin: true, rolcreatedb: false, rolinherit: true });
      expect(await membresiasDe(worker)).toEqual([{ rol: roles.app, inherit: true, set: false, admin: false }]);
      const url = new URL(urlBase);
      url.username = worker;
      url.password = clavesDePrueba().worker;
      await conectadoCon(url.toString(), async () => undefined);
    } finally {
      await borrarRoles(roles);
    }
  });

  it("REQ-PLA-003: se niega a seguir si el worker es miembro de otro rol además de crm_app", async () => {
    const roles = rolesPropiosConWorker();
    try {
      await asegurarRolesDePrueba(urlBase, roles);
      await consultar(`grant "${roles.migrador}" to "${roles.worker}"`);

      await expect(asegurarRolesDePrueba(urlBase, roles)).rejects.toThrow(/ADR 0018/);
    } finally {
      await borrarRoles(roles);
    }
  });
});
