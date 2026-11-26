// Una traza por request HTTP y la latencia por ruta (docs/arquitectura.md#observabilidad; disparador de escalado:
// p95 > 300 ms sostenido). El id del request de Fastify ES el traceId de la traza: así aparece en cada línea del log,
// en x-trace-id y en los problem+json sin que nadie tenga que copiarlo.
import type { IncomingMessage } from "node:http";
import { type Span, SpanKind, SpanStatusCode } from "@opentelemetry/api";
import type { FastifyInstance } from "fastify";
import type { Observabilidad } from "./observabilidad.ts";

export const METRICA_LATENCIA_HTTP = "http.server.request.duration";
/** Límites de los buckets en segundos; incluyen 0,3 s para leer el disparador de escalado sin interpolar. */
export const LIMITES_LATENCIA_S = [0.005, 0.01, 0.025, 0.05, 0.1, 0.15, 0.2, 0.3, 0.5, 0.75, 1, 2.5, 5, 10];
/** Las respuestas sin ruta (404) van todas a una serie: la URL cruda multiplicaría las series y puede traer datos. */
export const SIN_RUTA = "(sin ruta)";

export type InstrumentacionHttp = {
  /** Para `Fastify({ genReqId })`: abre la traza del request y devuelve su traceId como id del request. */
  genReqId: (raw: IncomingMessage) => string;
  /** Agrega los hooks que cierran la traza y miden la latencia. Va sobre la instancia raíz, antes de las rutas. */
  registrar: (app: FastifyInstance) => void;
};

/**
 * El traceId lo genera siempre el servidor: no se continúa un `traceparent` del cliente, por la misma razón que
 * apps/api no acepta un request-id externo (podría repetirse o imitar el de otro).
 */
export function instrumentacionHttp(obs: Observabilidad): InstrumentacionHttp {
  const spans = new WeakMap<IncomingMessage, Span>();
  const latencia = obs.meter.createHistogram(METRICA_LATENCIA_HTTP, {
    description: "Duración de los requests HTTP por método, ruta y estado",
    unit: "s",
    advice: { explicitBucketBoundaries: LIMITES_LATENCIA_S },
  });

  return {
    genReqId(raw) {
      if (!obs.activa) return obs.nuevoTraceId();
      // En un servidor HTTP el método siempre viene; el tipo de node lo deja opcional por los clientes.
      const metodo = String(raw.method);
      const span = obs.tracer.startSpan(`HTTP ${metodo}`, {
        kind: SpanKind.SERVER,
        attributes: { "http.request.method": metodo },
      });
      spans.set(raw, span);
      return span.spanContext().traceId;
    },

    registrar(app) {
      app.addHook("onResponse", async (request, reply) => {
        const ruta = request.routeOptions.url ?? SIN_RUTA;
        const estado = reply.statusCode;
        const atributos = {
          "http.request.method": request.method,
          "http.route": ruta,
          "http.response.status_code": estado,
        };
        latencia.record(reply.elapsedTime / 1000, atributos);

        const span = spans.get(request.raw);
        if (!span) return;
        spans.delete(request.raw);
        span.updateName(`${request.method} ${ruta}`);
        span.setAttributes(atributos);
        if (estado >= 500) span.setStatus({ code: SpanStatusCode.ERROR });
        span.end();
      });
    },
  };
}
