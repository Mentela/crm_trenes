// Un error que nadie atendió. Sin esto lo escribe Node en la salida de error, entero: con el mensaje y con todas las
// propiedades del error, y en uno de la base el `detail` puede citar a una persona (Ley 25.326, arts. 4 y 9; REQ-PLA-003;
// T1-581). El proceso sale con 1, igual que sin esto: no se sigue atendiendo en un estado que no se conoce.
// Es una de las dos últimas líneas de la API, con la del arranque que falla (servidor.ts): las dos pasan por `ultimaLinea`.
import { resumenDelError } from "@crm/nucleo/errores-en-registros";

type Origen = "uncaughtException" | "unhandledRejection";
const ORIGENES: readonly Origen[] = ["uncaughtException", "unhandledRejection"];

export type OpcionesDeFallasDelProceso = {
  /** Lo único que se usa de `process`: así el test le pasa el suyo. */
  proceso: { on(evento: Origen, manejador: (error: unknown) => void): unknown };
  log: { fatal(objeto: object, mensaje: string): void };
  salir: (codigo: number) => void;
};

/**
 * Escribe lo último que dice la API antes de salir, como el worker (T1-582; T1-636). `escribir` lanza si la salida estándar
 * falla (`salidaEnElActo`, log.ts): el disco lleno, nadie que la lea. Entonces lo mismo va a la salida de error, con lo que
 * pasó con el log. `queda` lleva resúmenes, nunca un error entero.
 */
export function ultimaLinea(escribir: (queda: object, texto: string) => void, queda: object, texto: string): void {
  try {
    escribir(queda, texto);
  } catch (delLog) {
    // Al salir, pino reintenta sin fin las líneas anteriores que le quedaron por escribir, y el proceso no terminaría.
    process.removeAllListeners("exit");
    console.error(`API: ${texto}`, JSON.stringify({ ...queda, falloDelLog: resumenDelError(delLog) }));
  }
}

export function instalarFallasDelProceso({ proceso, log, salir }: OpcionesDeFallasDelProceso): void {
  for (const origen of ORIGENES) {
    proceso.on(origen, (error) => {
      try {
        const queda = { falla: resumenDelError(error), origen };
        ultimaLinea((...linea) => log.fatal(...linea), queda, "error sin atender: la api se cierra");
      } finally {
        salir(1);
      }
    });
  }
}
