// Rol de solo lectura crm_exportacion (T1-124, ADR 0015 opción A; técnico 9.2.6: al final de la concesión se
// entregan datos, configuraciones y bases). Lee todas las tablas de la aplicación, incluida la auditoría, y no
// escribe nada; crm_app no cambia (ADR 0011).
import { randomBytes } from "node:crypto";
import { mkdir, mkdtemp, readFile, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  ARCHIVO_DE_MANIFIESTO,
  condicionDeAlcance,
  ErrorDeExportacion,
  exportarEsquema,
  exportarEsquemaCompleto,
  type Manifiesto,
  SIN_RESTRICCION,
} from "./exportacion.ts";
import {
  AVISO_DE_MIGRACIONES_APLICADAS,
  otorgarLecturaDeExportacion,
  ROL_DE_EXPORTACION,
} from "./lecturaDeExportacion.ts";
import { ErrorDeMigracion, type FuenteDeMigraciones, migrar } from "./migrador.ts";
import { descubrirFuentes } from "./monorepo.ts";
import { crearDb } from "./pool.ts";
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

// T1-152: una tabla (o un esquema) de un dueño que crm_migrador no puede asumir no hace fallar `migrar`, que ya aplicó
// las migraciones: se saltea con aviso, y la exportación completa la lista en el manifiesto en lugar de fallar.
describe("dueños que el migrador no puede asumir", () => {
  // Un rol propio de este archivo: los roles son del servidor y los archivos de test corren en paralelo.
  const ajeno = `crm_ajeno_${randomBytes(4).toString("hex")}`;
  let fuentes: FuenteDeMigraciones[];
  let carpetaAjena: string;

  async function comoAdministradorDelServidor(sentencia: string) {
    const cliente = new pg.Client({ connectionString: process.env.DATABASE_URL });
    await cliente.connect();
    try {
      await cliente.query(sentencia);
    } finally {
      await cliente.end();
    }
  }

  /** Migra como crm_migrador con `migrar` directo y junta los avisos. */
  async function migrarComoMigrador(url = base.urlMigrador) {
    const avisos: string[] = [];
    const pool = new pg.Pool({ connectionString: url, max: 1 });
    try {
      const aplicadas = await migrar(pool, fuentes, { avisar: (aviso) => avisos.push(aviso) });
      return { aplicadas, avisos };
    } finally {
      await pool.end();
    }
  }

  /** `otorgarLecturaDeExportacion` con el cliente del migrador, juntando los avisos. */
  async function otorgarComoMigrador(esquemas: string[]) {
    const avisos: string[] = [];
    const pool = new pg.Pool({ connectionString: base.urlMigrador, max: 1 });
    try {
      const cliente = await pool.connect();
      try {
        const salteado = await otorgarLecturaDeExportacion(cliente, esquemas, ROL_DE_EXPORTACION, (aviso) =>
          avisos.push(aviso),
        );
        return { salteado, avisos };
      } finally {
        cliente.release();
      }
    } finally {
      await pool.end();
    }
  }

  async function crearEsquemaAjeno() {
    await base.pool.query(`
      create schema if not exists ajeno_exp authorization ${ajeno};
      create table if not exists ajeno_exp.cosas (id int);
      alter table ajeno_exp.cosas owner to ${ajeno};`);
  }

  beforeAll(async () => {
    await comoAdministradorDelServidor(`create role ${ajeno} nologin`);
    carpetaAjena = path.join(carpeta, "ajena");
    await mkdir(carpetaAjena);
    await writeFile(
      path.join(carpetaAjena, "0001-propia.sql"),
      "create table propia (id int primary key); insert into propia values (1);",
    );
    fuentes = [{ esquema: "ajena_exp", carpeta: carpetaAjena }];
    await base.migrar(fuentes);
    // Una tabla que no es de la aplicación (p. ej. de una herramienta externa), de un rol del que crm_migrador no es
    // miembro: la crea el administrador y el migrador no la puede asumir con SET.
    await base.pool.query(`
      create table ajena_exp.ajena (id int primary key);
      insert into ajena_exp.ajena values (9);
      alter table ajena_exp.ajena owner to ${ajeno};`);
  }, 60_000);

  afterAll(async () => {
    // El rol es del servidor: se borra lo que tiene en esta base y después el rol.
    await base?.pool.query(`drop owned by ${ajeno} cascade`);
    await comoAdministradorDelServidor(`drop role if exists ${ajeno}`);
  });

  it("REQ-PLA-011: migrar saltea con un aviso la tabla de un dueño que no puede asumir, otorga las demás y termina bien", async () => {
    const { avisos } = await migrarComoMigrador();

    expect(avisos).toHaveLength(1);
    expect(avisos[0]).toContain("ajena_exp.ajena");
    expect(avisos[0]).toContain(ajeno);
    expect(avisos[0]).toContain(`${ROL_DE_EXPORTACION} no la podrá leer`);
    expect(await privilegios(["ajena_exp.ajena", "ajena_exp.propia"])).toEqual([
      { tabla: "ajena_exp.ajena", leer: false, insertar: false, actualizar: false, borrar: false },
      { tabla: "ajena_exp.propia", leer: true, insertar: false, actualizar: false, borrar: false },
    ]);
    // No cambió el dueño de nada ni el migrador ganó una membresía.
    const { rows } = await base.pool.query(
      `select pg_get_userbyid(relowner) as dueno, pg_has_role('crm_migrador', $1, 'MEMBER') as miembro
         from pg_class where oid = 'ajena_exp.ajena'::regclass`,
      [ajeno],
    );
    expect(rows[0]).toEqual({ dueno: ajeno, miembro: false });
  });

  it("REQ-PLA-011: el aviso dice que las migraciones quedaron aplicadas y que solo falló el otorgamiento de lectura para la exportación", async () => {
    const { avisos } = await migrarComoMigrador();
    expect(avisos[0]).toContain(AVISO_DE_MIGRACIONES_APLICADAS);
    expect(AVISO_DE_MIGRACIONES_APLICADAS).toMatch(/las migraciones quedaron aplicadas/);
    expect(AVISO_DE_MIGRACIONES_APLICADAS).toMatch(/solo .*otorgamiento de lectura para la exportación/);
  });

  it("REQ-PLA-011: otorgarLecturaDeExportacion devuelve lo salteado y dos corridas seguidas dan lo mismo", async () => {
    const primera = await otorgarComoMigrador(["ajena_exp"]);
    const segunda = await otorgarComoMigrador(["ajena_exp"]);
    expect(primera.salteado).toEqual([{ esquema: "ajena_exp", tabla: "ajena", dueno: ajeno }]);
    expect(segunda).toEqual(primera);

    const dos = [await migrarComoMigrador(), await migrarComoMigrador()];
    expect(dos[1]).toEqual(dos[0]);
    expect((await privilegios(["ajena_exp.ajena", "ajena_exp.propia"])).map((f) => f.leer)).toEqual([false, true]);
  });

  it("REQ-PLA-011: un esquema de un dueño que no puede asumir se saltea con su aviso y el resto se otorga igual", async () => {
    await crearEsquemaAjeno();
    const { salteado, avisos } = await otorgarComoMigrador(["ajeno_exp", "ajena_exp"]);
    expect(salteado).toEqual([
      { esquema: "ajena_exp", tabla: "ajena", dueno: ajeno },
      { esquema: "ajeno_exp", tabla: null, dueno: ajeno },
      { esquema: "ajeno_exp", tabla: "cosas", dueno: ajeno },
    ]);
    expect(avisos).toHaveLength(3);
    expect(avisos.find((a) => a.includes("esquema ajeno_exp"))).toContain(AVISO_DE_MIGRACIONES_APLICADAS);
    expect((await privilegios(["ajena_exp.propia"]))[0]?.leer).toBe(true);
  });

  it("REQ-PLA-011: si el otorgamiento falla por la base, el error de migrar dice que las migraciones quedaron aplicadas", async () => {
    await writeFile(path.join(carpetaAjena, "0002-otra.sql"), "create table otra (id int primary key);");
    // Otra transacción retiene la fila de ajena_exp.propia en pg_class: el GRANT espera y vence el lock_timeout.
    const bloqueo = await base.pool.connect();
    try {
      await bloqueo.query("begin");
      await bloqueo.query("select 1 from pg_class where oid = 'ajena_exp.propia'::regclass for update");
      const url = new URL(base.urlMigrador);
      url.searchParams.set("options", "-c lock_timeout=300");
      const intento = migrarComoMigrador(url.toString());
      await expect(intento).rejects.toBeInstanceOf(ErrorDeMigracion);
      await expect(intento).rejects.toThrow(AVISO_DE_MIGRACIONES_APLICADAS);
    } finally {
      await bloqueo.query("rollback");
      bloqueo.release();
    }
    const { rows } = await base.pool.query<{ nombre: string }>(
      "select nombre from plataforma.migraciones where esquema = 'ajena_exp' order by nombre",
    );
    expect(rows.map((f) => f.nombre)).toEqual(["0001-propia.sql", "0002-otra.sql"]);
    // La próxima corrida no tiene nada que aplicar y otorga lo que faltó.
    const { aplicadas } = await migrarComoMigrador();
    expect(aplicadas).toEqual([]);
    expect((await privilegios(["ajena_exp.otra"]))[0]?.leer).toBe(true);
  });

  it("REQ-PLA-011: exportarEsquemaCompleto como crm_exportacion no exporta la tabla que no puede leer y la lista en excluidos.tablasSinPermiso con su dueño", async () => {
    await migrarComoMigrador();
    const destino = path.join(carpeta, "export-ajena");
    const manifiesto = await exportarEsquemaCompleto(crearDb(exportacion), {
      esquema: "ajena_exp",
      destino,
      formato: "json",
    });

    expect(manifiesto.tablas.map((t) => t.tabla)).not.toContain("ajena");
    expect(manifiesto.tablas.find((t) => t.tabla === "propia")?.filas).toBe(1);
    expect(manifiesto.excluidos.tablasSinPermiso).toEqual([{ tabla: "ajena", dueno: ajeno }]);
    await expect(readFile(path.join(destino, "ajena.json"))).rejects.toThrow();
    const escrito = JSON.parse(await readFile(path.join(destino, ARCHIVO_DE_MANIFIESTO), "utf8")) as Manifiesto;
    expect(escrito.excluidos.tablasSinPermiso).toEqual([{ tabla: "ajena", dueno: ajeno }]);
  });

  it("REQ-PLA-011: exportarEsquemaCompleto sin USAGE en el esquema lista todas sus tablas en tablasSinPermiso y no falla", async () => {
    await crearEsquemaAjeno();
    const manifiesto = await exportarEsquemaCompleto(crearDb(exportacion), {
      esquema: "ajeno_exp",
      destino: path.join(carpeta, "export-ajeno"),
    });
    expect(manifiesto.tablas).toEqual([]);
    expect(manifiesto.excluidos.tablasSinPermiso).toEqual([{ tabla: "cosas", dueno: ajeno }]);
  });

  it("REQ-PLA-011: sin tablas que no pueda leer, excluidos.tablasSinPermiso está presente y vacía", async () => {
    const destino = path.join(carpeta, "export-auditoria");
    const manifiesto = await exportarEsquemaCompleto(crearDb(exportacion), { esquema: "auditoria", destino });
    expect(manifiesto.tablas.map((t) => t.tabla)).toEqual(expect.arrayContaining(["cabeza", "registro"]));
    expect(manifiesto.excluidos.tablasSinPermiso).toEqual([]);
    const escrito = JSON.parse(await readFile(path.join(destino, ARCHIVO_DE_MANIFIESTO), "utf8")) as Manifiesto;
    expect(escrito.excluidos).toHaveProperty("tablasSinPermiso", []);
  });

  // T1-183 y T1-201: el nombre se controla en lo que se va a escribir. Una tabla ajena e ilegible con un nombre que no
  // es un identificador simple (p. ej. de una herramienta externa) se saltea como las otras sin permiso (técnico
  // 9.2.6: la entrega lista lo que no se exportó) en lugar de hacer fallar la exportación completa.
  it("REQ-PLA-011: exportarEsquemaCompleto saltea una tabla ilegible con nombre no exportable y la lista en tablasSinPermiso", async () => {
    const carpetaRara = path.join(carpeta, "rara");
    await mkdir(carpetaRara);
    await writeFile(
      path.join(carpetaRara, "0001-propia.sql"),
      "create table propia (id int primary key); insert into propia values (1);",
    );
    await base.migrar([{ esquema: "raro_exp", carpeta: carpetaRara }]);
    await base.pool.query(`
      create table raro_exp."Tabla Rara" (id int primary key);
      alter table raro_exp."Tabla Rara" owner to ${ajeno};`);

    const destino = path.join(carpeta, "export-rara");
    const manifiesto = await exportarEsquemaCompleto(crearDb(exportacion), { esquema: "raro_exp", destino });

    expect(manifiesto.tablas.map((t) => t.tabla)).toEqual(["propia"]);
    expect(manifiesto.excluidos.tablasSinPermiso).toEqual([{ tabla: "Tabla Rara", dueno: ajeno }]);
    const escrito = JSON.parse(await readFile(path.join(destino, ARCHIVO_DE_MANIFIESTO), "utf8")) as Manifiesto;
    expect(escrito.excluidos.tablasSinPermiso).toEqual([{ tabla: "Tabla Rara", dueno: ajeno }]);
  });

  it("REQ-PLA-011: una tabla legible con nombre no exportable sigue haciendo fallar la exportación completa", async () => {
    await base.pool.query(`
      create schema raro_legible_exp;
      create table raro_legible_exp.propia (id int primary key);
      create table raro_legible_exp."Legible Rara" (id int primary key);
      grant usage on schema raro_legible_exp to ${ROL_DE_EXPORTACION};
      grant select on all tables in schema raro_legible_exp to ${ROL_DE_EXPORTACION};`);

    const destino = path.join(carpeta, "export-legible-rara");
    await expect(
      exportarEsquemaCompleto(crearDb(exportacion), { esquema: "raro_legible_exp", destino }),
    ).rejects.toThrow('La tabla "raro_legible_exp.Legible Rara" no tiene un nombre exportable');
    await expect(readFile(path.join(destino, ARCHIVO_DE_MANIFIESTO))).rejects.toThrow();
  });

  // T1-201: con filtros, una tabla ilegible entra en lo que se exporta; si su nombre no es exportable, la exportación
  // abría `path.join(destino, archivo)` para escribir (lo truncaba) y al fallar la lectura lo borraba, fuera de destino.
  it("REQ-PLA-011: exportarEsquema con un filtro para una tabla ilegible con nombre no exportable da ErrorDeExportacion y no toca el archivo fuera de destino", async () => {
    await base.pool.query(`
      create schema fuera_exp;
      create table fuera_exp.propia (id int primary key);
      create table fuera_exp."../fuera" (id int primary key);
      alter table fuera_exp."../fuera" owner to ${ajeno};
      grant usage on schema fuera_exp to ${ROL_DE_EXPORTACION};
      grant select on fuera_exp.propia to ${ROL_DE_EXPORTACION};`);
    const raizDeLaPrueba = path.join(carpeta, "export-fuera");
    const destino = path.join(raizDeLaPrueba, "destino");
    const fuera = path.join(raizDeLaPrueba, "fuera.csv");
    await mkdir(raizDeLaPrueba);
    await writeFile(fuera, "contenido que no se toca\n");
    const todo = condicionDeAlcance(
      { empresas: SIN_RESTRICCION, lineas: SIN_RESTRICCION, ramales: SIN_RESTRICCION },
      {},
    );

    const intento = exportarEsquema(crearDb(exportacion), {
      esquema: "fuera_exp",
      destino,
      filtros: { "../fuera": { condicion: todo }, propia: { condicion: todo } },
    });

    await expect(intento).rejects.toBeInstanceOf(ErrorDeExportacion);
    await expect(intento).rejects.toThrow('La tabla "fuera_exp.../fuera" no tiene un nombre exportable');
    expect(await readFile(fuera, "utf8")).toBe("contenido que no se toca\n");
    // Ni siquiera se crea la carpeta destino: el nombre se controla antes de escribir nada.
    await expect(stat(destino)).rejects.toThrow();
  });
});
