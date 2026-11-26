// Observabilidad en memoria para los tests (de este paquete y de apps/api y apps/worker): las trazas quedan en un
// exportador en memoria y las métricas se leen a pedido, sin colector ni red.
import { MetricReader, type ResourceMetrics } from "@opentelemetry/sdk-metrics";
import { InMemorySpanExporter, type ReadableSpan } from "@opentelemetry/sdk-trace-base";
import { iniciarObservabilidad, type Observabilidad } from "./observabilidad.ts";

class LectorAPedido extends MetricReader {
  protected override async onForceFlush(): Promise<void> {}
  protected override async onShutdown(): Promise<void> {}
}

export type ObservabilidadDePrueba = {
  obs: Observabilidad;
  /** Trazas terminadas y enviadas (llamá `obs.forzarEnvio()` antes: el procesador envía por lotes). */
  spans(): ReadableSpan[];
  /** Recolecta las métricas en este momento (acumuladas desde el inicio). */
  metricas(): Promise<ResourceMetrics>;
};

export function observabilidadDePrueba(servicio: string): ObservabilidadDePrueba {
  const exportador = new InMemorySpanExporter();
  const lector = new LectorAPedido();
  const obs = iniciarObservabilidad({ servicio, exportadorDeTrazas: exportador, lectorDeMetricas: lector });
  return {
    obs,
    spans: () => exportador.getFinishedSpans(),
    metricas: async () => {
      const { resourceMetrics, errors } = await lector.collect();
      if (errors.length) throw new AggregateError(errors, "errores al recolectar métricas");
      return resourceMetrics;
    },
  };
}
