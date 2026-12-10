// Roles de base del ADR 0011 en el servidor de pruebas. Es la ÚNICA fuente de código que crea roles: las migraciones
// los suponen y en desarrollo, CI y producción los provee quien administra la base (infra/, archivo de control).
// Se exporta solo por `@crm/db/pruebas`.
//
// - crm_migrador: LOGIN, dueño de los esquemas; corre las migraciones y es miembro de crm_auditoria.
// - crm_app: LOGIN, la aplicación; sin DDL ni membresías, solo el DML que cada migración le otorga.
// - crm_auditoria: NOLOGIN, dueño de las tablas y funciones de la auditoría (T0-42).
// - crm_exportacion: LOGIN, solo lectura de todos los esquemas para la entrega final (ADR 0015, T1-124); sin
//   membresías. Los SELECT se los da el migrador (lecturaDeExportacion.ts).
// - crm_worker: LOGIN, el worker (ADR 0018, opción B; T1-250); miembro solo de crm_app con `inherit true, set false`:
//   hereda el DML que cada migración da a crm_app sin poder asumirlo, y sin DDL. Los grants del despachador y de
//   pg-boss se los da plataforma/eventos (T1-248).
//
// Los roles son de todo el servidor y varios agentes corren tests a la vez contra el mismo PostgreSQL, cada uno en
// su base: los locks consultivos (por base) no los coordinan. Por eso cada paso mira antes de actuar y tolera que
// otro proceso le gane (rol o membresía duplicados, «tuple concurrently updated»), como la plantilla de T0-16.
import pg from "pg";

/** `exportacion` y `worker` son opcionales: un juego de roles propio de un test puede no tenerlos. */
export type RolesDeBase = { app: string; migrador: string; auditoria: string; exportacion?: string; worker?: string };

export const ROLES: Required<RolesDeBase> = {
  app: "crm_app",
  migrador: "crm_migrador",
  auditoria: "crm_auditoria",
  exportacion: "crm_exportacion",
  worker: "crm_worker",
};

export type ClavesDePrueba = { app: string; migrador: string; exportacion: string; worker: string };

/**
 * Contraseñas de prueba de los roles con LOGIN (solo desarrollo y CI, nunca las de un despliegue): `CRM_CLAVE_APP`,
 * `CRM_CLAVE_MIGRADOR`, `CRM_CLAVE_EXPORTACION` y `CRM_CLAVE_WORKER`.
 */
export function clavesDePrueba(entorno: Record<string, string | undefined> = process.env): ClavesDePrueba {
  return {
    app: entorno.CRM_CLAVE_APP || "crm_app",
    migrador: entorno.CRM_CLAVE_MIGRADOR || "crm_migrador",
    exportacion: entorno.CRM_CLAVE_EXPORTACION || "crm_exportacion",
    worker: entorno.CRM_CLAVE_WORKER || "crm_worker",
  };
}

/** Sin superusuario, sin crear bases ni roles, sin replicación ni saltear RLS. */
const ATRIBUTOS = "nosuperuser nocreatedb nocreaterole noreplication nobypassrls inherit";
/** Otro proceso creó el rol o la membresía primero: 42710, o 23505 si los dos insert corrieron a la vez. */
const YA_HECHO = ["42710", "23505"];
/** «tuple concurrently updated»: dos ALTER ROLE a la vez sobre el mismo rol. */
const CONCURRENTE = "XX000";
/** Contraseña incorrecta al probar el LOGIN. */
const CLAVE_INVALIDA = "28P01";
const INTENTOS = 6;

function codigo(error: unknown) {
  return (error as { code?: string } | null)?.code;
}

function exigirIdentificador(nombre: string) {
  if (!/^[a-z_][a-z0-9_]{0,62}$/.test(nombre)) throw new Error(`Nombre de rol inválido: ${nombre}`);
}

