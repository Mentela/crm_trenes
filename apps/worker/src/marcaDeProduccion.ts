// La marca de la base al arrancar el worker (T1-386): sobre una base con datos de prueba, sus relojes generarían avisos
// y eventos de accidentes que no existieron, en la auditoría que lee la CNRT (técnico 9.1.4, REQ-PLA-003).
//
// Las reglas son las de la API (apps/api/src/marcaDeProduccion.ts, T1-385 y T1-403). Se repiten porque el worker no
// importa de apps/api; las fija marcaDeProduccion.test.ts. La tabla la define apps/datos-de-prueba/src/base.ts.
//
// Se lee con la credencial del worker: crm_worker la lee por ser miembro de crm_app (ADR 0018). Va en una conexión
// aparte, con tope en cada paso: una tabla bloqueada o una base que no contesta no dejan el arranque colgado.
import { crearDb, crearPool, enTransaccion, sql } from "@crm/db";
import type { Configuracion } from "./configuracion.ts";

/** Tope de la consulta en la base (una tabla bloqueada). */
const CONSULTA_MS = 3000;
/** Topes del lado del worker, para una base que no contesta: el de conectarse y el de cada consulta. */
const SIN_RESPUESTA_MS = 5000;

const COMO_SE_CREA =
  "La crea el administrador de la base antes de la primera migración, y da a crm_app los permisos para leerla (USAGE " +
  "del esquema datos_de_prueba y SELECT de la tabla), que crm_worker hereda: el SQL está en apps/api/README.md.";

/** `sin-respuesta` no dice nada de la marca: la base no contestó, rechazó la conexión o no terminó la consulta. */
export type MotivoDeRechazo = "ausente" | "vacia" | "otro-entorno" | "sin-permiso" | "sin-respuesta";

/** Por la marca de la base, o por no poder leerla, el worker no arranca: no migró, no escribió y no corrió nada. */
export class MarcaNoAdmitida extends Error {
  constructor(
    public readonly motivo: MotivoDeRechazo,
    detalle: string,
  ) {
    // Sin el error original como `cause`: iría entero al log, con lo que traiga de la conexión.
    super(`El worker no arranca: ${detalle}`);
    this.name = "MarcaNoAdmitida";
  }
}

type Lectura = { entornos: string[] } | { sinTabla: true } | { sinPermiso: true } | { falla: string };

async function leerMarca(databaseUrl: string): Promise<Lectura> {
  const pool = crearPool({
    url: databaseUrl,
    max: 1,
    connectionTimeoutMillis: SIN_RESPUESTA_MS,
    query_timeout: SIN_RESPUESTA_MS,
  });
  // Una conexión que se cae ya libre no puede tumbar el proceso; si se cae durante la lectura, falla la lectura.
  pool.on("error", () => {});
  try {
    return await enTransaccion(crearDb<object>(pool), async (trx) => {
      await sql`select set_config('statement_timeout', ${String(CONSULTA_MS)}, true)`.execute(trx);
      const { rows } = await sql<{ entorno: string }>`select entorno from datos_de_prueba.marca`.execute(trx);
      return { entornos: rows.map((f) => f.entorno) };
    });
  } catch (error) {
    const { code } = error as { code?: unknown };
    // undefined_table e invalid_schema_name: no hay marca.
    if (code === "42P01" || code === "3F000") return { sinTabla: true };
    // insufficient_privilege
    if (code === "42501") return { sinPermiso: true };
    // Solo el código: el mensaje original puede traer datos de la conexión. Los topes de `pg` no tienen código.
    return { falla: typeof code === "string" ? code : "sin respuesta a tiempo" };
  } finally {
    await pool.end();
  }
}

/**
 * Lanza `MarcaNoAdmitida` si el worker no puede arrancar sobre esta base. En producción exige la marca
 * `entorno=produccion`. Fuera de producción rechaza esa marca y una que no puede leer: con NODE_ENV ausente o mal
 * escrito, migraría la base de producción y correría sus tareas con la configuración de desarrollo; sin la marca, vacía
 * o con `pruebas`, sigue. Va antes de migrar, de pg-boss y de registrar tareas y suscriptores. Solo lee.
 */
