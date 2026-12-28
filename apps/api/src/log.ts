// Logs estructurados en JSON con pino (docs/arquitectura.md#observabilidad). Fastify agrega a cada línea de un
// request su `traceId` (el mismo que va en los problem+json y en el encabezado x-trace-id).
import pino, { type DestinationStream, type Logger } from "pino";

const sinQuery = (url: string) => url.split("?")[0] ?? url;

/** La dirección sin la consulta. Con un carácter nulo se rechaza con 422 (T1-520): queda la ruta, no lo recibido. */
const urlParaElLog = (url: string, ruta: string | undefined) =>
  ruta !== undefined && sinQuery(url).includes("%00") ? ruta : sinQuery(url);

/**
 * `destino` es para los tests (por defecto, stdout). La URL se registra sin query string, que puede traer tokens o
 * datos personales; los encabezados (Authorization, cookies) no se registran nunca.
 */
export function crearLog(nivel: string, destino?: DestinationStream): Logger {
  return pino(
    {
      level: nivel,
      base: { proceso: "api" },
      serializers: {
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
