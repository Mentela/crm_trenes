// Los códigos de un pedido que falla antes de tener una respuesta entera: el del almacén o el de un webhook (T1-582;
// REQ-PLA-003; Ley 25.326, arts. 4 y 9). Con un certificado rechazado el código es lo único que dice qué pasó. Es una lista
// de lo que queda: `code` se puede escribir con cualquier texto. La misma que `modulos/bienes/src/aplicacion/errorDelAlmacen.ts`
// (T1-557), copiada porque el worker no importa de un módulo por dentro: un cambio va en las dos.
import { NOTFOUND } from "node:dns";
import { getSystemErrorMap } from "node:util";

const FORMAS = [
  // Los de Node y los de su lector de HTTP.
  /^(?:ERR|HPE|UND_ERR)_(?:[A-Z_]|HTTP2){1,60}$/,
  // Los de OpenSSL que nombran una versión. La barra la escribe OpenSSL 3.5: «ssl/tls alert handshake failure».
  /^ERR_SSL_(?:SSL\/TLS|SSL3|SSLV3|TLSV1|TLSV13|X509)_[A-Z_]{1,60}$/,
  // Los de un cuerpo comprimido con Brotli, que numera algunos con 1 o 2, y con Zstandard.
  /^ERR__ERROR_[A-Z_]{1,60}_[12]$/,
  /^ZSTD_error_[A-Za-z_]{1,60}$/,
];

/**
 * «X509 certificate error codes» de la documentación de `tls` de Node 24. Es una lista cerrada porque no tienen un prefijo
 * que los distinga de un dato. El último no está ahí: es el que pone Node con otro motivo, como una clave débil.
 */
const DE_CERTIFICADO = [
  "UNABLE_TO_GET_ISSUER_CERT",
  "UNABLE_TO_GET_CRL",
  "UNABLE_TO_DECRYPT_CERT_SIGNATURE",
  "UNABLE_TO_DECRYPT_CRL_SIGNATURE",
  "UNABLE_TO_DECODE_ISSUER_PUBLIC_KEY",
  "CERT_SIGNATURE_FAILURE",
  "CRL_SIGNATURE_FAILURE",
  "CERT_NOT_YET_VALID",
  "CERT_HAS_EXPIRED",
  "CRL_NOT_YET_VALID",
  "CRL_HAS_EXPIRED",
  "ERROR_IN_CERT_NOT_BEFORE_FIELD",
  "ERROR_IN_CERT_NOT_AFTER_FIELD",
  "ERROR_IN_CRL_LAST_UPDATE_FIELD",
  "ERROR_IN_CRL_NEXT_UPDATE_FIELD",
  "OUT_OF_MEM",
  "DEPTH_ZERO_SELF_SIGNED_CERT",
  "SELF_SIGNED_CERT_IN_CHAIN",
  "UNABLE_TO_GET_ISSUER_CERT_LOCALLY",
  "UNABLE_TO_VERIFY_LEAF_SIGNATURE",
  "CERT_CHAIN_TOO_LONG",
  "CERT_REVOKED",
  "INVALID_CA",
  "PATH_LENGTH_EXCEEDED",
  "INVALID_PURPOSE",
  "CERT_UNTRUSTED",
  "CERT_REJECTED",
  "HOSTNAME_MISMATCH",
  "UNSPECIFIED",
];
/** Los de `zlib.codes` que son una falla. */
const DE_ZLIB = [
  "Z_NEED_DICT",
  "Z_ERRNO",
  "Z_STREAM_ERROR",
  "Z_DATA_ERROR",
  "Z_MEM_ERROR",
  "Z_BUF_ERROR",
  "Z_VERSION_ERROR",
];
const ENTEROS = new Set([
  ...[...getSystemErrorMap().values()].map(([nombre]) => nombre),
  NOTFOUND,
  ...DE_CERTIFICADO,
  ...DE_ZLIB,
]);

/** El mismo `code` si es uno de estos; si no, nada. */
export function codigoDeConexion(code: unknown): string | undefined {
  if (typeof code !== "string") return undefined;
  return ENTEROS.has(code) || FORMAS.some((forma) => forma.test(code)) ? code : undefined;
}
