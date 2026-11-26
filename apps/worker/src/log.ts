// Logs estructurados en JSON con pino (docs/arquitectura.md#observabilidad), como los de Fastify en la API.
import pino, { type Logger } from "pino";

export type Log = Pick<Logger, "info" | "warn" | "error">;

export function crearLog(nivel: string): Logger {
  return pino({ level: nivel, base: { proceso: "worker" } });
}
