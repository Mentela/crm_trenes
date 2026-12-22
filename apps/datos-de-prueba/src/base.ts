// Las condiciones que dependen de la base (T1-375). Producción arranca con los maestros cargados y sin sucesos, y un
// túnel la muestra como localhost: no se buscan señales de peligro, se exige la marca `entorno=pruebas`. La marca vive
// en un esquema propio del paquete y se crea solo si la base está como recién migrada.
//
// Este archivo es el único del paquete con SQL: lee para decidir y escribe solo su marca. Los datos se cargan por las
// rutas de los módulos (cargar.ts). Usa la credencial del migrador (ADR 0011); la carga usa la de la aplicación.
import { randomInt } from "node:crypto";
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { isDeepStrictEqual } from "node:util";
import { crearPool, descubrirFuentes, huellaDe, type MigracionAplicada } from "@crm/db";
import type pg from "pg";
import { NegativaDeCarga } from "./entorno.ts";
import { FILAS_DE_LAS_MIGRACIONES, TABLAS_DE_LAS_MIGRACIONES } from "./recienMigrada.ts";

const RAIZ = path.resolve(import.meta.dirname, "../../..");

/** Crece con cada migración: se compara con los archivos y no con la lista fija. */
const REGISTRO_DE_MIGRACIONES = "plataforma.migraciones";

/** Hasta dónde se lee cada tabla. Alcanza para comparar: ninguna sembrada se le acerca. */
const TOPE_DE_FILAS = 500;

/**
 * Todas las tablas de todos los esquemas con sus filas (`null` si no se pueden leer enteras: sin permiso, o con una
 * política que las esconde). Mira el catálogo: un esquema nuevo también cuenta. No van la marca, las del sistema ni las
 * que trae PostGIS. Las filas de una partición están en su tabla madre; su nombre depende de la fecha.
 */
export async function leerTablas(conexion: pg.PoolClient | pg.Pool): Promise<Map<string, object[] | null>> {
  const { rows } = await conexion.query<{ tabla: string; legible: boolean; sentencia: string }>(
    `select n.nspname || '.' || c.relname as tabla,
            has_schema_privilege(n.oid, 'usage') and has_table_privilege(c.oid, 'select')
              and not row_security_active(c.oid) as legible,
            format('select to_jsonb(f) as fila from (select * from %I.%I limit ${TOPE_DE_FILAS}) f',
                   n.nspname, c.relname) as sentencia
       from pg_class c join pg_namespace n on n.oid = c.relnamespace
      where c.relkind in ('r', 'p', 'm', 'f') and not c.relispartition
        and n.nspname !~ '^pg_' and n.nspname <> 'information_schema'
        and n.nspname || '.' || c.relname <> 'datos_de_prueba.marca'
        and not exists (select 1 from pg_depend d join pg_extension e on e.oid = d.refobjid
                         where d.classid = 'pg_class'::regclass and d.objid = c.oid and d.deptype = 'e'
                           and d.refclassid = 'pg_extension'::regclass and e.extname like 'postgis%')
      order by 1`,
  );
  const tablas = new Map<string, object[] | null>();
  for (const { tabla, legible, sentencia } of rows) {
    tablas.set(
      tabla,
      legible ? (await conexion.query<{ fila: object }>(sentencia)).rows.map(({ fila }) => fila) : null,
    );
  }
  return tablas;
}

/** Si las filas son exactamente las esperadas, en cualquier orden. */
function sonLasMismas(filas: readonly object[], esperadas: readonly object[]): boolean {
  return (
    filas.length === esperadas.length &&
    esperadas.every((esperada) => filas.some((fila) => isDeepStrictEqual(fila, esperada)))
  );
}

/** Cada migración aplicada es un archivo del código, con el mismo contenido. No se miran `id` ni `aplicada_en`. */
async function sonMigracionesConocidas(filas: readonly object[]): Promise<boolean> {
  const conocidas = new Set<string>();
  for (const { esquema, carpeta } of await descubrirFuentes(RAIZ)) {
    for (const nombre of (await readdir(carpeta)).filter((n) => n.endsWith(".sql"))) {
      conocidas.add(`${esquema}/${nombre}/${huellaDe(await readFile(path.join(carpeta, nombre), "utf8"))}`);
    }
  }
  return (filas as MigracionAplicada[]).every((f) => conocidas.has(`${f.esquema}/${f.nombre}/${f.huella}`));
}

