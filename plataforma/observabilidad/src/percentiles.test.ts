import { ValueType } from "@opentelemetry/api";
import { resourceFromAttributes } from "@opentelemetry/resources";
import {
  AggregationTemporality,
  type DataPoint,
  DataPointType,
  type Histogram,
  type MetricData,
  type ResourceMetrics,
} from "@opentelemetry/sdk-metrics";
import { describe, expect, it } from "vitest";
import { METRICA_LATENCIA_HTTP } from "./http.ts";
import { latenciasPorRuta, percentil } from "./percentiles.ts";

const histograma = (limites: number[], cuentas: number[], min: number, max: number): Histogram => ({
  buckets: { boundaries: limites, counts: cuentas },
  count: cuentas.reduce((a, b) => a + b, 0),
  sum: 0,
  min,
  max,
});

describe("percentil estimado de un histograma", () => {
  it("interpola dentro del bucket donde cae el percentil", () => {
    // 100 mediciones: 50 en (0, 0.1], 40 en (0.1, 0.3], 10 en (0.3, 0.5].
    const h = histograma([0.1, 0.3, 0.5], [50, 40, 10, 0], 0, 0.5);
    expect(percentil(h, 0.5)).toBeCloseTo(0.1, 5);
    expect(percentil(h, 0.95)).toBeCloseTo(0.4, 5);
    expect(percentil(h, 0.7)).toBeCloseTo(0.2, 5);
  });

  it("usa el mínimo y el máximo medidos como bordes del primer y último bucket", () => {
    const h = histograma([0.1], [0, 4], 0.2, 0.6);
    expect(percentil(h, 0.5)).toBeCloseTo(0.4, 5);
    expect(percentil(histograma([0.1, 0.3, 0.5], [50, 40, 10, 0], 0, 0.45), 0.95)).toBeCloseTo(0.375, 5);
    expect(percentil(histograma([0.1, 1], [2, 0, 0], 0.02, 0.06), 1)).toBeCloseTo(0.06, 5);
    expect(percentil(histograma([0.1, 1], [2, 0, 0], 0.02, 0.06), 0)).toBeCloseTo(0.02, 5);
  });

  it("sin mínimo ni máximo registrados, los bordes son 0 y el último límite", () => {
    const h: Histogram = { buckets: { boundaries: [0.1, 0.3], counts: [1, 0, 1] }, count: 2 };
    expect(percentil(h, 0.5)).toBeCloseTo(0.1, 5);
    expect(percentil(h, 1)).toBeCloseTo(0.3, 5);
    expect(percentil({ buckets: { boundaries: [], counts: [2] }, count: 2 }, 1)).toBe(0);
  });

  it("sin mediciones no hay percentil; un cuantil fuera de [0, 1] es un error de programación", () => {
    expect(percentil(histograma([0.1], [0, 0], 0, 0), 0.95)).toBeUndefined();
    expect(() => percentil(histograma([0.1], [1, 0], 0, 0), 1.5)).toThrow(RangeError);
    expect(() => percentil(histograma([0.1], [1, 0], 0, 0), Number.NaN)).toThrow(RangeError);
  });
});

describe("latencia por ruta desde las métricas recolectadas", () => {
  const punto = (ruta: string, estado: number, value: Histogram): DataPoint<Histogram> => ({
    attributes: { "http.request.method": "GET", "http.route": ruta, "http.response.status_code": estado },
    startTime: [0, 0],
    endTime: [1, 0],
    value,
  });

  const metricas = (...metrics: MetricData[]): ResourceMetrics => ({
    resource: resourceFromAttributes({}),
    scopeMetrics: [{ scope: { name: "prueba" }, metrics }],
  });

  const descriptor = (name: string) => ({ name, description: "", unit: "s", valueType: ValueType.DOUBLE });

  it("suma todos los estados de una ruta y separa las rutas; ignora otras métricas", () => {
    const latencia: MetricData = {
      descriptor: descriptor(METRICA_LATENCIA_HTTP),
      aggregationTemporality: AggregationTemporality.CUMULATIVE,
      dataPointType: DataPointType.HISTOGRAM,
      dataPoints: [
        punto("/sucesos", 200, histograma([0.1, 0.3, 0.5], [9, 0, 0, 0], 0.01, 0.09)),
        punto("/sucesos", 500, histograma([0.1, 0.3, 0.5], [0, 0, 1, 0], 0.4, 0.4)),
        punto("/salud", 200, { buckets: { boundaries: [0.1, 0.3, 0.5], counts: [2, 0, 0, 0] }, count: 2 }),
        punto("/salud", 200, histograma([0.1, 0.3, 0.5], [2, 0, 0, 0], 0.01, 0.02)),
      ],
    };
    const otra: MetricData = {
      descriptor: descriptor("crm.relojes.vencidos"),
      aggregationTemporality: AggregationTemporality.CUMULATIVE,
      dataPointType: DataPointType.GAUGE,
      dataPoints: [{ attributes: { modulo: "sucesos" }, startTime: [0, 0], endTime: [1, 0], value: 3 }],
    };

    const latencias = latenciasPorRuta(metricas(otra, latencia));
    expect([...latencias.keys()].sort()).toEqual(["GET /salud", "GET /sucesos"]);
    expect(latencias.get("GET /sucesos")?.cantidad).toBe(10);
    // El p95 de 10 mediciones cae a mitad de la décima, la del 500, en (0.3, 0.5] recortado por el máximo 0.4.
    expect(latencias.get("GET /sucesos")?.p95).toBeCloseTo(0.35, 5);
    expect(latencias.get("GET /salud")?.cantidad).toBe(4);
    expect(latencias.get("GET /salud")?.p95).toBeLessThanOrEqual(0.1);
  });
});
