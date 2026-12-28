// Una falla del worker, partida en dos (T1-540; REQ-PLA-003 y REQ-PLA-011). pg-boss guarda en la base todo lo que se le
// lanza, con sus propiedades, y el mensaje de un error puede citar el dato de una persona (Ley 25.326, art. 4): a la cola
// van solo la clase y el código, y el error va al log, sin lo que contestó un sistema externo. Es el filtro del
// despachador de eventos (`@crm/eventos/fallas`, T1-541 y T1-549) más lo propio del almacén.
import { codigoSeguro, registrarFalla, sinBytes } from "@crm/eventos/fallas";
import { stdSerializers } from "pino";
import type { Log } from "./log.ts";

/** Lo que dice, fuera del log, dónde está el resto. */
export const DONDE_QUEDO_EL_MENSAJE = "El mensaje del error quedó en el log del worker";

/** Lo que pg-boss guarda de un intento que falló: sin el error original ni como `cause`, que también se guardaría. */
export class TrabajoFallido extends Error {
  constructor(trabajo: string, error: unknown) {
    super(`falló ${trabajo}: ${codigoSeguro(error)}. ${DONDE_QUEDO_EL_MENSAJE}`);
    this.name = "TrabajoFallido";
  }
}

const ILEGIBLE = "error ilegible";
const CODIGO_DEL_ALMACEN = /^[A-Za-z][A-Za-z0-9.]{0,63}$/;

/** Un error con las mismas propiedades y otras encima. El original no se toca. */
function copiaCon(error: Error, cambios: Record<string, unknown>): Error {
  const copia = Object.create(Object.getPrototypeOf(error), Object.getOwnPropertyDescriptors(error));
  for (const [clave, value] of Object.entries({ stack: error.stack, ...cambios })) {
    Object.defineProperty(copia, clave, { value, enumerable: false, configurable: true, writable: true });
  }
  return copia;
}

/**
 * El cliente S3 copia en su error todos los campos de la respuesta. Si la firma no coincide vienen el identificador de
 * la clave de acceso, la clave del objeto y lo que se firmó, y un permiso negado los nombra en el mensaje. Quedan la
 * clase, el código de S3, el estado HTTP y el id del pedido, que alcanzan para saber qué pasó.
 */
function resumenDelAlmacen(error: Error): Error {
  const { name, $metadata, $fault } = error as Error & { $metadata?: { httpStatusCode?: unknown }; $fault?: unknown };
  const codigo = CODIGO_DEL_ALMACEN.test(name) ? name : "sin código";
  const message = `El almacén contestó ${codigo} (HTTP ${Number($metadata?.httpStatusCode)})`;
  const pasos = (error.stack ?? "").split("\n").filter((linea) => /^ {4}at /.test(linea));
  const resumen = Object.create(Object.getPrototypeOf(error));
  Object.defineProperties(resumen, {
    message: { value: message },
    stack: { value: [`${codigo}: ${message}`, ...pasos].join("\n") },
  });
  return Object.assign(resumen, { name: codigo, $fault, $metadata });
}

/** El mismo error, con cada error del almacén resumido: él, sus causas y los de un `AggregateError`. */
function sinLaRespuestaDelAlmacen(error: unknown, camino: readonly unknown[] = []): unknown {
  if (!(error instanceof Error) || camino.includes(error)) return error;
  if ("$fault" in error && "$metadata" in error) return resumenDelAlmacen(error);
  const seguir = (otro: unknown) => sinLaRespuestaDelAlmacen(otro, [...camino, error]);
  const cambios: Record<string, unknown> = {};
  const cause = seguir(error.cause);
  if (cause !== error.cause) cambios.cause = cause;
  const { errors } = error as { errors?: unknown };
  if (Array.isArray(errors)) {
    const limpios = errors.map(seguir);
    if (limpios.some((limpio, i) => limpio !== errors[i])) cambios.errors = limpios;
  }
  return Object.keys(cambios).length ? copiaCon(error, cambios) : error;
}

/** El error como puede ir al log: sin los bytes de la red ni lo que contestó el almacén. Nunca lanza otro. */
export function paraElLog(error: unknown): unknown {
  try {
    return sinLaRespuestaDelAlmacen(sinBytes(error));
  } catch {
    return ILEGIBLE;
  }
}

/**
 * Deja en el log un error que no corta a quien llama, o que va a llegar a pg-boss sin su mensaje. Nunca lanza: si el log
 * falla, el error sale por la consola. `causas` va aparte porque pino no copia las propiedades de una causa, como el
 * `detail` de PostgreSQL. Los datos del trabajo no van: con su id se los encuentra en la cola, y ahí puede haber un texto
 * escrito por una persona.
 */
export function dejarEnElLog(
  log: Log,
  trabajo: { cola: string; id: string },
  error: unknown,
  campos: Record<string, unknown>,
  texto: string,
): void {
  registrarFalla(
    (falla) => {
      const [err, ...causas] = (falla as AggregateError).errors;
      log.error({ err, ...(causas.length ? { causas: causas.map(stdSerializers.err) } : {}), ...campos }, texto);
    },
    { ...trabajo, datos: {} },
    paraElLog(error),
    "Worker",
  );
}
