// La base solo se admite con su marca `entorno=pruebas`, que se crea únicamente si ningún módulo tiene datos (T1-375).
// Contra PostgreSQL real (ADR 0006), con las credenciales separadas del ADR 0011.
import path from "node:path";
import { descubrirFuentes, migracionesPendientes, migrarMonorepo } from "@crm/db";
import { type BaseDePrueba, crearBaseDePrueba, ROLES } from "@crm/db/pruebas";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { admitirBase } from "./base.ts";
import { type Desvio, levantarDesvio } from "./desvio.test-utils.ts";
import { NegativaDeCarga } from "./entorno.ts";

const RAIZ = path.resolve(import.meta.dirname, "../../..");
const PEDIDO = { semilla: "crm", referencia: new Date("2026-12-22T15:00:00Z") };
type Pedido = { semilla: string; referencia?: Date };

let base: BaseDePrueba;
beforeEach(async () => {
  base = await crearBaseDePrueba();
});
afterEach(() => base?.cerrar());

const urls = () => ({ urlApp: base.urlApp, urlMigracion: base.urlMigrador });
const admitir = (pedido: Pedido = PEDIDO, cambios: Partial<ReturnType<typeof urls>> = {}, preparar = async () => {}) =>
  admitirBase({ ...urls(), ...cambios }, pedido, preparar);

/** Todos los esquemas y las relaciones de la base, con la cantidad de filas de cada tabla propia. */
async function foto(pool = base.pool) {
  const { rows } = await pool.query<{ objeto: string; filas: string | null }>(
    `select n.nspname || coalesce('.' || c.relname, '') as objeto,
            case when c.relkind in ('r', 'p') then
              (xpath('/row/n/text()', query_to_xml(format('select count(*) as n from %I.%I', n.nspname, c.relname),
                                                   false, true, '')))[1]::text end as filas
       from pg_namespace n left join pg_class c on c.relnamespace = n.oid
      where n.nspname !~ '^pg_' and n.nspname <> 'information_schema'
      order by 1`,
  );
  return rows;
}

/** Falla si la admite; comprueba que no escribió nada, ni preparó el almacén. Devuelve los motivos. */
async function negativa(pedido?: Pedido, cambios?: Partial<ReturnType<typeof urls>>) {
  const antes = await foto();
  let preparado = false;
  const error = await admitir(pedido, cambios, async () => {
    preparado = true;
  }).then(
    async (admitida) => {
      await admitida.soltar();
      return null;
    },
    (e: unknown) => e,
  );
  expect(error).toBeInstanceOf(NegativaDeCarga);
  expect(await foto()).toEqual(antes);
  expect(preparado).toBe(false);
  return (error as NegativaDeCarga).motivos.join("\n");
}

