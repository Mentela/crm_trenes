// Plantilla con PostGIS para las bases efímeras de los tests (T0-16, ADR 0002). `CREATE EXTENSION postgis` en cada
// base tardaba unos 2 s y, con varios agentes creando bases a la vez, las creaciones se encolaban hasta pasar los
// timeouts. Clonar una base que ya trae PostGIS (`CREATE DATABASE … TEMPLATE`) es una copia de archivos.
//
// La plantilla se prepara una sola vez por servidor:
// - Las sesiones conectadas a la misma base se turnan con un lock consultivo: una la crea y las demás la encuentran.
// - Los locks consultivos son por base, y cada agente usa la suya (crm_<tarea>). Entre agentes, la plantilla se arma
//   con un nombre provisorio y recién completa se renombra: si otro ganó, el rename falla con 42P04 y se descarta la
//   propia. Un proceso que muere a mitad nunca deja una plantilla sin PostGIS.
import { randomBytes } from "node:crypto";
import pg from "pg";

export const PLANTILLA_DE_PRUEBAS = "crm_plantilla_pruebas";

/** 55006: la base está siendo usada por otras sesiones (PostgreSQL ya esperó 5 s a que se fueran). */
const OCUPADA = "55006";
/** Ya existe una base con ese nombre: 42P04, o 23505 si los dos rename corrieron a la vez (índice único de pg_database). */
const DUPLICADA = ["42P04", "23505"];
const INTENTOS = 6;

function codigo(error: unknown) {
  return (error as { code?: string } | null)?.code;
}

function urlDe(urlBase: string, nombre: string) {
  const url = new URL(urlBase);
  url.pathname = `/${nombre}`;
  return url.toString();
}

async function conCliente<T>(url: string, trabajo: (cliente: pg.Client) => Promise<T>): Promise<T> {
  const cliente = new pg.Client({ connectionString: url });
  await cliente.connect();
  try {
    return await trabajo(cliente);
  } finally {
    await cliente.end();
  }
}

/** Reintenta mientras la base esté ocupada por otra sesión (55006); cualquier otro error se propaga. */
async function mientrasEsteOcupada<T>(trabajo: () => Promise<T>): Promise<T> {
  for (let intento = 1; ; intento++) {
    try {
      return await trabajo();
    } catch (error) {
      if (codigo(error) !== OCUPADA || intento >= INTENTOS) throw error;
      await new Promise((listo) => setTimeout(listo, 100 * intento));
    }
  }
}

/** Los nombres de base se interpolan como identificadores: solo minúsculas, dígitos y guiones bajos. */
function exigirIdentificador(nombre: string, largo = 63) {
  if (!new RegExp(`^[a-z0-9_]{1,${largo}}$`).test(nombre)) throw new Error(`Nombre de base inválido: ${nombre}`);
}

async function existe(cliente: pg.Client, nombre: string) {
  const { rowCount } = await cliente.query("select 1 from pg_database where datname = $1", [nombre]);
  return rowCount === 1;
}

/**
 * Crea la plantilla `nombre` con PostGIS si todavía no existe. Devuelve `true` si la creó esta llamada.
 * `nombre` deja lugar para el sufijo de la provisoria dentro de los 63 caracteres de un identificador.
 */
export async function prepararPlantilla(urlBase: string, nombre: string = PLANTILLA_DE_PRUEBAS): Promise<boolean> {
  exigirIdentificador(nombre, 54);
  return conCliente(urlBase, async (admin) => {
    await admin.query("select pg_advisory_lock(hashtext($1))", [nombre]);
    try {
      if (await existe(admin, nombre)) return false;

      const provisoria = `${nombre}_${randomBytes(4).toString("hex")}`;
      await admin.query(`create database "${provisoria}"`);
      try {
        await conCliente(urlDe(urlBase, provisoria), (cliente) => cliente.query("create extension postgis"));
        // Recién completa toma su nombre: quien la ve, la ve con PostGIS.
        await mientrasEsteOcupada(() => admin.query(`alter database "${provisoria}" rename to "${nombre}"`));
      } catch (error) {
        await mientrasEsteOcupada(() => admin.query(`drop database if exists "${provisoria}"`));
        if (DUPLICADA.includes(codigo(error) ?? "")) return false; // otro agente, conectado a otra base, la creó primero
        throw error;
      }
      // Marcada como plantilla: PostgreSQL se niega a borrarla por error con un DROP DATABASE suelto.
      await admin.query(`alter database "${nombre}" is_template true`);
      return true;
    } finally {
      await admin.query("select pg_advisory_unlock(hashtext($1))", [nombre]);
    }
  });
}

/**
 * Crea la base `nombre` clonando `plantilla`, sin `CREATE EXTENSION`. Si otra sesión está conectada a la plantilla,
 * PostgreSQL espera 5 s y falla con 55006: entonces reintenta en lugar de fallar.
 */
export async function crearBaseDesdePlantilla(
  urlBase: string,
  nombre: string,
  plantilla: string = PLANTILLA_DE_PRUEBAS,
) {
  exigirIdentificador(nombre);
  exigirIdentificador(plantilla);
  await conCliente(urlBase, (admin) =>
    mientrasEsteOcupada(() => admin.query(`create database "${nombre}" template "${plantilla}"`)),
  );
}
