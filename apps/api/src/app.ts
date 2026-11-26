import { aProblema } from "@crm/nucleo";
import Fastify, { type FastifyInstance } from "fastify";
import { rutasDeSalud } from "./salud.ts";

export type OpcionesApp = { logger?: boolean };

/** Arma la app sin escuchar en un puerto: los tests la usan con `app.inject()`. */
export function crearApp(opciones: OpcionesApp = {}): FastifyInstance {
  const app = Fastify({ logger: opciones.logger ?? false });

  app.setErrorHandler((error, request, reply) => {
    const problema = aProblema(error, { instance: request.url, traceId: request.id });
    if (problema.status >= 500) request.log.error({ err: error }, "error no controlado");
    reply.status(problema.status).type("application/problem+json").send(problema);
  });

  app.register(rutasDeSalud);
  return app;
}