describe("admisión de la base", () => {
  it("marca una base sin migrar como entorno=pruebas, y la vuelve a admitir con la referencia de la primera carga", async () => {
    const primera = await admitir();
    expect(primera.referencia).toEqual(PEDIDO.referencia);
    await primera.soltar();
    const { rows } = await base.pool.query("select entorno, semilla from datos_de_prueba.marca");
    expect(rows).toEqual([{ entorno: "pruebas", semilla: "crm" }]);

    // Migrada y con datos: la marca alcanza, y sin referencia se usa la guardada.
    await base.migrar(RAIZ);
    await base.pool.query("insert into red.lineas (codigo, nombre) values ('belgrano', 'Belgrano')");
    const segunda = await admitir({ semilla: "crm" });
    expect(segunda.referencia).toEqual(PEDIDO.referencia);
    await segunda.soltar();
  });

  it("se niega con una base migrada y vacía, y dice cómo crear una nueva", async () => {
    await base.migrar(RAIZ);
    const motivos = await negativa();
    expect(motivos).toContain("el esquema ambiente");
    expect(motivos).toContain("create database");
    expect(motivos).toContain("create extension postgis");
    expect(motivos).toContain("README");
  });

  it("se niega con los maestros cargados y sin sucesos, como arranca producción", async () => {
    await base.migrar(RAIZ);
    await base.pool.query("insert into red.lineas (codigo, nombre) values ('belgrano', 'Belgrano')");
    expect(await negativa()).toContain("el esquema ambiente");
  });

  it("se niega con una base migrada a medias que no tiene la marca", async () => {
    await base.migrar([{ esquema: "auditoria", carpeta: path.join(RAIZ, "plataforma/auditoria/db/migraciones") }]);
    expect(await negativa()).toContain("el esquema auditoria");
  });

  it.each([
    ["un esquema ajeno vacío", "create schema ajeno", "el esquema ajeno"],
    ["el esquema de la marca, sin la marca", "create schema datos_de_prueba", "el esquema datos_de_prueba"],
    // Del administrador: el migrador ni siquiera la puede leer.
    ["una tabla ajena vacía", "create table public.nueva (id int)", "public.nueva"],
    ["una tabla ajena con filas", "create table public.nueva as select 1 as id", "public.nueva"],
    ["una tabla particionada", "create table public.nueva (id int) partition by list (id)", "public.nueva"],
    ["una vista", "create view public.nueva as select 1 as id", "public.nueva"],
    ["una vista materializada", "create materialized view public.nueva as select 1 as id", "public.nueva"],
    ["una secuencia", "create sequence public.nueva", "public.nueva"],
    ["una extensión que no es PostGIS", "create extension btree_gist", "la extensión btree_gist"],
  ])("se niega con %s", async (_caso, sentencia, objeto) => {
    await base.pool.query(sentencia);
    expect(await negativa()).toContain(objeto);
  });

  it("con la marca, completa una migración que quedó a medias", async () => {
    await (await admitir()).soltar();
    await base.migrar([{ esquema: "auditoria", carpeta: path.join(RAIZ, "plataforma/auditoria/db/migraciones") }]);
    expect(await migracionesPendientes(base.pool, RAIZ)).not.toEqual([]);
    const admitida = await admitir();
    await migrarMonorepo(admitida.pool, RAIZ);
    await admitida.soltar();
    expect(await migracionesPendientes(base.pool, RAIZ)).toEqual([]);
  });

  it("si el almacén falla no deja la marca: la repetición sin fecha usa la suya, no la de la que falló", async () => {
    const antes = await foto();
    const caido = async () => {
      throw new Error("almacén caído");
    };
    await expect(admitir(PEDIDO, {}, caido)).rejects.toThrow("almacén caído");
    expect(await foto()).toEqual(antes);
    const inicio = Date.now();
    const repetida = await admitir({ semilla: "crm" });
    await repetida.soltar();
    expect(repetida.referencia.getTime()).toBeGreaterThan(inicio - 60_000);
  });

  it("se niega con la marca entorno=produccion, aunque no tenga datos", async () => {
    await (await admitir()).soltar();
    await base.pool.query("update datos_de_prueba.marca set entorno = 'produccion'");
    expect(await negativa()).toContain("entorno=produccion");
  });

  it("se niega con una marca que puso otro y no puede leer", async () => {
    await base.pool.query("create schema datos_de_prueba; create table datos_de_prueba.marca (entorno text)");
    expect(await negativa()).toContain("no puso esta carga");
  });

  it("se niega si alguna línea tiene un STC que no es el simulador, aunque tenga la marca", async () => {
    await (await admitir()).soltar();
    await base.migrar(RAIZ);
    const conectar = (linea: string, tipo: string, instrumento: string) =>
      base.pool.query(
        `insert into stc.sistemas_conectados (id, empresa_id, linea, tipo, nombre, instrumento_tipo,
           instrumento_referencia, instrumento_vigente_desde, instrumento_vence_el, rige_desde, conservar_hasta,
           registrado_por)
         values ('sco_' || gen_random_uuid(), 'concesionaria', $1, $2, 'x', ${instrumento}, '2026-01-01', '2087-01-01',
           'usuario:prueba')`,
        [linea, tipo],
      );
    await conectar("belgrano", "simulador", "null, null, null, null");
    await (await admitir()).soltar();
    await conectar("urquiza", "stc_bcyl", "'licencia', 'L-1', '2026-01-01', '2030-01-01'");
    expect(await negativa()).toContain("urquiza");
  });

  it("se niega con otra semilla u otra fecha de referencia que las de la carga anterior", async () => {
    await (await admitir()).soltar();
    expect(await negativa({ semilla: "otra" })).toContain("semilla");
    expect(await negativa({ semilla: "crm", referencia: new Date("2026-12-01T00:00:00Z") })).toContain("referencia");
  });

  it("se niega con una fecha de referencia a futuro: los módulos no aceptan sucesos que no pasaron", async () => {
    expect(await negativa({ semilla: "crm", referencia: new Date(Date.now() + 86_400_000) })).toContain("futuro");
  });

  it("se niega si la credencial de la aplicación está conectada a otra base, aunque las dos pasen lo demás", async () => {
    const otra = await crearBaseDePrueba();
    try {
      expect(await negativa(PEDIDO, { urlApp: otra.urlApp })).toContain("no llega a la misma base");
      // También con la marca puesta: se controla en cada carga.
      await (await admitir()).soltar();
      expect(await negativa(PEDIDO, { urlApp: otra.urlApp })).toContain("no llega a la misma base");
    } finally {
      await otra.cerrar();
    }
  });

  it("se niega si la credencial de la aplicación no entra como crm_app (ADR 0011)", async () => {
    expect(await negativa(PEDIDO, { urlApp: base.urlMigrador })).toContain("entró como crm_migrador");
    const admitida = await admitir();
    const { rows } = await admitida.poolApp.query("select current_user as rol");
    await admitida.soltar();
    expect(rows).toEqual([{ rol: "crm_app" }]);
  });

  it("dos cargas a la vez sobre la misma base no se mezclan: la segunda se niega", async () => {
    const primera = await admitir();
    expect(await negativa()).toContain("otra carga");
    await primera.soltar();
    await (await admitir()).soltar();
  });

  it("dice qué pasa si la credencial de migración no entra", async () => {
    const url = new URL(base.urlMigrador);
    url.password = "otra";
    await expect(admitir(PEDIDO, { urlMigracion: url.toString() })).rejects.toMatchObject({ code: "28P01" });
  });
});

