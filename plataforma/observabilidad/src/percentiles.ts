// Percentiles de latencia a partir de los histogramas de OpenTelemetry. El colector calcula el p95 con los mismos
// buckets (histogram_quantile); esto sirve para leerlo en el proceso (tests, salud) sin un backend.
import { DataPointType, type Histogram, type ResourceMetrics } from "@opentelemetry/sdk-metrics";
import { METRICA_LATENCIA_HTTP } from "./http.ts";

/**
 * Estima el cuantil `q` (0 a 1) interpolando dentro del bucket donde cae. El primer y el último bucket usan el mínimo
 * y el máximo medidos como bordes. Sin mediciones, `undefined`.
 */
export function percentil(histograma: Histogram, q: number): number | undefined {
  if (!(q >= 0 && q <= 1)) throw new RangeError("el cuantil va de 0 a 1");
  const { boundaries, counts } = histograma.buckets;
  const total = counts.reduce((a, b) => a + b, 0);
  if (total === 0) return undefined;
  const minimo = histograma.min ?? 0;
  const maximo = histograma.max ?? boundaries.at(-1) ?? 0;
  const objetivo = q * total;

  let acumulado = 0;
  for (const [i, cuenta] of counts.entries()) {
    if (cuenta > 0 && acumulado + cuenta >= objetivo) {
      const inferior = Math.max(boundaries[i - 1] ?? minimo, minimo);
      const superior = Math.min(boundaries[i] ?? maximo, maximo);
      return inferior + ((objetivo - acumulado) / cuenta) * (superior - inferior);
    }
    acumulado += cuenta;
  }
  // Inalcanzable: con q ≤ 1 el objetivo nunca supera el total, así que el último bucket con mediciones lo cubre.
  return maximo;
}

export type LatenciaDeRuta = { cantidad: number; p95: number | undefined };

/** Cantidad de requests y p95 (en segundos) por `"<método> <ruta>"`, sumando todos los estados de respuesta. */
export function latenciasPorRuta(metricas: ResourceMetrics): Map<string, LatenciaDeRuta> {
  const porRuta = new Map<string, Histogram>();
  for (const metrica of metricas.scopeMetrics.flatMap((s) => s.metrics)) {
    if (metrica.descriptor.name !== METRICA_LATENCIA_HTTP || metrica.dataPointType !== DataPointType.HISTOGRAM) {
      continue;
    }
    for (const punto of metrica.dataPoints) {
      const clave = `${punto.attributes["http.request.method"]} ${punto.attributes["http.route"]}`;
      const previo = porRuta.get(clave);
      porRuta.set(clave, previo ? sumar(previo, punto.value) : punto.value);
    }
  }
  return new Map([...porRuta].map(([clave, h]) => [clave, { cantidad: h.count, p95: percentil(h, 0.95) }]));
}

/** Suma dos histogramas del mismo instrumento (mismos límites). El mínimo y el máximo, solo si los traen los dos. */
function sumar(a: Histogram, b: Histogram): Histogram {
  const suma: Histogram = {
    buckets: {
      boundaries: a.buckets.boundaries,
      counts: a.buckets.counts.map((c, i) => c + Number(b.buckets.counts[i])),
    },
    count: a.count + b.count,
  };
  if (a.min !== undefined && b.min !== undefined) suma.min = Math.min(a.min, b.min);
  if (a.max !== undefined && b.max !== undefined) suma.max = Math.max(a.max, b.max);
  return suma;
}
