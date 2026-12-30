// Lo que puede salir de un error del almacén o de la base hacia el log u otro error (T1-558; REQ-PLA-003; Ley 25.326,
// arts. 4 y 9). El cliente S3 copia en su error todo lo que contestó el almacén: un permiso negado nombra a su usuario, y
// si la firma no coincide vienen la clave de acceso, la del objeto y lo que se firmó. Es una lista de lo que queda, no de
// lo que se saca: el código, el estado HTTP y el id del pedido. También los pone quien contesta, así que cada uno queda
// solo si tiene la forma de uno. La clave del objeto la agrega el módulo. De un error de la base, que puede citar el valor
// que lo causó, quedan la clase y el código. Las formas y las listas son las de `modulos/bienes` (T1-557), copiadas porque
// un módulo no importa a otro: si cambia una, cambian las dos.
import { NOTFOUND } from "node:dns";
import { getSystemErrorMap } from "node:util";
import { type Almacen, esErrorDeVersionesExcedidas } from "@crm/archivos";
import { ErrorDeDominio } from "@crm/nucleo";
import { codigoDelError } from "@crm/nucleo/errores-en-registros";

/** `AccessDenied`, `XAmzContentSHA256Mismatch`, `TypeError`: palabras con mayúscula. Una clave de acceso no lo es. */
const NOMBRE = /^(?=.*[a-z])(?:S3|[A-Z])(?:[A-Za-z.]|SHA256){1,63}$/;
/** El que pone el cliente S3 cuando la respuesta no trae cuerpo: el estado, como texto. */
const ESTADO_COMO_NOMBRE = /^[1-5]\d\d$/;
/** Los de Node y los de su lector de HTTP. */
const CODIGO_DE_NODE = /^(?:ERR|HPE|UND_ERR)_(?:[A-Z_]|HTTP2){1,60}$/;
/**
 * Los de OpenSSL que Node arma con su texto y nombran una versión. Las cifras son solo las de esos nombres. La barra
 * no es un error: OpenSSL 3.5 escribe «ssl/tls alert handshake failure», y Node solo cambia los espacios.
 */
const CODIGO_DE_OPENSSL = /^ERR_SSL_(?:SSL\/TLS|SSL3|SSLV3|TLSV1|TLSV13|X509)_[A-Z_]{1,60}$/;
/** Los de un cuerpo comprimido de otra forma: Brotli, que numera algunos con 1 o 2, y Zstandard. */
const CODIGOS_DE_COMPRESION = [/^ERR__ERROR_[A-Z_]{1,60}_[12]$/, /^ZSTD_error_[A-Za-z_]{1,60}$/];
/**
 * Los de un certificado que no se acepta: «X509 certificate error codes» de la documentación de `tls` de Node 24, que
 * son los de `X509Pointer::ErrorCode` (`deps/ncrypto/ncrypto.cc`). Es una lista cerrada porque no tienen un prefijo que
 * los distinga de un dato. El último no está en la documentación: es lo que pone Node con cualquier otro motivo, como
 * una clave débil.
 */
