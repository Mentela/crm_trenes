// Un intento fallido de un trabajo del despachador, partido en dos (T1-541; REQ-PLA-003 y REQ-PLA-011). pg-boss guarda
// en `pgboss.job.output` todo lo que se le lanza, con sus propiedades y su `cause`, y lo copia a la cola de fallidos si
// la hay. El mensaje de un error puede citar el dato de una persona (Ley 25.326, art. 4): a la cola van solo la clase y
// el código, y el error va a `alFallar`, sin los bytes de la red (errorParaElLog.ts). Quien lo escribe en el log deja solo
// su resumen, y la consola de acá también (T1-632).
import { codigoDelError, resumenDelError } from "@crm/nucleo/errores-en-registros";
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

/** Lo que se le lanza a pg-boss, con lo que deja el log del worker de verdad (T1-582): sin el error original, que también se guardaría. */
export class IntentoFallido extends Error {
  constructor(que: string, error: unknown) {
    super(`Falló ${que}: ${codigoSeguro(error)}. En el log del worker quedó dónde falló, sin el mensaje del error`);
    this.name = "IntentoFallido";
  }
}

/** Lo que pg-boss guarda en `output` cuando un trabajo falla: lo que se le lanzó, o un texto fijo suyo. */
export type SalidaDeTrabajo = { name?: unknown; message?: unknown; value?: { message?: unknown } | null } | null;

/** Un código como los de `codigoSeguro`, igual que el control de `eventos.entregas_agotadas.codigo`. */
const CODIGO = /^[A-Za-z0-9_$][A-Za-z0-9_$ -]{0,179}$/;
const DE_UN_INTENTO = /^Falló .+?: ([^:]+)\. En el log del worker/;
/** Los textos con que pg-boss da por vencido un trabajo, desde el mantenimiento o desde el propio worker. */
const VENCIDO = /^(job timed out|job heartbeat timeout|handler execution exceeded \d+s)$/;

/**
 * El código que dejó `IntentoFallido` en un trabajo, `VENCIDO` si se le pasó el tiempo, o `undefined`. Cualquier otro texto
 * no se copia: podría ser un mensaje (Ley 25.326, art. 9). No hay una propiedad con el código porque lo que se guarda en la
 * cola es un conjunto cerrado (T1-541).
 */
export function codigoDeLaSalida(salida: SalidaDeTrabajo): string | undefined {
  const mensaje = salida?.message ?? salida?.value?.message;
  if (typeof mensaje !== "string") return undefined;
  if (VENCIDO.test(mensaje)) return "VENCIDO";
  if (salida?.name !== "IntentoFallido") return undefined;
  const codigo = DE_UN_INTENTO.exec(mensaje)?.[1];
  return codigo !== undefined && CODIGO.test(codigo) ? codigo : undefined;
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
 * Un aviso del despachador: no es la falla de nadie, y lo que hay que saber está solo en su texto, que puede ir entero al
 * log. Lo arma este paquete con textos fijos, ids, tipos de evento y códigos, nunca con el mensaje de otro error (T1-632).
 */
export class AvisoDelDespachador extends Error {
  constructor(texto: string) {
    super(texto);
    this.name = "AvisoDelDespachador";
  }
}

const DESPACHADOR = "Despachador de eventos";

/** Lo que se puede escribir de lo que recibe `alFallar`: un texto fijo y el resumen del error, sin su mensaje. */
function paraLaConsola(error: unknown): { texto: string; campos: object } {
  if (error instanceof AvisoDelDespachador) return { texto: error.message, campos: {} };
  if (!(error instanceof FallaDeTrabajo)) {
    return { texto: "falló el despacho de los eventos", campos: { falla: resumenDelError(error) } };
  }
  // El primero es el original, con sus causas adentro. Los datos del trabajo no van: con el id se los encuentra en la cola.
  const [original] = error.errors;
  const falla = original === ILEGIBLE ? { clase: "ilegible", pila: [] } : resumenDelError(original);
  return { texto: error.message, campos: { cola: error.cola, trabajoId: error.trabajoId, falla } };
}

/**
 * Escribe en la consola el resumen de lo que iba al log (T1-632; REQ-PLA-003; Ley 25.326, arts. 4 y 9): la consola también
 * es una salida del proceso, y el mensaje de un error puede citar a una persona. `delLog`, el error del log, puede repetir
 * lo que no pudo escribir: va resumido igual. Nunca lanza.
 */
export function porLaConsola(error: unknown, prefijo = DESPACHADOR, delLog?: { error: unknown }): void {
  try {
    const { texto, campos } = paraLaConsola(error);
    const linea = delLog ? { ...campos, falloDelLog: resumenDelError(delLog.error) } : campos;
    console.error(`${prefijo}: ${texto}`, JSON.stringify(linea));
  } catch {
    try {
      const que = error instanceof FallaDeTrabajo ? "falló un trabajo" : "hubo un aviso";
      console.error(`${prefijo}: ${que} y no se pudo escribir su error`);
    } catch {
      // Tampoco hay consola: no queda dónde avisar, y pg-boss igual guarda la clase y el código.
    }
  }
}

/** Manda algo a `alFallar`. Nunca lanza: si el log falla, el resumen sale por la consola. */
export function avisar(alFallar: (error: unknown) => void, error: unknown, prefijo = DESPACHADOR): void {
  try {
    alFallar(error);
  } catch (delLog) {
    porLaConsola(error, prefijo, { error: delLog });
  }
}

/**
 * Manda a `alFallar` un intento fallido. Nunca lanza un error, porque ese también llegaría a pg-boss: si el original no
 * se puede leer va un texto fijo en su lugar, y si el log falla, sale su resumen por la consola.
 *
 * `prefijo` dice en la consola de quién es la falla. Es un texto fijo de quien llama y nunca lleva un dato: ni un id, ni
 * el mensaje de un error.
 */
export function registrarFalla(
  alFallar: (falla: unknown) => void,
  trabajo: { cola: string; id: string; datos: object },
  error: unknown,
  prefijo = DESPACHADOR,
): void {
  let falla: FallaDeTrabajo;
  try {
    falla = new FallaDeTrabajo(trabajo, error);
  } catch {
    falla = new FallaDeTrabajo(trabajo, ILEGIBLE);
  }
  avisar(alFallar, falla, prefijo);
}
