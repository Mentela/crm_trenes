// Las condiciones que dependen de la base (T1-375). Producción arranca con los maestros cargados y sin sucesos, y un
// túnel la muestra como localhost: no se buscan señales de peligro, se exige la marca `entorno=pruebas`. La marca vive
// en un esquema propio del paquete y se crea solo en una base sin migrar.
//
// Este archivo es el único del paquete con SQL: lee para decidir y escribe solo su marca y el permiso para leerla. Los
// datos se cargan por las rutas de los módulos (cargar.ts). Usa la credencial del migrador (ADR 0011); la carga usa la
// de la aplicación.
import { randomInt } from "node:crypto";
import { crearPool } from "@crm/db";
import { type Reloj, relojDelSistema } from "@crm/nucleo";
import type pg from "pg";
import { type EntornoDeCarga, NegativaDeCarga } from "./entorno.ts";

/** Las que trae PostgreSQL y la que pone el README antes de cargar. Las demás las crean las migraciones. */
const EXTENSIONES = ["plpgsql", "postgis"];

/**
 * Lo que hay en la base además de PostgreSQL y PostGIS, aunque esté vacío: esquemas, extensiones, y tablas, vistas o
 * secuencias sueltas en `public` (los índices y los tipos compuestos, no: no guardan datos propios). Mira el catálogo, que se puede leer sin permiso sobre los objetos.
 */
async function objetosPropios(conexion: pg.PoolClient): Promise<string[]> {
  const { rows } = await conexion.query<{ objeto: string }>(
    `select 'la extensión ' || extname as objeto from pg_extension where extname <> all ($1)
      union all
     select 'el esquema ' || nspname from pg_namespace n
      where nspname !~ '^pg_' and nspname not in ('information_schema', 'public')
        and not exists (select 1 from pg_depend d
                         where d.classid = 'pg_namespace'::regclass and d.objid = n.oid and d.deptype = 'e')
      union all
     select 'public.' || relname from pg_class c
      where relnamespace = 'public'::regnamespace and relkind not in ('i', 'I', 'c')
        and not exists (select 1 from pg_depend d
                         where d.classid = 'pg_class'::regclass and d.objid = c.oid and d.deptype = 'e')
      order by 1`,
    [EXTENSIONES],
  );
  return rows.map((f) => f.objeto);
}

/** Por el catálogo: `to_regclass` falla si el esquema es de otro y no se lo puede usar. */
async function existe(conexion: pg.PoolClient, esquema: string, tabla: string): Promise<boolean> {
  const { rowCount } = await conexion.query(
    "select from pg_class c join pg_namespace n on n.oid = c.relnamespace where n.nspname = $1 and c.relname = $2",
    [esquema, tabla],
  );
  return rowCount === 1;
}

/** Contrato 7.7.2: el simulador es solo de los entornos que no son producción; un sistema real, de los que sí. */
async function exigirSimulador(conexion: pg.PoolClient): Promise<void> {
  if (!(await existe(conexion, "stc", "sistemas_conectados"))) return;
  const { rows } = await conexion.query<{ linea: string }>(
    "select distinct linea from stc.sistemas_conectados where tipo <> 'simulador' order by linea",
  );
  if (rows.length) {
    throw new NegativaDeCarga([`el STC de ${rows.map((f) => f.linea).join(", ")} no es el simulador`]);
  }
}

type Marca = { entorno: string; semilla: string; referencia: Date };

async function leerMarca(conexion: pg.PoolClient): Promise<Marca | null> {
  if (!(await existe(conexion, "datos_de_prueba", "marca"))) return null;
  const { rows } = await conexion
    .query<Marca>("select entorno, semilla, referencia from datos_de_prueba.marca")
    .catch((error: { code?: string }) => {
      // La creó otro, que no es esta carga: por ejemplo, el despliegue de producción.
      if (error.code === "42501") throw new NegativaDeCarga(["la base tiene una marca que no puso esta carga"]);
      throw error;
    });
  return rows[0] ?? null;
}

/** Sin la marca solo se admite una base sin migrar: ni una migrada y vacía, que es como arranca producción. */
async function exigirSinMigrar(conexion: pg.PoolClient): Promise<void> {
  const objetos = await objetosPropios(conexion);
  if (!objetos.length) return;
  throw new NegativaDeCarga([
    `la base no tiene la marca entorno=pruebas y no está sin migrar: tiene ${objetos.slice(0, 5).join(", ")}` +
      `${objetos.length > 5 ? ` y ${objetos.length - 5} más` : ""}. Hace falta una base nueva: ` +
      "`create database crm_otra`, en ella `create extension postgis` y los permisos de «Cargar» (README), y su nombre " +
      "en DATABASE_URL y DATABASE_URL_MIGRACION",
  ]);
}

