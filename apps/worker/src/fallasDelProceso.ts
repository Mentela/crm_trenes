// Un error que nadie atendió, como en la API (apps/api/src/fallasDelProceso.ts, T1-581; T1-582). Sin esto lo escribe Node en
// la salida de error, entero, y en uno de la base el mensaje y el `detail` pueden citar a una persona (Ley 25.326, arts. 4 y
// 9; REQ-PLA-003). El proceso sale con 1, igual que sin esto; pg-boss devuelve a la cola lo que
// estaba corriendo cuando vence. Si el log no se puede escribir (el disco lleno, nadie que lo lea), el resumen va a la salida
// de error: nunca el mensaje. No se tocan los manejadores de `exit`: uno termina de escribir el log (principal.ts, T1-635).
import { ultimaLinea } from "@crm/observabilidad";
import type { Logger } from "pino";
import { paraElLog } from "./fallas.ts";

const ORIGENES = ["uncaughtException", "unhandledRejection"] as const;

/** `log` escribe en la salida para la última línea (`alSalir`). */
export function instalarFallasDelProceso(proceso: NodeJS.Process, log: Pick<Logger, "fatal">): void {
  for (const origen of ORIGENES) {
    proceso.on(origen, (error: unknown) => {
      try {
        const queda = { falla: paraElLog(error), origen };
        ultimaLinea("Worker", (...linea) => log.fatal(...linea), queda, "error sin atender: el worker se cierra");
      } finally {
        proceso.exit(1);
      }
    });
  }
}
