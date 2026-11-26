import { ExportResultCode } from "@opentelemetry/core";
import { MetricReader } from "@opentelemetry/sdk-metrics";
import { InMemorySpanExporter, type SpanExporter } from "@opentelemetry/sdk-trace-base";
import { describe, expect, it } from "vitest";
import { iniciarObservabilidad } from "./observabilidad.ts";
import { observabilidadDePrueba } from "./pruebas.ts";
import { trazarTarea } from "./tareas.ts";

class Lector extends MetricReader {
  protected override async onForceFlush(): Promise<void> {}
  protected override async onShutdown(): Promise<void> {}
}

describe("ciclo de vida de la observabilidad", () => {
  it("con solo un lector de métricas mide sin exportar trazas", async () => {
    const lector = new Lector();
    const obs = iniciarObservabilidad({ servicio: "worker", lectorDeMetricas: lector });
    expect(obs.activa).toBe(true);
    await trazarTarea(obs, "x", async () => undefined);
    const { resourceMetrics } = await lector.collect();
    const nombres = resourceMetrics.scopeMetrics.flatMap((s) => s.metrics.map((m) => m.descriptor.name));
    expect(nombres).toContain("crm.tarea.duracion");
    await obs.apagar();
  });

  it("con solo un exportador de trazas traza sin medir", async () => {
    const exportador = new InMemorySpanExporter();
    const obs = iniciarObservabilidad({ servicio: "worker", exportadorDeTrazas: exportador });
    await trazarTarea(obs, "x", async () => undefined);
    await obs.forzarEnvio();
    expect(exportador.getFinishedSpans().map((s) => s.name)).toEqual(["tarea x"]);
    await obs.apagar();
  });

  it("un exportador propio que falla tampoco rompe: forzarEnvio y apagar avisan y resuelven", async () => {
    const fallas: unknown[] = [];
    const roto: SpanExporter = {
      export: (_spans, listo) => listo({ code: ExportResultCode.FAILED, error: new Error("sin colector") }),
      shutdown: async () => {},
    };
    const obs = iniciarObservabilidad({ servicio: "api", exportadorDeTrazas: roto, alFallar: (e) => fallas.push(e) });
    await trazarTarea(obs, "x", async () => undefined);
    await expect(obs.forzarEnvio()).resolves.toBeUndefined();
    expect(fallas.map(String)).toEqual(["Error: sin colector"]);
    await expect(obs.apagar()).resolves.toBeUndefined();
  });

  it("apagar es idempotente y lo que llega después no rompe", async () => {
    const prueba = observabilidadDePrueba("api");
    const primero = prueba.obs.apagar();
    expect(prueba.obs.apagar()).toBe(primero);
    await primero;
    await expect(prueba.obs.forzarEnvio()).resolves.toBeUndefined();
    await expect(trazarTarea(prueba.obs, "tarde", async () => 1)).resolves.toBe(1);
  });

  it("la observabilidad de prueba no esconde los errores al recolectar", async () => {
    const prueba = observabilidadDePrueba("api");
    prueba.obs.meter.createObservableGauge("roto").addCallback(() => {
      throw new Error("lectura rota");
    });
    await expect(prueba.metricas()).rejects.toThrow(AggregateError);
    await prueba.obs.apagar();
  });
});