async function crearMarca(conexion: pg.PoolClient, marca: { semilla: string; referencia: Date }): Promise<void> {
  await conexion.query("create schema datos_de_prueba");
  await conexion.query(`create table datos_de_prueba.marca (
    unica boolean primary key default true check (unica),
    entorno text not null check (entorno in ('pruebas', 'produccion')),
    semilla text not null,
    referencia timestamptz not null,
    creada_en timestamptz not null default now()
  )`);
  await conexion.query("insert into datos_de_prueba.marca (entorno, semilla, referencia) values ('pruebas', $1, $2)", [
    marca.semilla,
    marca.referencia,
  ]);
}

/**
 * crm_app lee la marca y nada más (T1-402): así la API distingue una base de pruebas de una marca que no puede leer.
 * Se da en cada carga ya admitida, porque las bases cargadas antes no lo tienen. Si la marca es de otro dueño no se
 * puede dar, y no es motivo para rechazar la base: ya se admitió. Devuelve lo que falta y quién lo tiene que dar.
 */
async function permitirLeerMarca(conexion: pg.PoolClient): Promise<string[]> {
  const { rows } = await conexion.query<{ propia: boolean; legible: boolean; duenos: string[] }>(
    `select pg_has_role(n.nspowner, 'USAGE') and pg_has_role(c.relowner, 'USAGE') as propia,
            has_schema_privilege('crm_app', n.oid, 'USAGE') and has_table_privilege('crm_app', c.oid, 'SELECT') as legible,
            array(select distinct pg_get_userbyid(o)::text from unnest(array[n.nspowner, c.relowner]) o order by 1) as duenos
       from pg_class c join pg_namespace n on n.oid = c.relnamespace
      where n.nspname = 'datos_de_prueba' and c.relname = 'marca'`,
  );
  const [marca] = rows;
  if (marca?.propia) {
    await conexion.query("grant usage on schema datos_de_prueba to crm_app");
    await conexion.query("grant select on table datos_de_prueba.marca to crm_app");
    return [];
  }
  if (!marca || marca.legible) return [];
  return [
    "crm_app no puede leer la marca de pruebas, que es de otro dueño, y la API puede rechazar la base. El permiso lo " +
      `tiene que dar ${marca.duenos.join(" y ")}: \`grant usage on schema datos_de_prueba to crm_app; ` +
      "grant select on table datos_de_prueba.marca to crm_app`",
  ];
}

export type PedidoDeCarga = {
  semilla: string;
  /** Sin ella, la de la carga anterior de esta base; si es la primera, ahora. */
  referencia?: Date;
  /** Contra qué hora se mira que la referencia no sea futura: la real, salvo en los tests que fijan la de toda la carga. */
  reloj?: Reloj;
};

export type BaseAdmitida = {
  /** Pool del migrador, para las migraciones. */
  pool: pg.Pool;
  /** Pool de la aplicación (crm_app), para la carga. */
  poolApp: pg.Pool;
  referencia: Date;
  /** Lo que la carga no pudo dejar listo en la base y quién lo puede hacer. */
  avisos: string[];
  /** Por qué se negó una conexión después de admitir la base: la carga se tiene que cortar. */
  rechazo(): Error | undefined;
  /** Cierra las conexiones de la carga y suelta los candados. Cuando termina, otra carga puede empezar. */
  soltar(): Promise<void>;
};

/** Al minuto: la hora de un suceso no lleva segundos, y así la guardada y la pedida se comparan sin ruido. */
const alMinuto = (fecha: Date) => new Date(Math.floor(fecha.getTime() / 60_000) * 60_000);

/**
 * Por qué no se puede usar esa conexión, o `null`. La base se admite por una sola conexión, y las demás se abren
 * después: el mismo puerto de localhost puede llevar a otro lado (un túnel que se levantó recién). La que admitió
 * retiene un candado de números al azar, y las otras lo tienen que ver en su propia base.
 */
async function motivoDeRechazo(
  conexion: pg.PoolClient,
  candado: readonly number[],
  credencial: { variable: string; rol?: string },
): Promise<string | null> {
  const { rows } = await conexion.query<{ rol: string; visible: boolean }>(
    `select current_user as rol,
            exists (select 1 from pg_locks
                     where locktype = 'advisory' and granted
                       and classid = $1::bigint::oid and objid = $2::bigint::oid
                       and database = (select oid from pg_database where datname = current_database())) as visible`,
    [...candado],
  );
  if (!rows[0]?.visible) return `${credencial.variable}: la conexión no llega a la misma base que se admitió`;
  if (credencial.rol && rows[0].rol !== credencial.rol) {
    return `${credencial.variable}: tiene que entrar como ${credencial.rol} (entró como ${rows[0].rol})`;
  }
  return null;
}

/**
 * Admite la base o lanza `NegativaDeCarga` sin escribir nada. Controla y marca en una sola transacción, y retiene un
 * candado hasta `soltar()` para que dos cargas a la vez no dupliquen los datos.
 */