/** Los permisos sobre la marca y su esquema que no son de su dueño, como están en el catálogo. */
async function permisosDeLaMarca() {
  const { rows } = await base.pool.query<{ permiso: string }>(
    `select o.objeto || ': ' || a.privilege_type || ' a ' || coalesce(r.rolname, 'public') ||
            case when a.is_grantable then ' con grant option' else '' end as permiso
       from (select 'esquema' as objeto, nspowner as dueno, nspacl as acl from pg_namespace
              where nspname = 'datos_de_prueba'
              union all
             select 'tabla', relowner, relacl from pg_class where oid = to_regclass('datos_de_prueba.marca')
              union all
             select 'columna ' || attname, 0, attacl from pg_attribute
              where attrelid = to_regclass('datos_de_prueba.marca')) o
      cross join aclexplode(o.acl) a
       left join pg_roles r on r.oid = a.grantee
      where a.grantee <> o.dueno
      order by 1`,
  );
  return rows.map((f) => f.permiso);
}

/** Como la dejaba la carga antes de T1-402. */
const quitarPermisos = () =>
  base.pool.query(
    `revoke all on table datos_de_prueba.marca from ${ROLES.app}; revoke all on schema datos_de_prueba from ${ROLES.app}`,
  );

const SOLO_LEER = ["esquema: USAGE a crm_app", "tabla: SELECT a crm_app"];