export async function comprobarMarca({
  produccion,
  databaseUrl,
}: Pick<Configuracion, "produccion" | "databaseUrl">): Promise<void> {
  const lectura = await leerMarca(databaseUrl);
  if ("falla" in lectura) {
    throw new MarcaNoAdmitida(
      "sin-respuesta",
      `no se pudo leer la marca datos_de_prueba.marca (${lectura.falla}). No quiere decir que la marca falte: no la ` +
        "crees ni la cambies por este error. Revisá que la base responda, que nadie tenga bloqueada la tabla y la " +
        `conexión (${produccion ? "DATABASE_URL_WORKER" : "DATABASE_URL_WORKER o, si falta, DATABASE_URL"}).`,
    );
  }
  if (produccion) exigirProduccion(lectura);
  else rechazarProduccion(lectura);
}

type LecturaCompleta = Exclude<Lectura, { falla: string }>;

function exigirProduccion(lectura: LecturaCompleta): void {
  if ("sinTabla" in lectura) {
    throw new MarcaNoAdmitida(
      "ausente",
      "la base no tiene la marca datos_de_prueba.marca. Antes de crearla, revisá DATABASE_URL_WORKER y que la base sea " +
        `la de producción: podría tener datos de prueba. ${COMO_SE_CREA}`,
    );
  }
  if ("sinPermiso" in lectura) {
    throw new MarcaNoAdmitida(
      "sin-permiso",
      "la credencial del worker no tiene permiso para leer la marca datos_de_prueba.marca. Puede ser una base con datos " +
        "de prueba: revisá primero DATABASE_URL_WORKER y, como administrador, el valor de entorno. Si dice pruebas, no " +
        "cambies la marca ni le des permisos: usá otra base. Si dice produccion, dale a crm_app USAGE del esquema " +
        "datos_de_prueba y SELECT de la tabla (el SQL está en apps/api/README.md): crm_worker los hereda por ser " +
        "miembro de crm_app (ADR 0018).",
    );
  }
  const { entornos } = lectura;
  if (!entornos.length) {
    throw new MarcaNoAdmitida("vacia", `la marca datos_de_prueba.marca está vacía. ${COMO_SE_CREA}`);
  }
  if (entornos.length > 1 || entornos[0] !== "produccion") {
    throw new MarcaNoAdmitida(
      "otro-entorno",
      `la base está marcada como entorno=${entornos.join(", ")}, no como entorno=produccion. No cambies la marca de una ` +
        "base con datos de prueba: revisá DATABASE_URL_WORKER o usá otra base.",
    );
  }
}

function rechazarProduccion(lectura: LecturaCompleta): void {
  if ("sinTabla" in lectura) return;
  if ("sinPermiso" in lectura) {
    throw new MarcaNoAdmitida(
      "sin-permiso",
      "la credencial del worker no tiene permiso para leer la marca datos_de_prueba.marca, y la base podría ser la de " +
        "producción. No se migró ni se escribió nada. Revisá primero la conexión (DATABASE_URL_WORKER o, si falta, " +
        "DATABASE_URL). Si es una base con datos de prueba, repetí la carga con la misma semilla " +
        "(apps/datos-de-prueba/README.md): da los permisos a crm_app, y crm_worker los hereda. Si la marca es de otro " +
        "dueño, los da él: `grant usage on schema datos_de_prueba to crm_app` y `grant select on table " +
        "datos_de_prueba.marca to crm_app`. Si es el despliegue de producción, además poné NODE_ENV=production.",
    );
  }
  if (lectura.entornos.includes("produccion")) {
    throw new MarcaNoAdmitida(
      "otro-entorno",
      "la base está marcada como entorno=produccion y NODE_ENV no es production. No se migró ni se escribió nada. Si es " +
        "el despliegue de producción, poné NODE_ENV=production; si no, revisá la conexión (DATABASE_URL_WORKER o, si " +
        "falta, DATABASE_URL).",
    );
  }
}
