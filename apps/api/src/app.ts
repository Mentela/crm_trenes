import { aProblema, ErrorDeDominio } from "@crm/nucleo";
import Fastify, { type FastifyError, type FastifyInstance } from "fastify";
import { rutasDeSalud } from "./salud.ts";

export type OpcionesApp = { logger?: boolean };

const TITULOS_4XX: Record<number, string> = {
  400: "Solicitud inválida",
  404: "Recurso no encontrado",
  405: "Método no permitido",
  413: "La solicitud es demasiado grande",
  415: "Tipo de contenido no soportado",
  429: "Demasiadas solicitudes",
};

/**
 * Los errores propios de Fastify (validación, JSON mal formado, 413, 415) se responden con su 4xx y un
 * título genérico; los mensajes de validación de ajv van como `errores[]` porque no exponen internos.
 */
function normalizar(error: unknown): unknown {
  if (error instanceof ErrorDeDominio) return error;
  const e = error as Partial<FastifyError>;
  const estado = typeof e.statusCode === "number" ? e.statusCode : 0;
  if (estado < 400 || estado > 499) return error;
  return new ErrorDeDominio({
    codigo: e.validation ? "validacion" : `http-${estado}`,
    titulo: TITULOS_4XX[estado] ?? "Solicitud rechazada",
    estado,
    ...(e.validation
      ? {
          errores: e.validation.map((v) => ({
            campo: v.instancePath || String(v.params?.missingProperty ?? ""),
            mensaje: v.message ?? "valor inválido",
          })),
        }
      : {}),
  });
}

/** Arma la app sin escuchar en un puerto: los tests la usan con `app.inject()`. */
export function crearApp(opciones: OpcionesApp = {}): FastifyInstance {
  const app = Fastify({ logger: opciones.logger ?? false });

  app.setErrorHandler((error, request, reply) => {
    // instance sin query string: no refleja tokens ni datos personales que vengan en la URL.
    const instance = request.url.split("?")[0] ?? request.url;
    const problema = aProblema(normalizar(error), { instance, traceId: request.id });
    if (problema.status >= 500) request.log.error({ err: error }, "error no controlado");
    else request.log.warn({ codigo: problema.codigo, status: problema.status }, "solicitud rechazada");
    reply.status(problema.status).type("application/problem+json").send(problema);
  });

  app.setNotFoundHandler((request, reply) => {
    const instance = request.url.split("?")[0] ?? request.url;
    const problema = aProblema(
      new ErrorDeDominio({ codigo: "http-404", titulo: TITULOS_4XX[404] ?? "No encontrado", estado: 404 }),
      { instance, traceId: request.id },
    );
    reply.status(404).type("application/problem+json").send(problema);
  });

  app.register(rutasDeSalud);
  return app;
}