/** Corre `trabajo` tolerando que otro proceso haya hecho lo mismo primero, y reintenta ante una actualización concurrente. */
async function sinCarreras(trabajo: () => Promise<unknown>) {
  for (let intento = 1; ; intento++) {
    try {
      await trabajo();
      return;
    } catch (error) {
      if (YA_HECHO.includes(codigo(error) ?? "")) return;
      if (codigo(error) !== CONCURRENTE || intento >= INTENTOS) throw error;
      await new Promise((listo) => setTimeout(listo, 50 * intento));
    }
  }
}

/** Cadena de conexión a `base` como `rol` con `clave`, en el mismo servidor que `urlBase`. */
export function urlComo(urlBase: string, rol: string, clave: string, base?: string): string {
  const url = new URL(urlBase);
  url.username = rol;
  url.password = clave;
  if (base) url.pathname = `/${base}`;
  return url.toString();
}

async function entraCon(url: string) {
  const cliente = new pg.Client({ connectionString: url });
  const entra = await cliente.connect().then(
    () => true,
    (error: unknown) => {
      if (codigo(error) === CLAVE_INVALIDA) return false;
      throw error;
    },
  );
  if (entra) await cliente.end();
  return entra;
}

async function asegurarRol(admin: pg.Client, urlBase: string, rol: string, clave?: string) {
  const login = clave ? "login" : "nologin";
  const atributos = async () =>
    (
      await admin.query(
        `select rolcanlogin = $2 and not (rolsuper or rolcreatedb or rolcreaterole or rolreplication or rolbypassrls)
                and rolinherit as en_regla
           from pg_roles where rolname = $1`,
        [rol, Boolean(clave)],
      )
    ).rows[0] as { en_regla: boolean } | undefined;

  let estado = await atributos();
  if (!estado) {
    const conClave = clave ? ` password ${admin.escapeLiteral(clave)}` : "";
    await sinCarreras(() => admin.query(`create role "${rol}" ${login} ${ATRIBUTOS}${conClave}`));
    estado = await atributos();
  }
  if (!estado?.en_regla) await sinCarreras(() => admin.query(`alter role "${rol}" ${login} ${ATRIBUTOS}`));
  // Un rol que ya existía puede tener otra contraseña (creado a mano o con otra CRM_CLAVE_*): se alinea solo si no entra.
  if (clave && !(await entraCon(urlComo(urlBase, rol, clave)))) {
    await sinCarreras(() => admin.query(`alter role "${rol}" password ${admin.escapeLiteral(clave)}`));
  }
}

/**
 * Asegura en el servidor de `urlBase` los tres roles del ADR 0011, con la membresía de crm_migrador en
 * crm_auditoria, y crm_exportacion (ADR 0015) y crm_worker (ADR 0018) si `roles` los trae. Se conecta con el rol
 * administrador de `urlBase`, que necesita `CREATEROLE`. Falla si crm_app o crm_exportacion son miembros de algún rol
 * (no heredan privilegios) o si crm_worker es miembro de otro rol que crm_app.
 */
export async function asegurarRolesDePrueba(
  urlBase: string,
  roles: RolesDeBase = ROLES,
  claves: ClavesDePrueba = clavesDePrueba(),
): Promise<void> {
  for (const rol of Object.values(roles)) if (rol !== undefined) exigirIdentificador(rol);
  const admin = new pg.Client({ connectionString: urlBase });
  await admin.connect();
  try {
    await asegurarRol(admin, urlBase, roles.auditoria);
    await asegurarRol(admin, urlBase, roles.app, claves.app);
    await asegurarRol(admin, urlBase, roles.migrador, claves.migrador);
    if (roles.exportacion) await asegurarRol(admin, urlBase, roles.exportacion, claves.exportacion);
    if (roles.worker) await asegurarRol(admin, urlBase, roles.worker, claves.worker);

    const membresias = async (miembro: string) =>
      (
        await admin.query<{ rol: string }>(
          `select r.rolname as rol from pg_auth_members m
             join pg_roles r on r.oid = m.roleid join pg_roles s on s.oid = m.member
            where s.rolname = $1`,
          [miembro],
        )
      ).rows.map((f) => f.rol);
    if (!(await membresias(roles.migrador)).includes(roles.auditoria)) {
      await sinCarreras(() =>
        admin.query(`grant "${roles.auditoria}" to "${roles.migrador}" with inherit true, set true`),
      );
    }
    const deLaApp = await membresias(roles.app);
    if (deLaApp.length) {
      throw new Error(`${roles.app} es miembro de ${deLaApp.join(", ")}: la aplicación no hereda roles (ADR 0011)`);
    }
    const deLaExportacion = roles.exportacion ? await membresias(roles.exportacion) : [];
    if (deLaExportacion.length) {
      throw new Error(
        `${roles.exportacion} es miembro de ${deLaExportacion.join(", ")}: la exportación no hereda roles (ADR 0015)`,
      );
    }
    if (roles.worker) await asegurarMembresiaDelWorker(admin, roles.worker, roles.app);
  } finally {
    await admin.end();
  }
}

