// Un error que nadie atendió. Sin esto lo escribe Node en la salida de error, entero: con el mensaje y con todas las
// propiedades del error, y en uno de la base el `detail` puede citar a una persona (Ley 25.326, arts. 4 y 9; REQ-PLA-003;
// T1-581). El proceso sale con 1, igual que sin esto: no se sigue atendiendo en un estado que no se conoce.
import { resumenDelError } from "@crm/nucleo/errores-en-registros";

type Origen = "uncaughtException" | "unhandledRejection";
const ORIGENES: readonly Origen[] = ["uncaughtException", "unhandledRejection"];

export type OpcionesDeFallasDelProceso = {
  /** Lo único que se usa de `process`: así el test le pasa el suyo. */
  proceso: { on(evento: Origen, manejador: (error: unknown) => void): unknown };
  log: { fatal(objeto: object, mensaje: string): void };
  salir: (codigo: number) => void;
};

export function instalarFallasDelProceso({ proceso, log, salir }: OpcionesDeFallasDelProceso): void {
  for (const origen of ORIGENES) {
    proceso.on(origen, (error) => {
      try {
        log.fatal({ falla: resumenDelError(error), origen }, "error sin atender: la api se cierra");
      } finally {
        salir(1);
      }
    });
  }
}
