// Un intento fallido de un trabajo del despachador, partido en dos (T1-541; REQ-PLA-003 y REQ-PLA-011). pg-boss guarda
// en `pgboss.job.output` todo lo que se le lanza, con sus propiedades y su `cause`, y lo copia a la cola de fallidos si
// la hay. El mensaje de un error puede citar el dato de una persona (Ley 25.326, art. 4): a la cola van solo la clase y
// el código, y el error entero va al log.
import { codigoDelError } from "@crm/nucleo/errores-en-registros";

/** Lo que se le lanza a pg-boss: sin el error original, que también se guardaría. */
export class IntentoFallido extends Error {
  constructor(que: string, error: unknown) {
    super(`Falló ${que}: ${codigoDelError(error)}. El mensaje del error quedó en el log del worker`);
    this.name = "IntentoFallido";
  }
}

/** El error y sus causas, de afuera hacia adentro. */
function conSusCausas(error: unknown): unknown[] {
  const cadena = [error];
  let causa = (error as { cause?: unknown } | null | undefined)?.cause;
  while (causa !== undefined && !cadena.includes(causa)) {
    cadena.push(causa);
    causa = (causa as { cause?: unknown } | null)?.cause;
  }
  return cadena;
}

/**
 * Lo que recibe `alFallar`, para el log y nunca para la base. `errors` lleva el error original y cada una de sus causas
 * por separado: el log del worker (pino) une los mensajes de las causas, pero no copia sus propiedades, como el `detail`
 * de PostgreSQL, ni una causa que no es un Error.
 */
export class FallaDeTrabajo extends AggregateError {
  readonly cola: string;
  readonly trabajoId: string;
  readonly datos: object;
  constructor(trabajo: { cola: string; id: string; datos: object }, error: unknown) {
    super(conSusCausas(error), `Falló un intento del trabajo ${trabajo.id} de la cola ${trabajo.cola}`);
    this.name = "FallaDeTrabajo";
    this.cola = trabajo.cola;
    this.trabajoId = trabajo.id;
    this.datos = trabajo.datos;
  }
}
