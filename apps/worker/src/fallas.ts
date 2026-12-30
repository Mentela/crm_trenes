// Una falla del worker, partida en dos (T1-540 y T1-582; REQ-PLA-003 y REQ-PLA-011). El mensaje de un error puede citar el
// dato de una persona (Ley 25.326, arts. 4 y 9), y no va a ningún lado: a la cola de pg-boss, que guarda en la base todo lo
// que se le lanza, van la clase y el código; al log, el resumen del núcleo, que dice además dónde falló. De un error del
// almacén se agregan su código, el estado HTTP y el número del pedido.
import { codigoSeguro } from "@crm/eventos/fallas";
import { type ResumenDelError, resumenDelError } from "@crm/nucleo/errores-en-registros";
import { codigoDeConexion } from "./codigosDeConexion.ts";
import type { Log } from "./log.ts";

/** Lo que dice, fuera del log, qué se puede encontrar en él. */
export const QUE_QUEDO_EN_EL_LOG = "En el log del worker quedó dónde falló, sin el mensaje del error";

/** Lo que pg-boss guarda de un intento que falló: sin el error original ni como `cause`, que también se guardaría. */
export class TrabajoFallido extends Error {
  constructor(trabajo: string, error: unknown) {
    super(`falló ${trabajo}: ${codigoSeguro(error)}. ${QUE_QUEDO_EN_EL_LOG}`);
    this.name = "TrabajoFallido";
  }
}

/** Lo que queda de una respuesta del almacén. Lo pone quien contesta: cada dato va solo si tiene la forma de uno. */
export type RespuestaDelAlmacen = { codigo?: string; estado?: number; pedido?: string };
export type FallaParaElLog = ResumenDelError & { almacen?: RespuestaDelAlmacen[] };

/** `AccessDenied`, `XAmzContentSHA256Mismatch`: palabras con mayúscula. Una clave de acceso no lo es (como T1-558). */
const CODIGO_DEL_ALMACEN = /^(?=.*[a-z])(?:S3|[A-Z])(?:[A-Za-z.]|SHA256){1,63}$/;
/** 16 letras o números, o un UUID. Una clave de acceso de AWS tiene 20. */
const PEDIDO = /^(?:[0-9A-Z]{16}|[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})$/;
/** Entre el error, sus causas y los de un `AggregateError`. */
const MAXIMO_DE_ERRORES = 20;

const conForma = (valor: unknown, forma: RegExp) =>
  typeof valor === "string" && forma.test(valor) ? valor : undefined;

function respuestaDe(error: object): RespuestaDelAlmacen | undefined {
  const { name, code, $metadata } = error as { name?: unknown; code?: unknown; $metadata?: unknown };
  // El cliente S3 lo agrega a todos sus errores, también a los de la red.
  if (typeof $metadata !== "object" || $metadata === null) return undefined;
  const { httpStatusCode: estado, requestId } = $metadata as { httpStatusCode?: unknown; requestId?: unknown };
  const codigo = codigoDeConexion(code) ?? conForma(name, CODIGO_DEL_ALMACEN);
  const pedido = conForma(requestId, PEDIDO);
  return {
    ...(codigo ? { codigo } : {}),
    ...(typeof estado === "number" && Number.isInteger(estado) ? { estado } : {}),
    ...(pedido ? { pedido } : {}),
  };
}

/** Las del error, sus causas y los de un `AggregateError`. Si algo no se puede leer, quedan las anteriores. */
function respuestasDelAlmacen(error: unknown): RespuestaDelAlmacen[] {
  const respuestas: RespuestaDelAlmacen[] = [];
  const porMirar = new Set<unknown>([error]);
  try {
    for (const actual of porMirar) {
      if (typeof actual !== "object" || actual === null) continue;
      const respuesta = respuestaDe(actual);
      if (respuesta) respuestas.push(respuesta);
      const { cause, errors } = actual as { cause?: unknown; errors?: unknown };
      for (const otro of [cause, ...(Array.isArray(errors) ? errors.slice(0, MAXIMO_DE_ERRORES) : [])]) {
        if (porMirar.size < MAXIMO_DE_ERRORES) porMirar.add(otro);
      }
    }
  } catch {
    // Leer una propiedad puede lanzar otro error, que también podría citar un dato.
  }
  return respuestas;
}

/**
 * El resumen del núcleo no conoce los códigos de un certificado rechazado: se agregan a cada error que quedó sin código.
 * Si algo no se puede leer, o el núcleo dejó afuera alguno de una lista, ese queda como está.
 */
