// La respuesta que sale cuando también falla el envío de la de error (T1-593; REQ-PLA-003; RFC 9457). Si un gancho
// `onSend` falla con la respuesta de `setErrorHandler`, Fastify pasa a su manejador por omisión, que le manda al cliente
// el mensaje del error, y si lo lanzado no es un `Error`, el objeto entero. Un mensaje de la base puede citar a una
// persona (Ley 25.326, arts. 4 y 9).
//
// Fastify no deja cambiar ese manejador, y un segundo `setErrorHandler` en el mismo contexto lo desaconseja y avisa en
// la salida de error cada vez que se arma la app. Lo que sí se puede reemplazar es la línea de log que escribe justo
// antes de responder (`defaultErrorLog`): ahí se responde, y lo que Fastify intente mandar después ya no sale. Si una
// versión nueva cambia ese orden, lo dice respuestaQueFalla.test.ts.
//
// Se escribe directo en la respuesta de Node porque los ganchos `onSend` ya fallaron. `onResponse` corre igual, así que
// los lugares de topesAntesDeParsear.ts se liberan.
import { STATUS_CODES } from "node:http";
import { aProblema } from "@crm/nucleo";
import { resumenDelError } from "@crm/nucleo/errores-en-registros";
import { type FastifyReply, type FastifyRequest, LogController } from "fastify";

/**
 * Si Node rechazó un encabezado de un 204, un 304 o un 1xx, dejó anotado que esta respuesta no lleva cuerpo (RFC 9110,
 * 6.4.1), y no lo deshace un `writeHead` con otro estado. Cualquier respuesta de error anunciaría un cuerpo que no manda, y
 * el cliente tomaría por él la respuesta siguiente de la conexión, que detrás de un proxy puede ser de otra persona. Node no
 * lo dice en su interfaz pública: si `_hasBody` cambia, fallan los tests. En HEAD vale siempre y no hay nada que mezclar.
 */
export const quedoSinCuerpo = (request: FastifyRequest, { raw }: FastifyReply): boolean =>
  request.method !== "HEAD" && (raw as { _hasBody?: boolean })._hasBody === false;

/** Fija: ni el mensaje ni la dirección del pedido; con el `traceId` se encuentra la falla en el log. */
function mandarLaFija(request: FastifyRequest, reply: FastifyReply): void {
  const problema = aProblema(undefined, { traceId: request.id });
  const cuerpo = JSON.stringify(problema);
  // Lo que cierra la conexión se conserva: lo pone quien deja el cuerpo del pedido sin leer (topesAntesDeParsear.ts).
  const conexion = reply.getHeader("connection");
  // Los demás encabezados son de la respuesta que no salió: el nombre de un archivo, su largo o cómo está comprimido.
  for (const nombre of reply.raw.getHeaderNames()) reply.raw.removeHeader(nombre);
  // Si la que no salió iba en trozos, Node los seguiría armando sin anunciarlo.
  reply.raw.chunkedEncoding = false;
  // El texto del estado va escrito: si Node rechazó un encabezado, ya había anotado el de la respuesta anterior.
  reply.raw.writeHead(problema.status, STATUS_CODES[problema.status], {
    "content-type": "application/problem+json; charset=utf-8",
    "content-length": Buffer.byteLength(cuerpo),
    "x-trace-id": request.id,
    ...(conexion === undefined ? {} : { connection: String(conexion) }),
  });
  // En HEAD van los encabezados de la respuesta, sin el cuerpo (RFC 9110, 9.3.2).
  reply.raw.end(request.method === "HEAD" ? undefined : cuerpo);
}

function terminar(request: FastifyRequest, reply: FastifyReply): void {
  // Desde acá Fastify no escribe más en esta respuesta.
  reply.hijack();
  const { raw } = reply;
  if (raw.writableEnded || raw.destroyed) return;
  // Ya salió una parte: se corta, para que el cliente no la tome por entera.
  if (raw.headersSent || quedoSinCuerpo(request, reply)) {
    raw.destroy();
    return;
  }
  try {
    mandarLaFija(request, reply);
  } catch {
    raw.destroy();
  }
}

/**
 * Fastify copia a la respuesta los `headers` del error antes de llegar a `defaultErrorLog`, y con `headers: null` falla
 * ahí y termina mandando el mensaje. La llama el manejador de errores de la API antes de responder.
 */
export function tolerarEncabezadosNulos(reply: FastifyReply): void {
  const poner = reply.headers.bind(reply);
  reply.headers = (valores) => poner(valores ?? {});
}

/** Termina la respuesta sin pasar por los ganchos: con la fija o, si no se puede, cortando la conexión. */
export function terminarSinEnviar(error: unknown, request: FastifyRequest, reply: FastifyReply): void {
  terminar(request, reply);
  request.log.error(
    { falla: resumenDelError(error), ruta: request.routeOptions.url },
    "la respuesta de error no se pudo enviar",
  );
}

export class LogConRespuestaFija extends LogController {
  /** Fastify la llama en su manejador por omisión, al que solo se llega si falló la respuesta de error de la API. */
  override defaultErrorLog(error: unknown, request: FastifyRequest, reply: FastifyReply): void {
    terminarSinEnviar(error, request, reply);
  }
}
