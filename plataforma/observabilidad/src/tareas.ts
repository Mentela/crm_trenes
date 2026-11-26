// Una traza por ejecución de tarea del worker (suscriptores del outbox, tareas programadas) y su duración.
import { SpanKind, SpanStatusCode } from "@opentelemetry/api";
import type { Observabilidad } from "./observabilidad.ts";

export const METRICA_DURACION_TAREA = "crm.tarea.duracion";

export type ContextoDeTarea = {
  /** Para las líneas de log de la ejecución: el mismo traceId que la traza. */
  traceId: string;
};

const histogramas = new WeakMap<Observabilidad, ReturnType<Observabilidad["meter"]["createHistogram"]>>();

function histograma(obs: Observabilidad) {
  let h = histogramas.get(obs);
  if (!h) {
    h = obs.meter.createHistogram(METRICA_DURACION_TAREA, {
      description: "Duración de cada ejecución de una tarea del worker, por tarea y resultado",
      unit: "s",
    });
    histogramas.set(obs, h);
  }
  return h;
}

/** Corre `tarea` dentro de su traza. Si falla, la traza queda con error y el error se propaga sin cambios. */
export async function trazarTarea<T>(
  obs: Observabilidad,
  nombre: string,
  tarea: (contexto: ContextoDeTarea) => Promise<T>,
): Promise<T> {
  if (!obs.activa) return tarea({ traceId: obs.nuevoTraceId() });

  const span = obs.tracer.startSpan(`tarea ${nombre}`, { kind: SpanKind.CONSUMER, attributes: { tarea: nombre } });
  const inicio = performance.now();
  let resultado: "ok" | "error" = "ok";
  try {
    return await tarea({ traceId: span.spanContext().traceId });
  } catch (error) {
    resultado = "error";
    span.setStatus({ code: SpanStatusCode.ERROR });
    throw error;
  } finally {
    histograma(obs).record((performance.now() - inicio) / 1000, { tarea: nombre, resultado });
    span.end();
  }
}
