// Trazas y métricas con OpenTelemetry para la API y el worker (docs/arquitectura.md#observabilidad).
// No registra nada global: cada proceso arma su `Observabilidad` y la pasa a quien la usa, así los tests no se pisan.
import { randomBytes } from "node:crypto";
import { createNoopMeter, type Meter, ProxyTracerProvider, type Tracer } from "@opentelemetry/api";
import { OTLPMetricExporter } from "@opentelemetry/exporter-metrics-otlp-http";
import { OTLPTraceExporter } from "@opentelemetry/exporter-trace-otlp-http";
import { resourceFromAttributes } from "@opentelemetry/resources";
import { type IMetricReader, MeterProvider, PeriodicExportingMetricReader } from "@opentelemetry/sdk-metrics";
import { BasicTracerProvider, BatchSpanProcessor, type SpanExporter } from "@opentelemetry/sdk-trace-base";

export type OpcionesObservabilidad = {
  /** `service.name` de las trazas y métricas: "api" o "worker". */
  servicio: string;
  /** Colector OTLP/HTTP (`/v1/traces` y `/v1/metrics` bajo `endpoint`). Sin esto y sin los de abajo, todo apagado. */
  otlp?: { endpoint: string; intervaloMetricasMs: number };
  /** Para los tests (`@crm/observabilidad/pruebas`): exportador de trazas y lector de métricas en memoria. */
  exportadorDeTrazas?: SpanExporter;
  lectorDeMetricas?: IMetricReader;
  /** Un envío que falla no corta nada: se avisa acá (el proceso lo pasa a su log). */
  alFallar?: (error: unknown) => void;
};

export interface Observabilidad {
  /** false sin exportador: no se crean trazas ni se miden métricas, pero cada request sigue teniendo su traceId. */
  readonly activa: boolean;
  readonly servicio: string;
  readonly tracer: Tracer;
  readonly meter: Meter;
  /** Un traceId nuevo (32 hex, formato W3C) para lo que no tiene traza porque la observabilidad está apagada. */
  nuevoTraceId(): string;
  /** Envía lo pendiente. Nunca rechaza: los errores van a `alFallar`. */
  forzarEnvio(): Promise<void>;
  /** Envía lo pendiente y libera los timers del exportador. Idempotente; nunca rechaza. */
  apagar(): Promise<void>;
}

const ALCANCE = "@crm/observabilidad";
const nuevoTraceId = () => randomBytes(16).toString("hex");

async function sinRechazo(promesas: Promise<unknown>[], alFallar?: (error: unknown) => void): Promise<void> {
  for (const resultado of await Promise.allSettled(promesas)) {
    if (resultado.status === "rejected") alFallar?.(resultado.reason);
  }
}

export function iniciarObservabilidad(opciones: OpcionesObservabilidad): Observabilidad {
  const exportadorDeTrazas =
    opciones.exportadorDeTrazas ??
    (opciones.otlp ? new OTLPTraceExporter({ url: `${opciones.otlp.endpoint}/v1/traces` }) : undefined);
  const lectorDeMetricas =
    opciones.lectorDeMetricas ??
    (opciones.otlp
      ? new PeriodicExportingMetricReader({
          exporter: new OTLPMetricExporter({ url: `${opciones.otlp.endpoint}/v1/metrics` }),
          exportIntervalMillis: opciones.otlp.intervaloMetricasMs,
        })
      : undefined);

  if (!exportadorDeTrazas && !lectorDeMetricas) {
    return {
      activa: false,
      servicio: opciones.servicio,
      tracer: new ProxyTracerProvider().getTracer(ALCANCE),
      meter: createNoopMeter(),
      nuevoTraceId,
      forzarEnvio: async () => {},
      apagar: async () => {},
    };
  }

  const resource = resourceFromAttributes({ "service.name": opciones.servicio, "service.namespace": "crm" });
  const trazas = new BasicTracerProvider({
    resource,
    spanProcessors: exportadorDeTrazas ? [new BatchSpanProcessor(exportadorDeTrazas)] : [],
  });
  const metricas = new MeterProvider({ resource, readers: lectorDeMetricas ? [lectorDeMetricas] : [] });
  let apagado: Promise<void> | undefined;

  return {
    activa: true,
    servicio: opciones.servicio,
    tracer: trazas.getTracer(ALCANCE),
    meter: metricas.getMeter(ALCANCE),
    nuevoTraceId,
    forzarEnvio: () => sinRechazo([trazas.forceFlush(), metricas.forceFlush()], opciones.alFallar),
    apagar: () => {
      apagado ??= sinRechazo([trazas.shutdown(), metricas.shutdown()], opciones.alFallar);
      return apagado;
    },
  };
}
