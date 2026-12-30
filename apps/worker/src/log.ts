// Logs estructurados en JSON con pino (docs/arquitectura.md#observabilidad), como los de Fastify en la API.
import { writeFileSync } from "node:fs";
import { resumenDelError, sinErroresEnteros } from "@crm/nucleo/errores-en-registros";
import pino, { type DestinationStream, type Logger } from "pino";

export type Log = Pick<Logger, "info" | "warn" | "error">;

/**
 * La salida estándar, escrita en el acto. La de pino se guarda el error de escritura, o lo avisa cuando el proceso ya salió:
 * acá lo recibe quien escribe, y puede usar la otra salida.
 */
export const salidaEnElActo: DestinationStream = { write: (linea) => writeFileSync(1, linea) };

/**
 * `destino` es, por defecto, la salida estándar. De un error queda su resumen, lo escriba quien lo escriba con este
 * log: el mensaje y el `detail` pueden citar a una persona (Ley 25.326, arts. 4 y 9; REQ-PLA-003; T1-582).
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
