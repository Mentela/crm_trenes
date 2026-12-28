// Lo que puede salir de un error del almacén hacia el log, otro error o una respuesta (T1-557; REQ-PLA-003; Ley 25.326,
// arts. 4 y 9). El cliente S3 copia en su error todo lo que contestó el almacén: un permiso negado nombra a su usuario, y
// si la firma no coincide vienen la clave de acceso, la del objeto y lo que se firmó. Es una lista de lo que queda, no de
// lo que se saca: el código, el estado HTTP y el id del pedido. También los pone quien contesta, así que cada uno queda
// solo si tiene la forma de uno. La clave del objeto la agrega el módulo. Mismo criterio que `apps/worker/src/fallas.ts`.
import { NOTFOUND } from "node:dns";
import { getSystemErrorMap } from "node:util";
import { esErrorDeVersionesExcedidas } from "@crm/archivos";
import { ErrorDeDominio } from "@crm/nucleo";

/** `AccessDenied`, `XAmzContentSHA256Mismatch`, `TypeError`: palabras con mayúscula. Una clave de acceso no lo es. */
const NOMBRE = /^(?=.*[a-z])(?:S3|[A-Z])(?:[A-Za-z.]|SHA256){1,63}$/;
/** El que pone el cliente S3 cuando la respuesta no trae cuerpo: el estado, como texto. */
const ESTADO_COMO_NOMBRE = /^[1-5]\d\d$/;
/** Los de Node y los de su lector de HTTP. */
const CODIGO_DE_NODE = /^(?:ERR|HPE|UND_ERR)_(?:[A-Z_]|HTTP2){1,60}$/;
const CODIGOS_DEL_SISTEMA = new Set([...[...getSystemErrorMap().values()].map(([nombre]) => nombre), NOTFOUND]);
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
  const deRed = typeof code === "string" && CODIGOS_DEL_SISTEMA.has(code) ? code : conForma(code, CODIGO_DE_NODE);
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

/** El código de un error del almacén (`AccessDenied`, `ECONNRESET`), o `null` si no trae uno que se reconozca. */
export const codigoDelErrorDelAlmacen = (error: unknown): string | null => detalleDelError(error).codigo;

/**
 * El error del almacén que sale del módulo, como causa de otro o hasta el log de la API: sin el original, que se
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

/** Lo que hay en la clave cambió entre dos consultas del módulo. */
export class ClaveCambiada extends Error {
  override name = "ClaveCambiada";
}

/** La URL firmada contestó otra cosa que el archivo: con el estado y el pedido donde los pone el cliente S3. */
export class LecturaRechazada extends Error {
  override name = "LecturaRechazada";
  readonly $metadata: { httpStatusCode: number; requestId: string | null };
  constructor({ status, headers }: Response) {
    super(`El almacén respondió ${status}`);
    this.$metadata = { httpStatusCode: status, requestId: headers.get("x-amz-request-id") };
  }
}
