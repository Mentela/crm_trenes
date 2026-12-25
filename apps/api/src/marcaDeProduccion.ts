// En producción la API arranca solo sobre una base marcada como de producción (T1-385): una base con datos de prueba
// tiene accidentes ficticios en la auditoría que leen la CNRT y la AC (técnico 9.1.4, REQ-PLA-003), y sin la marca el
// comando que los carga no distingue una base de producción sin migrar de una local.
//
// La marca es la tabla que define apps/datos-de-prueba/src/base.ts. La consulta se escribe acá porque ningún proceso
// depende de ese paquete (lo prohíbe su paquete.test.ts). Se lee con la credencial de la aplicación (crm_app), en una
// conexión aparte y con tope en cada paso (T1-450): una tabla bloqueada o una base que no contesta no dejan el arranque
// esperando. Los topes son los del worker (apps/worker/src/marcaDeProduccion.ts, T1-386), que no se puede importar.
//
// A diferencia de la configuración del STC (ADR 0019), que se corrige desde la propia API y por eso no impide arrancar,
// la marca es del despliegue: sin ella no se arranca.
import { crearDb, crearPool, enTransaccion, sql } from "@crm/db";

/** Tope de la consulta en la base (una tabla bloqueada). */
const CONSULTA_MS = 3000;
/** Topes del lado de la API, para una base que no contesta: el de conectarse y el de cada consulta. */
const SIN_RESPUESTA_MS = 5000;

const COMO_SE_CREA =
  "La crea el administrador de la base antes de la primera migración, y da a crm_app los permisos para leerla " +
  "(USAGE del esquema datos_de_prueba y SELECT de la tabla): el SQL está en apps/api/README.md.";

/** La base no está marcada como de producción, o crm_app no puede leer la marca: la API de producción no arranca. */
export class BaseSinMarcaDeProduccion extends Error {
  constructor(motivo: string) {
    super(`La API no arranca en producción: ${motivo}`);
    this.name = "BaseSinMarcaDeProduccion";
  }
}

/** La base es de producción y la API no arrancó en modo producción: no arranca, y no migra. */
export class BaseDeProduccionFueraDeProduccion extends Error {
  constructor() {
    super(
      "La API no arranca: la base está marcada como entorno=produccion y NODE_ENV no es production. No se migró ni se " +
        "escribió nada. Si es el despliegue de producción, poné NODE_ENV=production; si no, revisá DATABASE_URL.",
    );
    this.name = "BaseDeProduccionFueraDeProduccion";
  }
}

/** Fuera de producción, la marca está y crm_app no la puede leer: podría ser la de producción. No arranca ni migra. */
export class MarcaIlegibleFueraDeProduccion extends Error {
  constructor() {
    super(
      "La API no arranca: crm_app no tiene permiso para leer la marca datos_de_prueba.marca, y la base podría ser la de " +
        "producción. No se migró ni se escribió nada. Revisá primero DATABASE_URL. Faltan permisos (USAGE del esquema " +
        "datos_de_prueba y SELECT de la tabla). Si es una base con datos de prueba, repetí la carga con la misma semilla " +
        "(apps/datos-de-prueba/README.md): se los da a crm_app. Si la marca es de otro dueño, los da él: " +
        "`grant usage on schema datos_de_prueba to crm_app` y `grant select on table datos_de_prueba.marca to crm_app`. " +
        "Si es el despliegue de producción, además poné NODE_ENV=production.",
    );
    this.name = "MarcaIlegibleFueraDeProduccion";
  }
}

/**
 * No se pudo leer la marca, en cualquier modo: la base no contestó, rechazó la conexión o no terminó la consulta. No
 * dice nada de la marca, así que no manda a crearla.
 */
export class MarcaSinRespuesta extends Error {
  constructor(detalle: string) {
    // Sin el error original como `cause`: iría entero al log, con lo que traiga de la conexión.
    super(
      `La API no arranca: no se pudo leer la marca datos_de_prueba.marca (${detalle}). No quiere decir que la marca ` +
        "falte: no la crees ni la cambies por este error. Revisá que la base responda, que nadie tenga bloqueada la " +
        "tabla y la conexión (DATABASE_URL).",
    );
    this.name = "MarcaSinRespuesta";
  }
}

