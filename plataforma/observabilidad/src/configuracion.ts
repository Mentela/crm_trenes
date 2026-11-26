// Configuración del exportador por las variables estándar de OpenTelemetry (docs/arquitectura.md#observabilidad).
// Sin OTEL_EXPORTER_OTLP_ENDPOINT no se exporta nada: así corren los tests y el desarrollo local.
import type { OpcionesObservabilidad } from "./observabilidad.ts";

export type Entorno = Readonly<Record<string, string | undefined>>;

const INTERVALO_METRICAS_MS = 60_000;

/**
 * Lee la configuración del entorno. Falla al arrancar si un valor es inválido, nombrando la variable sin mostrar su
 * valor (podría traer credenciales). Los encabezados de autenticación del colector van por
 * OTEL_EXPORTER_OTLP_HEADERS, que leen los propios exportadores.
 */
export function configuracionDesdeEntorno(entorno: Entorno, servicio: string): OpcionesObservabilidad {
  const nombre = entorno.OTEL_SERVICE_NAME?.trim() || servicio;
  const crudo = entorno.OTEL_EXPORTER_OTLP_ENDPOINT?.trim();
  if (!crudo || entorno.OTEL_SDK_DISABLED?.trim().toLowerCase() === "true") return { servicio: nombre };

  let url: URL;
  try {
    url = new URL(crudo);
  } catch {
    throw new Error("OTEL_EXPORTER_OTLP_ENDPOINT no es una URL válida");
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") {
    throw new Error("OTEL_EXPORTER_OTLP_ENDPOINT tiene que ser http o https");
  }
  if (url.username || url.password) {
    throw new Error("OTEL_EXPORTER_OTLP_ENDPOINT no lleva credenciales: van en OTEL_EXPORTER_OTLP_HEADERS");
  }

  const intervalo = entorno.OTEL_METRIC_EXPORT_INTERVAL?.trim();
  if (intervalo !== undefined && !/^[1-9]\d*$/.test(intervalo)) {
    throw new Error("OTEL_METRIC_EXPORT_INTERVAL tiene que ser un entero positivo de milisegundos");
  }

  return {
    servicio: nombre,
    otlp: {
      endpoint: url.href.replace(/\/+$/, ""),
      intervaloMetricasMs: intervalo ? Number(intervalo) : INTERVALO_METRICAS_MS,
    },
  };
}