/**
 * En qué se aparta la base de una recién migrada (recienMigrada.ts): una tabla que la lista no conoce, aunque esté
 * vacía, o una con otras filas que las sembradas. Que falten tablas no importa: la carga migra después.
 */
async function diferenciasConUnaRecienMigrada(conexion: pg.PoolClient): Promise<string[]> {
  const conocidas = new Set(
    Object.entries(TABLAS_DE_LAS_MIGRACIONES).flatMap(([esquema, tablas]) => tablas.map((t) => `${esquema}.${t}`)),
  );
  const diferencias: string[] = [];
  for (const [tabla, filas] of await leerTablas(conexion)) {
    if (!conocidas.has(tabla)) diferencias.push(`${tabla} no es de las migraciones`);
    else if (!filas) diferencias.push(`${tabla} no se puede leer`);
    else if (
      tabla === REGISTRO_DE_MIGRACIONES
        ? !(await sonMigracionesConocidas(filas))
        : !sonLasMismas(filas, FILAS_DE_LAS_MIGRACIONES[tabla] ?? [])
    ) {
      diferencias.push(`${tabla} tiene otras filas`);
    }
  }
  return diferencias;
}

async function existe(conexion: pg.PoolClient, tabla: string): Promise<boolean> {
  return (await conexion.query("select to_regclass($1) is not null as hay", [tabla])).rows[0].hay;
}

/** Contrato 7.7.2: el simulador es solo de los entornos que no son producción; un sistema real, de los que sí. */
async function exigirSimulador(conexion: pg.PoolClient): Promise<void> {
  if (!(await existe(conexion, "stc.sistemas_conectados"))) return;
  const { rows } = await conexion.query<{ linea: string }>(
    "select distinct linea from stc.sistemas_conectados where tipo <> 'simulador' order by linea",
  );
  if (rows.length) {
    throw new NegativaDeCarga([`el STC de ${rows.map((f) => f.linea).join(", ")} no es el simulador`]);
  }
}

type Marca = { entorno: string; semilla: string; referencia: Date };

async function leerMarca(conexion: pg.PoolClient): Promise<Marca | null> {
  if (!(await existe(conexion, "datos_de_prueba.marca"))) return null;
  const { rows } = await conexion.query<Marca>("select entorno, semilla, referencia from datos_de_prueba.marca");
  return rows[0] ?? null;
}

