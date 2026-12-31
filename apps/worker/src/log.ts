// Logs estructurados en JSON con pino (docs/arquitectura.md#observabilidad), como los de Fastify en la API.
import { resumenDelError, sinErroresEnteros } from "@crm/nucleo/errores-en-registros";
import pino, { type DestinationStream, type Logger } from "pino";

export type Log = Pick<Logger, "info" | "warn" | "error">;

/**
 * `destino` es, por defecto, la salida estándar con la salida de pino; el proceso real pasa la de @crm/observabilidad. De un
 * error queda su resumen, lo escriba quien lo escriba con este log: el mensaje y el `detail` pueden citar a una persona (Ley
 * 25.326, arts. 4 y 9; REQ-PLA-003; T1-582).
 */
export function crearLog(nivel: string, destino?: DestinationStream): Logger {
  return pino(
    {
      level: nivel,
      base: { proceso: "worker" },
      // Los loggers hijos heredan el gancho.
      hooks: {
        logMethod(argumentos, metodo) {
          metodo.apply(this, sinErroresEnteros(argumentos) as typeof argumentos);
        },
      },
      // Los datos fijos de un logger hijo no pasan por el gancho: `child({ err })`. En otra clave no se cubre.
      serializers: { err: resumenDelError },
    },
    destino,
  );
}