describe("permisos de crm_app sobre la marca (T1-402)", () => {
  it("al crearla, en la misma transacción, le da USAGE del esquema y SELECT de la tabla, y nada más", async () => {
    await (await admitir()).soltar();
    expect(await permisosDeLaMarca()).toEqual(SOLO_LEER);
    // Un GRANT reescribe la fila del catálogo: su xmin es la transacción que lo hizo, y la de la marca, la que la creó.
    const { rows } = await base.pool.query(
      `select (select xmin::text from pg_namespace where nspname = 'datos_de_prueba') = m.xmin::text as esquema,
              (select xmin::text from pg_class where oid = 'datos_de_prueba.marca'::regclass) = m.xmin::text as tabla
         from datos_de_prueba.marca m`,
    );
    expect(rows).toEqual([{ esquema: true, tabla: true }]);
  });

  it("crm_app la lee y no la puede escribir ni borrar", async () => {
    await (await admitir()).soltar();
    const { poolApp } = base;
    const leer = async () => (await poolApp.query("select entorno, semilla from datos_de_prueba.marca")).rows;
    expect(await leer()).toEqual([{ entorno: "pruebas", semilla: "crm" }]);
    for (const sentencia of [
      "update datos_de_prueba.marca set entorno = 'produccion'",
      "delete from datos_de_prueba.marca",
      "truncate datos_de_prueba.marca",
      "insert into datos_de_prueba.marca (unica, entorno, semilla, referencia) values (null, 'pruebas', 'x', now())",
      "alter table datos_de_prueba.marca add column otra int",
      "drop table datos_de_prueba.marca",
      "drop schema datos_de_prueba cascade",
      "create table datos_de_prueba.otra (id int)",
      "grant select on datos_de_prueba.marca to public",
    ]) {
      // Con SELECT y sin la opción de otorgar, PostgreSQL contesta el GRANT con un aviso y no otorga nada.
      if (sentencia.startsWith("grant")) await poolApp.query(sentencia);
      else await expect(poolApp.query(sentencia), sentencia).rejects.toMatchObject({ code: "42501" });
    }
    expect(await leer()).toEqual([{ entorno: "pruebas", semilla: "crm" }]);
    expect(await permisosDeLaMarca()).toEqual(SOLO_LEER);
  });

  it("una base cargada antes, sin el permiso, lo recibe al repetir la carga", async () => {
    await (await admitir()).soltar();
    await base.migrar(RAIZ);
    await quitarPermisos();
    await expect(base.poolApp.query("select from datos_de_prueba.marca")).rejects.toMatchObject({ code: "42501" });
    await (await admitir({ semilla: "crm" })).soltar();
    expect(await permisosDeLaMarca()).toEqual(SOLO_LEER);
    expect((await base.poolApp.query("select entorno from datos_de_prueba.marca")).rows).toEqual([
      { entorno: "pruebas" },
    ]);
  });

  it("si no la admite, o falla el almacén, no da el permiso", async () => {
    await (await admitir()).soltar();
    await quitarPermisos();
    await negativa({ semilla: "otra" });
    expect(await permisosDeLaMarca()).toEqual([]);
    const caido = async () => {
      throw new Error("almacén caído");
    };
    await expect(admitir(PEDIDO, {}, caido)).rejects.toThrow("almacén caído");
    expect(await permisosDeLaMarca()).toEqual([]);
    await base.pool.query("update datos_de_prueba.marca set entorno = 'produccion'");
    expect(await negativa()).toContain("entorno=produccion");
    expect(await permisosDeLaMarca()).toEqual([]);
  });

  it("con el permiso ya dado, la admisión decide igual: niega la de producción y admite la de pruebas que puso otro", async () => {
    // La del despliegue (apps/api/README.md): crm_app la lee, crm_migrador no.
    await base.pool.query(
      `create schema datos_de_prueba;
       create table datos_de_prueba.marca (entorno text, semilla text, referencia timestamptz);
       insert into datos_de_prueba.marca values ('produccion', 'crm', '${PEDIDO.referencia.toISOString()}');
       grant usage on schema datos_de_prueba to ${ROLES.app};
       grant select on datos_de_prueba.marca to ${ROLES.app}`,
    );
    expect(await negativa()).toContain("no puso esta carga");
    // Del administrador y legible para el migrador: se admitía antes, y no poder otorgar sobre ella no la rechaza.
    await quitarPermisos();
    await base.pool.query(
      `update datos_de_prueba.marca set entorno = 'pruebas';
       grant usage on schema datos_de_prueba to ${ROLES.migrador};
       grant select on datos_de_prueba.marca to ${ROLES.migrador}`,
    );
    await (await admitir()).soltar();
    expect(await permisosDeLaMarca()).toEqual(["esquema: USAGE a crm_migrador", "tabla: SELECT a crm_migrador"]);
    // Con permiso solo por columnas, PostgreSQL contesta el GRANT sobre la tabla con un error y no con un aviso.
    await base.pool.query(
      `revoke select on datos_de_prueba.marca from ${ROLES.migrador};
       grant select (entorno, semilla, referencia) on datos_de_prueba.marca to ${ROLES.migrador}`,
    );
    await (await admitir()).soltar();
  });

  it("si la marca es de otro dueño avisa quién tiene que dar el permiso, y deja de avisar cuando lo da", async () => {
    const avisos = async () => {
      const admitida = await admitir();
      await admitida.soltar();
      return admitida.avisos;
    };
    expect(await avisos()).toEqual([]);
    await quitarPermisos();
    const { rows } = await base.pool.query<{ dueno: string }>("select current_user::text as dueno");
    await base.pool.query(
      `alter schema datos_de_prueba owner to current_user;
       alter table datos_de_prueba.marca owner to current_user;
       grant usage on schema datos_de_prueba to ${ROLES.migrador};
       grant select on datos_de_prueba.marca to ${ROLES.migrador}`,
    );
    const [aviso, ...otros] = await avisos();
    expect(otros).toEqual([]);
    expect(aviso).toContain(`lo tiene que dar ${rows[0]?.dueno}: `);
    // Lo que dice el aviso alcanza.
    await base.pool.query(aviso?.match(/`(.+)`/)?.[1] as string);
    expect(await avisos()).toEqual([]);
  });

  it("REQ-PLA-011: la marca sigue fuera de la exportación completa: ni entre sus esquemas ni legible para su rol", async () => {
    await (await admitir()).soltar();
    await base.migrar(RAIZ);
    expect((await descubrirFuentes(RAIZ)).map((f) => f.esquema)).not.toContain("datos_de_prueba");
    const { rows } = await base.pool.query(
      `select has_schema_privilege($1, 'sucesos', 'USAGE') as sucesos,
              has_schema_privilege($1, 'datos_de_prueba', 'USAGE') as esquema,
              has_table_privilege($1, 'datos_de_prueba.marca', 'SELECT') as marca`,
      [ROLES.exportacion],
    );
    expect(rows).toEqual([{ sucesos: true, esquema: false, marca: false }]);
  });

  it("crm_worker la lee porque es miembro de crm_app (ADR 0018), sin un permiso propio, y no la escribe", async () => {
    await (await admitir()).soltar();
    const { rows } = await base.pool.query(
      `select has_schema_privilege($1, 'datos_de_prueba', 'USAGE') as usa,
              has_schema_privilege($1, 'datos_de_prueba', 'CREATE') as crea,
              has_table_privilege($1, 'datos_de_prueba.marca', 'SELECT') as lee,
              has_table_privilege($1, 'datos_de_prueba.marca', 'INSERT, UPDATE, DELETE, TRUNCATE') as escribe`,
      [ROLES.worker],
    );
    expect(rows).toEqual([{ usa: true, crea: false, lee: true, escribe: false }]);
  });
});

