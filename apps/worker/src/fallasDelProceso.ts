// Un error que nadie atendió, como en la API (apps/api/src/fallasDelProceso.ts, T1-581; T1-582). Sin esto lo escribe Node en
// la salida de error, entero, y en uno de la base el mensaje y el `detail` pueden citar a una persona (Ley 25.326, arts. 4 y
// 9; REQ-PLA-003). El proceso sale con 1, igual que sin esto; pg-boss devuelve a la cola lo que
// estaba corriendo cuando vence. Si el log no se puede escribir (el disco lleno, nadie que lo lea), el resumen va a la salida
// de error: nunca el mensaje.
import type { Logger } from "pino";
import { paraElLog, porLaConsola } from "./fallas.ts";

const ORIGENES = ["uncaughtException", "unhandledRejection"] as const;

export function instalarFallasDelProceso(proceso: NodeJS.Process, log: Pick<Logger, "fatal">): void {
  for (const origen of ORIGENES) {
    proceso.on(origen, (error: unknown) => {
      const queda = { falla: paraElLog(error), origen };
      const texto = "error sin atender: el worker se cierra";
      try {
        log.fatal(queda, texto);
      } catch (delLog) {
        porLaConsola(queda, texto, delLog);
        // Al salir, pino reintenta sin fin las líneas que le quedaron por escribir, y el proceso no terminaría.
        proceso.removeAllListeners("exit");
      } finally {
        proceso.exit(1);
      }
    });
  }
}