/**
 * ADR 0018: crm_worker es miembro de crm_app con `inherit true, set false` y sin `admin`, y de ningún otro rol. Si la
 * membresía falta la crea; si existe con otras opciones, la alinea (un GRANT sobre una membresía existente cambia sus
 * opciones; PostgreSQL 16 o más).
 */
async function asegurarMembresiaDelWorker(admin: pg.Client, worker: string, app: string) {
  const membresias = async () =>
    (
      await admin.query<{ rol: string; en_regla: boolean }>(
        `select r.rolname as rol, m.inherit_option and not m.set_option and not m.admin_option as en_regla
           from pg_auth_members m join pg_roles r on r.oid = m.roleid join pg_roles s on s.oid = m.member
          where s.rolname = $1`,
        [worker],
      )
    ).rows;
  const antes = await membresias();
  const otras = antes.filter((m) => m.rol !== app).map((m) => m.rol);
  if (otras.length) {
    throw new Error(`${worker} es miembro de ${otras.join(", ")}: el worker solo hereda de ${app} (ADR 0018)`);
  }
  const conApp = antes.filter((m) => m.rol === app);
  if (conApp.length && conApp.every((m) => m.en_regla)) return;
  await sinCarreras(() => admin.query(`grant "${app}" to "${worker}" with inherit true, set false, admin false`));
  // Una membresía otorgada por otro rol (otro grantor) no la cambia este GRANT: se avisa en lugar de seguir.
  const despues = (await membresias()).filter((m) => m.rol === app);
  if (!despues.length || !despues.every((m) => m.en_regla)) {
    throw new Error(`${worker} no quedó miembro de ${app} con inherit true, set false y sin admin (ADR 0018)`);
  }
}

/**
 * Permisos de una base recién creada: PUBLIC pierde TEMPORARY (una tabla temporal es DDL); crm_app solo se conecta,
 * sin CREATE ni TEMPORARY; crm_migrador se conecta y crea esquemas; crm_auditoria puede ser dueño de un esquema
 * (ALTER SCHEMA … OWNER lo exige); crm_exportacion y crm_worker (ADR 0018), si están, solo se conectan. CONNECT queda también en PUBLIC, como en cualquier base nueva: los tests que
 * crean un rol propio (auditoria.test.ts) se siguen conectando; en producción, infra puede quitarlo.
 */
export function sqlDePermisosDeBase(base: string, roles: RolesDeBase = ROLES): string {
  for (const nombre of [base, ...Object.values(roles)]) if (nombre !== undefined) exigirIdentificador(nombre);
  const soloConectan = [roles.exportacion, roles.worker]
    .filter((rol) => rol !== undefined)
    .map((rol) => `\n    grant connect on database "${base}" to "${rol}";`)
    .join("");
  return `
    revoke temporary on database "${base}" from public;
    grant connect on database "${base}" to "${roles.app}";
    grant connect, create on database "${base}" to "${roles.migrador}";
    grant create on database "${base}" to "${roles.auditoria}";${soloConectan}`;
}