export async function admitirBase(
  { urlApp, urlMigracion }: Pick<EntornoDeCarga, "urlApp" | "urlMigracion">,
  pedido: PedidoDeCarga,
  /** Lo que tiene que andar antes de escribir en la base: si falla, no queda la marca con su fecha de referencia. */
  prepararAlmacen: () => Promise<void>,
): Promise<BaseAdmitida> {
  const candado = [randomInt(2 ** 31), randomInt(2 ** 31)];
  let admitida = false;
  let rechazo: Error | undefined;

  /** Un pool que controla cada conexión nueva antes de entregarla. Una negada se cierra y no se usa. */
  const crearPoolControlado = (url: string, credencial: { variable: string; rol?: string }) =>
    crearPool({
      url,
      max: 5,
      verify: (conexion, listo) => {
        motivoDeRechazo(conexion, candado, credencial)
          .then((motivo) => {
            if (!motivo) return undefined;
            const error = admitida
              ? new Error(`Se cortó la carga, sin escribir nada por esa conexión. ${motivo}`)
              : new NegativaDeCarga([motivo]);
            if (admitida) rechazo ??= error;
            return error;
          })
          .then(listo, listo);
      },
    });
  // Una sola conexión, la que admite la base. Nunca se devuelve, así que este pool no abre otra.
  const poolDelCandado = crearPool({ url: urlMigracion, max: 1 });
  const pool = crearPoolControlado(urlMigracion, { variable: "DATABASE_URL_MIGRACION" });
  // ADR 0011: la carga usa el rol de la aplicación, sin DDL ni permisos de más.
  const poolApp = crearPoolControlado(urlApp, { variable: "DATABASE_URL", rol: "crm_app" });
  // Una conexión ociosa que se cae no termina el proceso: la próxima se controla de nuevo.
  for (const p of [poolDelCandado, pool, poolApp]) p.on("error", () => {});

  let conexion: pg.PoolClient | undefined;
  const soltar = async () => {
    // Primero las conexiones de la carga: mientras quede una en uso, otra carga no puede empezar.
    await Promise.all([pool.end(), poolApp.end()]);
    // Ni `release` ni `end` esperan a que la base termine la sesión: sin esto, los dos candados quedan tomados un rato
    // más y la carga siguiente se niega (T1-464). Si falla no lanza, para no tapar el error que cortó la carga.
    await conexion?.query("select pg_advisory_unlock_all()").catch((error: Error) => {
      console.warn(
        `No se pudo soltar el candado de la carga: ${error.message}. La base lo suelta cuando termina esa conexión. ` +
          "Si la próxima carga dice que hay otra en curso, esperá un momento y repetila.",
      );
    });
    conexion?.release(true);
    conexion = undefined;
    await poolDelCandado.end();
  };
  try {
    conexion = await poolDelCandado.connect();
    // Si se cae, se suelta el candado y ninguna conexión nueva pasa el control.
    conexion.on("error", () => {});
    const { rows } = await conexion.query("select pg_try_advisory_lock(hashtext('crm.datos_de_prueba')) as libre");
    if (!rows[0].libre) throw new NegativaDeCarga(["hay otra carga en curso sobre esta base"]);
    await conexion.query("select pg_advisory_lock($1::int, $2::int)", candado);
    for (const p of [pool, poolApp]) (await p.connect()).release();
    const { referencia, avisos } = await admitir(conexion, pedido, prepararAlmacen);
    admitida = true;
    return { pool, poolApp, referencia, avisos, rechazo: () => rechazo, soltar };
  } catch (error) {
    await soltar();
    throw error;
  }
}

async function admitir(
  conexion: pg.PoolClient,
  pedido: PedidoDeCarga,
  prepararAlmacen: () => Promise<void>,
): Promise<{ referencia: Date; avisos: string[] }> {
  const ahora = (pedido.reloj ?? relojDelSistema).ahora();
  const pedida = pedido.referencia && alMinuto(pedido.referencia);
  if (pedida && pedida > ahora) throw new NegativaDeCarga(["la fecha de referencia está en el futuro"]);
  await conexion.query("begin");
  try {
    await exigirSimulador(conexion);
    const marca = await leerMarca(conexion);
    const referencia = pedida ?? marca?.referencia ?? alMinuto(ahora);
    if (!marca) {
      await exigirSinMigrar(conexion);
    } else if (marca.entorno !== "pruebas") {
      throw new NegativaDeCarga([`la base está marcada como entorno=${marca.entorno}`]);
    } else if (marca.semilla !== pedido.semilla || marca.referencia.getTime() !== referencia.getTime()) {
      throw new NegativaDeCarga([
        `la base ya se cargó con la semilla «${marca.semilla}» y la referencia ${marca.referencia.toISOString()}: ` +
          "para usar otras, empezá con una base nueva (README)",
      ]);
    }
    await prepararAlmacen();
    if (!marca) await crearMarca(conexion, { semilla: pedido.semilla, referencia });
    const avisos = await permitirLeerMarca(conexion);
    await conexion.query("commit");
    return { referencia, avisos };
  } catch (error) {
    // Si lo que falló es la conexión, el error que importa es el primero.
    await conexion.query("rollback").catch(() => {});
    throw error;
  }
}
