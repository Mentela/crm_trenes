// Logs estructurados en JSON con pino (docs/arquitectura.md#observabilidad). Fastify agrega a cada línea de un
// request su `traceId` (el mismo que va en los problem+json y en el encabezado x-trace-id).
import { soloElCamino } from "@crm/nucleo";
import { resumenDelError } from "@crm/nucleo/errores-en-registros";
import pino, { type DestinationStream, type Logger } from "pino";
import { sinErroresEnteros } from "./sinErroresEnteros.ts";

/**
 * Solo el camino de la dirección (Ley 25.326, art. 4): ni la consulta ni el servidor, que puede traer un usuario y una
 * clave (T1-538). Con un carácter nulo se rechaza con 422 (T1-520): queda la ruta, no lo recibido.
 */
const urlParaElLog = (url: string, ruta: string | undefined) => {
  const camino = soloElCamino(url);
  return ruta !== undefined && camino.includes("%00") ? ruta : camino;
};

/**
 * `destino` es para los tests (por defecto, stdout). De la URL se registra solo el camino, porque lo demás puede traer
 * tokens, claves o datos personales; los encabezados (Authorization, cookies) no se registran nunca. De un error queda
 * su resumen, lo escriba quien lo escriba (sinErroresEnteros.ts).
 */
export function crearLog(nivel: string, destino?: DestinationStream): Logger {
  return pino(
    {
      level: nivel,
      base: { proceso: "api" },
      // Los loggers hijos, los de cada pedido incluidos, heredan el gancho.
      hooks: {
        logMethod(argumentos, metodo) {
          metodo.apply(this, sinErroresEnteros(argumentos) as typeof argumentos);
        },
      },
      serializers: {
        // Los datos fijos de un logger hijo no pasan por el gancho: `child({ err })`. En otra clave no se cubre.
        err: resumenDelError,
        req: (request: { method: string; url: string; routeOptions?: { url?: string }; ip?: string }) => ({
          method: request.method,
          url: urlParaElLog(request.url, request.routeOptions?.url),
          ruta: request.routeOptions?.url,
          remoteAddress: request.ip,
        }),
      },
    },
    destino,
  );
}