describe("cada conexión nueva, después de admitir", () => {
  let otra: BaseDePrueba;
  let desvio: Desvio;
  beforeEach(async () => {
    otra = await crearBaseDePrueba();
    desvio = await levantarDesvio(base, otra);
  });
  afterEach(async () => {
    await desvio?.cerrar();
    await otra?.cerrar();
  });

  it.each(["pool", "poolApp"] as const)("%s no entrega una que ahora llega a otra base", async (cual) => {
    // Con permiso para escribir en la otra: si se entregara la conexión, la tabla recibiría la fila.
    await otra.pool.query("create table public.nueva (id int); grant insert on public.nueva to public");
    const admitida = await admitir(PEDIDO, {
      urlApp: desvio.url(base.urlApp),
      urlMigracion: desvio.url(base.urlMigrador),
    });
    try {
      await admitida[cual].query("select 1");
      desvio.desviar();
      await desvio.cortar(cual === "pool" ? "crm_migrador" : "crm_app");
      await expect(admitida[cual].query("insert into public.nueva values (1)")).rejects.toThrow(
        "no llega a la misma base",
      );
      expect(admitida.rechazo()?.message).toContain("Se cortó la carga");
    } finally {
      await admitida.soltar();
    }
    expect((await otra.pool.query("select * from public.nueva")).rows).toEqual([]);
  });

  it("si se cae la sesión que admitió la base, ya no se entrega ninguna", async () => {
    const admitida = await admitir();
    try {
      await base.pool.query(
        `select pg_terminate_backend(pid) from pg_stat_activity
          where datname = current_database() and usename in ('crm_migrador', 'crm_app')`,
      );
      await expect(admitida.pool.query("select 1")).rejects.toThrow();
      await expect(admitida.poolApp.query("select 1")).rejects.toThrow();
      await expect(admitida.poolApp.query("select 1")).rejects.toThrow("no llega a la misma base");
    } finally {
      await admitida.soltar();
    }
  });
});