function conSuCodigo(resumen: ResumenDelError, error: unknown): ResumenDelError {
  try {
    const { code, cause, errors } = error as { code?: unknown; cause?: unknown; errors?: unknown };
    const codigo = resumen.codigo ?? codigoDeConexion(code);
    const { causa, errores } = resumen;
    const enOrden = Array.isArray(errors) && errors.length === errores?.length;
    return {
      ...resumen,
      ...(codigo ? { codigo } : {}),
      ...(causa ? { causa: conSuCodigo(causa, cause) } : {}),
      ...(errores && enOrden ? { errores: errores.map((uno, i) => conSuCodigo(uno, errors[i])) } : {}),
    };
  } catch {
    return resumen;
  }
}

/** Lo que puede ir al log de cualquier cosa lanzada, para la clave `falla`. Nunca lanza otro error. */
export function paraElLog(error: unknown): FallaParaElLog {
  const almacen = respuestasDelAlmacen(error);
  return { ...conSuCodigo(resumenDelError(error), error), ...(almacen.length ? { almacen } : {}) };
}

/** La consola también es una salida del proceso: si el log falla, va por ahí lo mismo que iba al log. */
export function porLaConsola(objeto: object, texto: string, delLog: unknown): void {
  try {
    console.error(`Worker: ${texto}`, JSON.stringify({ ...objeto, falloDelLog: paraElLog(delLog) }));
  } catch {
    // Tampoco hay consola: no queda dónde avisar, y pg-boss igual guarda la clase y el código.
  }
}

/** Una línea de error. Nunca lanza: si el log falla, sale por la consola. */
export function escribir(log: Log, objeto: object, texto: string): void {
  try {
    log.error(objeto, texto);
  } catch (delLog) {
    porLaConsola(objeto, texto, delLog);
  }
}

/** Deja en el log el resumen de un error. Nunca lanza. */
export function escribirFalla(log: Log, error: unknown, campos: Record<string, unknown>, texto: string): void {
  escribir(log, { falla: paraElLog(error), ...campos }, texto);
}

/**
 * Lo mismo, con la cola y el id del trabajo. Sus datos no van: con el id se los encuentra en la cola, y ahí puede haber un
 * texto escrito por una persona. El mantenimiento de un proceso no tiene un trabajo.
 */
export function dejarEnElLog(
  log: Log,
  { cola, id }: { cola: string; id?: string },
  error: unknown,
  campos: Record<string, unknown>,
  texto: string,
): void {
  escribirFalla(log, error, { cola, ...(id ? { trabajoId: id } : {}), ...campos }, texto);
}

/** El núcleo reconoce por este nombre de clase a los errores de `pg`. */
class DatabaseError extends Error {}

/**
 * Un error que avisa pg-boss con su evento `error`. A los de sus colas los copia en un objeto común, con el mensaje, el
 * `detail` y la cola, y así se pierde la clase, que hace falta para reconocer el código y la tabla. El `severity` lo tienen
 * solo los de PostgreSQL.
 */
export function fallaDePgBoss(error: unknown): { falla: FallaParaElLog; cola?: string } {
  const { queue, severity } = (error ?? {}) as { queue?: unknown; severity?: unknown };
  const deLaBase = !(error instanceof Error) && typeof severity === "string";
  return {
    falla: paraElLog(deLaBase ? Object.assign(new DatabaseError(), error) : error),
    ...(typeof queue === "string" ? { cola: queue } : {}),
  };
}

/**
 * Los dos avisos que el despachador de eventos arma y manda como un `Error`: no son la falla de nadie, y lo que hay que
 * saber está solo en su texto. Es fijo, con el id de la suscripción, el tipo del evento o el estado de la marca de la base.
 * Se reconocen enteros, de punta a punta: el mensaje de cualquier otro error no pasa.
 */
const AVISOS_DEL_DESPACHADOR = [
  /^La suscripción [\w-]{1,64} pide [a-z0-9.-]{1,200}: un evento de ese tipo se guardó sin estar declarado externo y no sale$/,
  /^Los webhooks no se envían: la (?:marca de la )?base [a-z0-9A-Zóáéíúñ=() ]{1,200}\. (?:Las entregas quedan retenidas y salen cuando la marca vuelva a decir produccion|Las entregas quedan no realizadas y no salen después; este proceso no envía más hasta reiniciarlo)$/,
];

export function avisoDelDespachador(error: unknown): string | undefined {
  try {
    const { message } = error as Error;
    return AVISOS_DEL_DESPACHADOR.some((forma) => forma.test(message)) ? message : undefined;
  } catch {
    return undefined;
  }
}