const CODIGOS_DE_CERTIFICADO = [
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
/** Los de un cuerpo comprimido con gzip o deflate que `fetch` no puede abrir: los de `zlib.codes` que son una falla. */
const CODIGOS_DE_ZLIB = [
  "Z_NEED_DICT",
  "Z_ERRNO",
  "Z_STREAM_ERROR",
  "Z_DATA_ERROR",
  "Z_MEM_ERROR",
  "Z_BUF_ERROR",
  "Z_VERSION_ERROR",
];
/** Los que se reconocen enteros, uno por uno. */
const CODIGOS_DEL_PROCESO = new Set([
  ...[...getSystemErrorMap().values()].map(([nombre]) => nombre),
  NOTFOUND,
  ...CODIGOS_DE_CERTIFICADO,
  ...CODIGOS_DE_ZLIB,
]);
/** 16 letras o números en S3 y en MinIO, o un UUID. Una clave de acceso de AWS tiene 20. */
const PEDIDO = /^(?:[0-9A-Z]{16}|[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})$/;

/** Cuántos errores se miran entre las causas y los de un `AggregateError`. */
const MAXIMO_DE_ERRORES = 20;

export type DetalleDelError = { codigo: string | null; estado: number | null; pedido: string | null };

const NADA: DetalleDelError = { codigo: null, estado: null, pedido: null };

const conForma = (valor: unknown, ...formas: RegExp[]): string | null =>
  typeof valor === "string" && formas.some((forma) => forma.test(valor)) ? valor : null;

function detalleDe(error: Error): DetalleDelError & { deRed: boolean } {
  // Los dos códigos propios: el de un `ErrorDeDominio` y el de demasiadas versiones están escritos en el código.
  if (error instanceof ErrorDeDominio || esErrorDeVersionesExcedidas(error)) {
    return { ...NADA, codigo: error.codigo, deRed: false };
  }
  const { code, name, $metadata } = error as Error & {
    code?: unknown;
    $metadata?: { httpStatusCode?: unknown; requestId?: unknown };
  };
  const deRed =
    typeof code === "string" && CODIGOS_DEL_PROCESO.has(code)
      ? code
      : conForma(code, CODIGO_DE_NODE, CODIGO_DE_OPENSSL, ...CODIGOS_DE_COMPRESION);
  const estado = $metadata?.httpStatusCode;
  return {
    codigo: deRed ?? conForma(name, NOMBRE, ESTADO_COMO_NOMBRE),
    estado: typeof estado === "number" && Number.isInteger(estado) && estado >= 100 && estado <= 599 ? estado : null,
    pedido: conForma($metadata?.requestId, PEDIDO),
    deRed: deRed !== null,
  };
}

/**
 * Lo que queda de un error del almacén, para el log. Si el que llegó envuelve a otro (una causa, un `AggregateError`), es
 * el del primero que dice algo de la respuesta o de la red; si ninguno lo dice, el del que llegó. Nunca lanza otro.
 */
export function detalleDelError(error: unknown): DetalleDelError {
  try {
    const porMirar = new Set<unknown>([error]);
    let primero: DetalleDelError | null = null;
    for (const actual of porMirar) {
      if (!(actual instanceof Error)) continue;
      const { deRed, ...detalle } = detalleDe(actual);
      if (deRed || detalle.estado !== null || detalle.pedido !== null) return detalle;
      primero ??= detalle;
      const { errors } = actual as { errors?: unknown };
      for (const otro of [actual.cause, ...(Array.isArray(errors) ? errors.slice(0, MAXIMO_DE_ERRORES) : [])]) {
        if (porMirar.size < MAXIMO_DE_ERRORES) porMirar.add(otro);
      }
    }
    return primero ?? NADA;
  } catch {
    return NADA;
  }
}

/**
 * El error del almacén que sale del módulo hacia el log de la API: sin el original, que se
 * escribiría entero. `clave`: la del objeto que se pidió, la que conoce el módulo.
 */
export class ErrorDelAlmacen extends Error {
  override name = "ErrorDelAlmacen";
  constructor(error: unknown, clave: string) {
    const detalle = detalleDelError(error);
    super(`El almacén falló: ${detalle.codigo ?? "sin código"}${detalle.estado ? ` (HTTP ${detalle.estado})` : ""}`);
    Object.assign(this, detalle, { clave });
  }
}

/** Las subidas que fallaron y todavía no tienen su aviso, por el error que sale del módulo. */
const subidasFallidas = new WeakMap<object, { clave: string; error: DetalleDelError }>();

/** Si `error` es el de una subida que falló: la clave del objeto y lo que queda de la causa, para el aviso (T1-558). */
export const subidaFallida = (error: unknown) =>
  typeof error === "object" && error !== null ? subidasFallidas.get(error) : undefined;

/**
 * El almacén como lo usan las rutas: lo que falla al subir o al leer sale como `ErrorDelAlmacen`, sin la respuesta. Los
 * errores de dominio de `@crm/archivos` (un archivo que no está, una huella que no coincide) salen como son: su texto es
 * propio y el módulo decide con ellos. Las rutas no usan `consultar` ni `urlFirmada`: quien las sume, las cubre acá.
 */
export function sinLoQueContesta(almacen: Almacen): Almacen {
  const limpio = (error: unknown, clave: string) =>
    error instanceof ErrorDeDominio ? error : new ErrorDelAlmacen(error, clave);
  return {
    ...almacen,
    async subir(entrada, opciones) {
      try {
        return await almacen.subir(entrada, opciones);
      } catch (original) {
        const error = limpio(original, entrada.clave);
        subidasFallidas.set(error, { clave: entrada.clave, error: detalleDelError(original) });
        throw error;
      }
    },
    async leer(referencia) {
      try {
        return await almacen.leer(referencia);
      } catch (original) {
        throw limpio(original, referencia.clave);
      }
    },
  };
}

/**
 * Un error de la base para el log: la clase y el código (el SQLSTATE), sin el mensaje, que puede citar un valor de la
 * fila, ni el `detail`. Vale también para cualquier otro error que corte lo mismo. Nunca lanza otro.
 */
export function errorParaElLog(error: unknown): { nombre: string; codigo?: string } {
  try {
    const [nombre = "", ...codigo] = codigoDelError(error).split(" ");
    return { nombre, ...(codigo.length ? { codigo: codigo.join(" ") } : {}) };
  } catch {
    return { nombre: "error ilegible" };
  }
}
