// Lo que se puede guardar de un error fuera del log (T1-512; REQ-PLA-003 y REQ-PLA-011). El mensaje, el detalle y hasta
// el `name` de un error pueden citar un valor de la base o nombrar a una persona (Ley 25.326, art. 4), y de la auditoría
// no se puede sacar (contrato 24.3.3). Acá salen solo la clase, que está escrita en el código, y un código de un
// vocabulario cerrado; nunca un texto del error, aunque parezca un código.
import { NOTFOUND } from "node:dns";
import { getSystemErrorMap } from "node:util";
import { ErrorDeDominio } from "@crm/nucleo";

/** Lo que dice, fuera del log, dónde está el resto. */
export const DONDE_QUEDO_EL_MENSAJE = "El mensaje del error quedó en el log del worker";

/** `ECONNREFUSED`, `ENOSPC` y los demás del sistema, más el de un nombre que no resuelve. */
const CODIGOS_DEL_SISTEMA = new Set([...[...getSystemErrorMap().values()].map(([nombre]) => nombre), NOTFOUND]);
const CODIGO_DE_NODE = /^ERR_[A-Z0-9_]{1,60}$/;
const SQLSTATE = /^[0-9A-Z]{5}$/;
const NOMBRE_DE_CLASE = /^[A-Za-z_$][\w$]{0,79}$/;

/** La clase del objeto, de su prototipo: ni `name` ni un `constructor` propio, que se pueden escribir con cualquier texto. */
function claseDe(error: object): string {
  const nombre: unknown = Object.getPrototypeOf(error)?.constructor?.name;
  return typeof nombre === "string" && NOMBRE_DE_CLASE.test(nombre) ? nombre : "object";
}

function codigoConocido(error: object, clase: string): string | undefined {
  if (error instanceof ErrorDeDominio) return error.codigo;
  const { code, $metadata } = error as { code?: unknown; $metadata?: { httpStatusCode?: unknown } };
  if (typeof code === "string") {
    // El error de `pg`: su código es siempre el SQLSTATE.
    if (clase === "DatabaseError" && SQLSTATE.test(code)) return code;
    if (CODIGOS_DEL_SISTEMA.has(code) || CODIGO_DE_NODE.test(code)) return code;
  }
  // El cliente S3 da casi todos sus errores con la misma clase: el estado HTTP dice cuál fue.
  const estado = $metadata?.httpStatusCode;
  return Number.isInteger(estado) ? `HTTP ${estado}` : undefined;
}

/** La clase del error y, si lo tiene, su código: `DatabaseError 23505`, `Error ECONNREFUSED`. Sin nada del mensaje. */
export function codigoDelError(error: unknown): string {
  if (error === null) return "null";
  if (typeof error !== "object") return typeof error;
  const clase = claseDe(error);
  const codigo = codigoConocido(error, clase);
  return codigo ? `${clase} ${codigo}` : clase;
}
