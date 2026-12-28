// Un intento fallido de un trabajo del despachador, partido en dos (T1-541; REQ-PLA-003 y REQ-PLA-011). pg-boss guarda
// en `pgboss.job.output` todo lo que se le lanza, con sus propiedades y su `cause`, y lo copia a la cola de fallidos si
// la hay. El mensaje de un error puede citar el dato de una persona (Ley 25.326, art. 4): a la cola van solo la clase y
// el código, y el error va al log, sin los bytes de la red (errorParaElLog.ts).
import { codigoDelError } from "@crm/nucleo/errores-en-registros";
import { sinBytes } from "./errorParaElLog.ts";

const ILEGIBLE = "error ilegible";
const MAX_CAUSAS = 100;

/** `codigoDelError`, o un texto fijo si leer el error lanza otro: ese otro también puede citar un dato. */
export function codigoSeguro(error: unknown): string {
  try {
    return codigoDelError(error);
  } catch {
    return ILEGIBLE;
  }
}

/** Lo que se le lanza a pg-boss: sin el error original, que también se guardaría. */
export class IntentoFallido extends Error {
  constructor(que: string, error: unknown) {
    super(`Falló ${que}: ${codigoSeguro(error)}. El mensaje del error quedó en el log del worker`);
    this.name = "IntentoFallido";
  }
}

/** El error y sus causas, de afuera hacia adentro. */
function conSusCausas(error: unknown): unknown[] {
  const cadena = [error];
  let causa = (error as { cause?: unknown } | null | undefined)?.cause;
  while (causa !== undefined && !cadena.includes(causa) && cadena.length < MAX_CAUSAS) {
    cadena.push(causa);
    causa = (causa as { cause?: unknown } | null)?.cause;
  }
  return cadena;
}

/**
 * Lo que recibe `alFallar`, para el log y nunca para la base. `errors` lleva el error original y cada una de sus causas
 * por separado: el log del worker (pino) une los mensajes de las causas, pero no copia sus propiedades, como el `detail`
 * de PostgreSQL, ni una causa que no es un Error. Va el objeto original, o una copia si había bytes de la red que sacar.
 */
export class FallaDeTrabajo extends AggregateError {
  readonly cola: string;
  readonly trabajoId: string;
  readonly datos: object;
  constructor(trabajo: { cola: string; id: string; datos: object }, error: unknown) {
    super(conSusCausas(sinBytes(error)), `Falló un intento del trabajo ${trabajo.id} de la cola ${trabajo.cola}`);
    this.name = "FallaDeTrabajo";
    this.cola = trabajo.cola;
    this.trabajoId = trabajo.id;
    this.datos = trabajo.datos;
  }
}

/**
 * Manda a `alFallar` un intento fallido. Nunca lanza un error, porque ese también llegaría a pg-boss: si el original no
 * se puede leer va un texto fijo en su lugar, y si el log falla, sale por la consola.
 *
 * `prefijo` dice en la consola de quién es la falla. Es un texto fijo de quien llama y nunca lleva un dato: ni un id, ni
 * el mensaje de un error.
 */
export function registrarFalla(
  alFallar: (falla: unknown) => void,
  trabajo: { cola: string; id: string; datos: object },
  error: unknown,
  prefijo = "Despachador de eventos",
): void {
  try {
    let falla: FallaDeTrabajo;
    try {
      falla = new FallaDeTrabajo(trabajo, error);
    } catch {
      falla = new FallaDeTrabajo(trabajo, ILEGIBLE);
    }
    try {
      alFallar(falla);
    } catch (delLog) {
      console.error(`${prefijo}:`, falla, delLog);
    }
  } catch {
    try {
      console.error(`${prefijo}: falló un trabajo y no se pudo escribir su error`);
    } catch {
      // Tampoco hay consola: no queda dónde avisar, y pg-boss igual guarda la clase y el código.
    }
  }
}