/**
 * Qué decir de un error de `pg` sin código. Nunca su mensaje, que puede traer datos de la conexión. Los topes no tienen
 * código y nombran «timeout»; tampoco lo tienen una URL sin contraseña o un servidor sin el SSL que pide la URL, que
 * contestan enseguida: decir ahí que la base no respondió mandaría a buscar un bloqueo que no existe.
 */
function detalleSinCodigo(error: unknown): string {
  return error instanceof Error && /timeout/i.test(error.message)
    ? "sin respuesta a tiempo"
    : "la conexión falló sin dar un código; puede ser la contraseña o el SSL";
}

type Lectura = { entornos: string[] } | { sinTabla: true } | { sinPermiso: true };

/** Lanza `MarcaSinRespuesta` si la lectura falla por algo que no dice nada de la marca. Solo lee. */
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
    throw new MarcaSinRespuesta(typeof code === "string" ? code : detalleSinCodigo(error));
  } finally {
    await pool.end();
  }
}

/**
 * Fuera de producción: lanza `BaseDeProduccionFueraDeProduccion` si la marca dice `produccion`. Con NODE_ENV ausente o
 * mal escrito, la API migraría la base de producción y atendería con la configuración de desarrollo. Solo lee.
 *
 * Sin la marca, o vacía, sigue. Si está y crm_app no la puede leer, lanza `MarcaIlegibleFueraDeProduccion` (T1-403):
 * la carga de datos de prueba da los permisos (T1-402), así que una marca ilegible puede ser la de producción creada
 * sin ellos.
 */
export async function rechazarBaseDeProduccion(databaseUrl: string): Promise<void> {
  const lectura = await leerMarca(databaseUrl);
  if ("sinTabla" in lectura) return;
  if ("sinPermiso" in lectura) throw new MarcaIlegibleFueraDeProduccion();
  if (lectura.entornos.includes("produccion")) throw new BaseDeProduccionFueraDeProduccion();
}

/** Lanza `BaseSinMarcaDeProduccion` si la marca no está, no dice `produccion` o crm_app no la puede leer. Solo lee. */
export async function exigirMarcaDeProduccion(databaseUrl: string): Promise<void> {
  const lectura = await leerMarca(databaseUrl);
  if ("sinTabla" in lectura) {
    throw new BaseSinMarcaDeProduccion(
      "la base no tiene la marca datos_de_prueba.marca. Antes de crearla, revisá DATABASE_URL y que la base sea la de " +
        `producción: podría tener datos de prueba. ${COMO_SE_CREA}`,
    );
  }
  if ("sinPermiso" in lectura) {
    // Una base cargada con datos de prueba antes de T1-402 tiene la marca sin permisos para crm_app: el caso peligroso.
    throw new BaseSinMarcaDeProduccion(
      "crm_app no tiene permiso para leer la marca datos_de_prueba.marca. Puede ser una base con datos de prueba: " +
        "revisá primero DATABASE_URL y, como administrador, el valor de entorno. Si dice pruebas, no cambies la marca " +
        "ni le des permisos: usá otra base. Si dice produccion, dale a crm_app USAGE del esquema datos_de_prueba y " +
        "SELECT de la tabla: el SQL está en apps/api/README.md.",
    );
  }
  const { entornos } = lectura;
  if (!entornos.length) {
    throw new BaseSinMarcaDeProduccion(`la marca datos_de_prueba.marca está vacía. ${COMO_SE_CREA}`);
  }
  if (entornos.length > 1 || entornos[0] !== "produccion") {
    throw new BaseSinMarcaDeProduccion(
      `la base está marcada como entorno=${entornos.join(", ")}, no como entorno=produccion. ` +
        "No cambies la marca de una base con datos de prueba: revisá DATABASE_URL o usá otra base.",
    );
  }
}
