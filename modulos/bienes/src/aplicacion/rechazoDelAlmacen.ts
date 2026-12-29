// Lo que el almacén rechaza por un solo PDF: por la clave o la versión que guarda su fila (T1-372; REQ-BIE-006 y
// REQ-BIE-007; contrato 5.4.2, 9.6.7 y 34.3). La clave se valida al cargar y la versión la da el almacén, así que una que
// no acepta viene de una fila reescrita: si cortara la verificación, reescribir una fila taparía lo de las demás.
//
// Un 400 también puede venir de la configuración (una credencial vencida, otra región). Por eso acá solo se nombra lo que
// se sabe que es por la clave o por la versión, y quien llama lo da por bueno recién si el almacén respondió otra cosa
// sobre la misma clave: su historial.

/** Largo máximo de un id de versión de S3, en bytes de UTF-8 (el mismo tope que las fotos, migración 0008). */
export const BYTES_DE_UNA_VERSION = 1024;

/** Un segmento «.» o «..»: ningún almacén da un id así, y MinIO rechaza el pedido entero. */
const CON_PUNTOS = /(?:^|[\\/])\.{1,2}(?:[\\/]|$)/;

/** Si ese id de versión no lo pudo dar el almacén, por su largo o por su forma: no hace falta pedirlo. */
export const esVersionImposible = (version: string): boolean =>
  Buffer.byteLength(version) > BYTES_DE_UNA_VERSION || CON_PUNTOS.test(version);

/** Por qué el almacén rechazó el pedido de un PDF. */
export type Rechazo =
  | "clave-rechazada"
  | "version-imposible"
  /** La versión es la de una marca de borrado: S3 contesta 405 a quien la quiere leer. */
  | "version-de-una-marca-de-borrado"
  /** El objeto está archivado (Glacier, por ejemplo) y S3 no lo entrega hasta que se restaure: no es una alteración. */
  | "archivo-en-frio"
  /** Un 400 con otro código: no dice qué no aceptó, así que tampoco prueba una alteración. */
  | "pedido-rechazado";

/** Los de MinIO y los de AWS. La clave ya pasó por `validarClaveComun`: lo que tiene «..» es la versión. */
const POR_CODIGO: Readonly<Record<string, Rechazo>> = {
  XMinioInvalidObjectName: "clave-rechazada",
  KeyTooLongError: "clave-rechazada",
  XMinioInvalidResourceName: "version-imposible",
};

/**
 * Qué rechazó el almacén, o `null` si el error no es de este pedido. Uno que el cliente S3 reintentó (`RequestTimeout`
 * también es un 400) es una falla del almacén, no un rechazo.
 */
export function rechazoDe(error: unknown): Rechazo | null {
  if (!(error instanceof Error)) return null;
  const { httpStatusCode: estado, attempts: intentos } =
    (error as { $metadata?: { httpStatusCode?: unknown; attempts?: unknown } }).$metadata ?? {};
  if (typeof intentos === "number" && intentos > 1) return null;
  if (estado === 405 && error.name === "MethodNotAllowed") return "version-de-una-marca-de-borrado";
  // De los 403, solo este y `AccessDenied` son de un objeto (S3, `GetObject`); los de la credencial o la firma, no.
  if (estado === 403 && error.name === "InvalidObjectState") return "archivo-en-frio";
  if (estado !== 400) return null;
  return Object.hasOwn(POR_CODIGO, error.name) ? (POR_CODIGO[error.name] ?? null) : "pedido-rechazado";
}