async function crearMarca(conexion: pg.PoolClient, marca: { semilla: string; referencia: Date }): Promise<void> {
  const diferencias = await diferenciasConUnaRecienMigrada(conexion);
  if (diferencias.length) {
    const muestra = diferencias.slice(0, 5).join(", ");
    throw new NegativaDeCarga([
      `la base no tiene la marca entorno=pruebas ni está recién migrada (${muestra}${diferencias.length > 5 ? "…" : ""})`,
    ]);
  }
  await conexion.query("create schema if not exists datos_de_prueba");
  await conexion.query(`create table if not exists datos_de_prueba.marca (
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

export type PedidoDeCarga = {
  semilla: string;
  /** Sin ella, la de la carga anterior de esta base; si es la primera, ahora. */
  referencia?: Date;
};

export type BaseAdmitida = {
  /** Pool del migrador, para las migraciones. */
  pool: pg.Pool;
  referencia: Date;
  /** Suelta el candado y cierra el pool. */
  soltar(): Promise<void>;
};

/** Al minuto: la hora de un suceso no lleva segundos, y así la guardada y la pedida se comparan sin ruido. */
const alMinuto = (fecha: Date) => new Date(Math.floor(fecha.getTime() / 60_000) * 60_000);

/**
 * La marca se controla con la credencial del migrador y los datos se escriben con la de la aplicación: las dos
 * conexiones ya abiertas tienen que estar en la misma base, diga lo que diga cada URL. El migrador toma un candado de
 * número al azar y la aplicación lo tiene que ver en la suya. Es de la sesión: se suelta al cerrar la conexión.
 */
async function exigirLaMismaBase(migrador: pg.PoolClient, poolApp: pg.Pool): Promise<void> {
  const numeros = [randomInt(2 ** 31), randomInt(2 ** 31)];
  await migrador.query("select pg_advisory_lock($1::int, $2::int)", numeros);
  const { rows } = await poolApp.query<{ visible: boolean }>(
    `select exists (select 1 from pg_locks
                     where locktype = 'advisory' and granted
                       and classid = $1::bigint::oid and objid = $2::bigint::oid
                       and database = (select oid from pg_database where datname = current_database())) as visible`,
    numeros,
  );
  if (!rows[0]?.visible) {
    throw new NegativaDeCarga(["DATABASE_URL y DATABASE_URL_MIGRACION: no están conectadas a la misma base"]);
  }
}

/**
 * Admite la base o lanza `NegativaDeCarga` sin escribir nada. Controla y marca en una sola transacción, y retiene un
 * candado hasta `soltar()` para que dos cargas a la vez no dupliquen los datos.
 */
export async function admitirBase(
  urlMigracion: string,
  /** El pool con el que se va a cargar (crm_app). */
  poolApp: pg.Pool,
  pedido: PedidoDeCarga,
): Promise<BaseAdmitida> {
  const pool = crearPool({ url: urlMigracion, max: 2 });
  let conexion: pg.PoolClient | undefined;
  const soltar = async () => {
    // Cierra la conexión en lugar de devolverla: el candado es de la sesión.
    conexion?.release(true);
    conexion = undefined;
    await pool.end();
  };
  try {
    conexion = await pool.connect();
    const { rows } = await conexion.query("select pg_try_advisory_lock(hashtext('crm.datos_de_prueba')) as libre");
    if (!rows[0].libre) throw new NegativaDeCarga(["hay otra carga en curso sobre esta base"]);
    await exigirLaMismaBase(conexion, poolApp);
    const referencia = await admitir(conexion, pedido);
    return { pool, referencia, soltar };
  } catch (error) {
    await soltar();
    throw error;
  }
}

async function admitir(conexion: pg.PoolClient, pedido: PedidoDeCarga): Promise<Date> {
  const ahora = new Date();
  const pedida = pedido.referencia && alMinuto(pedido.referencia);
  if (pedida && pedida > ahora) throw new NegativaDeCarga(["la fecha de referencia está en el futuro"]);
  await conexion.query("begin");
  try {
    await exigirSimulador(conexion);
    const marca = await leerMarca(conexion);
    const referencia = pedida ?? marca?.referencia ?? alMinuto(ahora);
    if (!marca) {
      await crearMarca(conexion, { semilla: pedido.semilla, referencia });
    } else if (marca.entorno !== "pruebas") {
      throw new NegativaDeCarga([`la base está marcada como entorno=${marca.entorno}`]);
    } else if (marca.semilla !== pedido.semilla || marca.referencia.getTime() !== referencia.getTime()) {
      throw new NegativaDeCarga([
        `la base ya se cargó con la semilla «${marca.semilla}» y la referencia ${marca.referencia.toISOString()}: ` +
          "para usar otras, empezá con una base nueva (README)",
      ]);
    }
    await conexion.query("commit");
    return referencia;
  } catch (error) {
    await conexion.query("rollback");
    throw error;
  }
}

/** ADR 0011: la carga usa el rol de la aplicación, sin DDL ni permisos de más. */
export async function exigirRolDeLaAplicacion(pool: pg.Pool): Promise<void> {
  const { rows } = await pool.query<{ rol: string }>("select current_user as rol");
  if (rows[0]?.rol !== "crm_app") {
    throw new NegativaDeCarga([`DATABASE_URL: tiene que entrar como crm_app (entró como ${rows[0]?.rol})`]);
  }
}