describe("los candados de la carga (T1-464)", () => {
  /** Los tomados en esta base, vistos desde la conexión que se le pasa. */
  const candados = async (conexion: Pick<typeof base.pool, "query"> = base.pool) =>
    (
      await conexion.query<{ candado: string }>(
        `select concat_ws(':', classid, objid, objsubid) as candado from pg_locks
          where locktype = 'advisory' and granted
            and database = (select oid from pg_database where datname = current_database())`,
      )
    ).rows.map((f) => f.candado);

  /** Las conexiones de las cargas que siguen abiertas. */
  const abiertas = async () =>
    (
      await base.pool.query(
        `select from pg_stat_activity
          where datname = current_database() and usename in ('crm_migrador', 'crm_app')`,
      )
    ).rowCount;

  const cortarLaCarga = () =>
    base.pool.query(
      `select pg_terminate_backend(pid) from pg_stat_activity
        where datname = current_database() and usename in ('crm_migrador', 'crm_app')`,
    );

  /** PostgreSQL tarda en terminar una sesión cortada, más con la máquina cargada: el tope de Vitest, 1 s, no alcanza. */
  const HASTA_QUE_LA_BASE_CIERRE = { timeout: 15_000 };

  const espiarAvisos = () => vi.spyOn(console, "warn").mockImplementation(() => {});
  afterEach(() => {
    vi.restoreAllMocks();
  });

  /**
   * Repite `carga` y dice cuántas veces otra conexión, ya abierta, no pudo tomar los dos apenas terminó. Se repite
   * porque, si la carga no espera a la base, a veces quedan tomados y a veces no.
   */
  async function vecesTomados(carga: (losDos: () => Promise<void>) => Promise<void>) {
    const otra = await base.pool.connect();
    const tomar = (claves: string[]) =>
      otra.query<{ libres: boolean }>({
        name: "tomar",
        text: `select pg_try_advisory_lock(hashtext('crm.datos_de_prueba'))
                  and pg_try_advisory_lock($1::int, $2::int) as libres`,
        values: claves,
      });
    try {
      await tomar(["0", "0"]);
      let tomados = 0;
      for (let vez = 0; vez < 30; vez += 1) {
        await otra.query("select pg_advisory_unlock_all()");
        let claves: string[] = [];
        await carga(async () => {
          const vistos = await candados(otra);
          expect(vistos).toHaveLength(2);
          // El de números al azar: PostgreSQL marca con 2 los que llevan dos claves.
          claves =
            vistos
              .find((c) => c.endsWith(":2"))
              ?.split(":")
              .slice(0, 2) ?? [];
        });
        const { rows } = await tomar(claves);
        if (!rows[0]?.libres) tomados += 1;
      }
      return tomados;
    } finally {
      otra.release(true);
    }
  }

  it("apenas termina soltar(), otra conexión ya abierta puede tomar los dos", async () => {
    const avisar = espiarAvisos();
    const tomados = await vecesTomados(async (verLosDos) => {
      const admitida = await admitir();
      await verLosDos();
      await admitida.soltar();
    });
    expect(tomados).toBe(0);
    expect(avisar).not.toHaveBeenCalled();
  });

  it("también cuando la carga falla a mitad de camino", async () => {
    const tomados = await vecesTomados(async (verLosDos) => {
      const falla = admitir(PEDIDO, {}, async () => {
        await verLosDos();
        throw new Error("almacén caído");
      });
      await expect(falla).rejects.toThrow("almacén caído");
    });
    expect(tomados).toBe(0);
  });

  it("los suelta recién cuando se cerraron las conexiones de la carga: hasta ahí, otra carga se niega", async () => {
    const primera = await admitir();
    const enUso = await primera.poolApp.connect();
    const soltando = primera.soltar();
    try {
      expect(await negativa()).toContain("otra carga");
      expect(await candados()).toHaveLength(2);
    } finally {
      enUso.release();
      await soltando;
    }
    expect(await candados()).toEqual([]);
  });

  it("si la conexión que los retiene ya se cayó, avisa y termina igual", async () => {
    const avisar = espiarAvisos();
    const admitida = await admitir();
    await cortarLaCarga();
    await admitida.soltar();
    expect(avisar).toHaveBeenCalledOnce();
    expect(avisar.mock.calls[0]?.[0]).toContain("No se pudo soltar el candado de la carga");
    await vi.waitFor(async () => expect(await abiertas()).toBe(0), HASTA_QUE_LA_BASE_CIERRE);
    await (await admitir()).soltar();
  });

  it("si se cae a mitad de camino, avisa y el error que se ve es el que cortó la carga", async () => {
    const avisar = espiarAvisos();
    const falla = admitir(PEDIDO, {}, async () => {
      await cortarLaCarga();
      throw new Error("almacén caído");
    });
    await expect(falla).rejects.toThrow("almacén caído");
    expect(avisar).toHaveBeenCalledOnce();
  });

  it("si la base no los deja soltar, avisa y cierra la conexión, que también los suelta", async () => {
    const avisar = espiarAvisos();
    const admitida = await admitir();
    await base.pool.query("revoke execute on function pg_advisory_unlock_all() from public");
    await admitida.soltar();
    expect(avisar).toHaveBeenCalledOnce();
    expect(avisar.mock.calls[0]?.[0]).toContain("permission denied");
    await vi.waitFor(async () => {
      expect(await abiertas()).toBe(0);
      expect(await candados()).toEqual([]);
    }, HASTA_QUE_LA_BASE_CIERRE);
  });
});
