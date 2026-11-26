import { SpanKind, SpanStatusCode } from "@opentelemetry/api";
import { DataPointType } from "@opentelemetry/sdk-metrics";
import { describe, expect, it } from "vitest";
import { iniciarObservabilidad } from "./observabilidad.ts";
import { observabilidadDePrueba } from "./pruebas.ts";
import { trazarTarea } from "./tareas.ts";

describe("trazas de las tareas del worker", () => {
  it("cada ejecución es una traza con su traceId, que la tarea recibe para sus logs", async () => {
    const prueba = observabilidadDePrueba("worker");
    try {
      let visto = "";
      const resultado = await trazarTarea(prueba.obs, "despachar-outbox", async ({ traceId }) => {
        visto = traceId;
        return 3;
      });
      expect(resultado).toBe(3);
      await prueba.obs.forzarEnvio();
      const [span] = prueba.spans();
      expect(span?.name).toBe("tarea despachar-outbox");
      expect(span?.kind).toBe(SpanKind.CONSUMER);
      expect(span?.spanContext().traceId).toBe(visto);
      expect(span?.resource.attributes["service.name"]).toBe("worker");
    } finally {
      await prueba.obs.apagar();
    }
  });

  it("una tarea que falla deja la traza con error, mide la duración y propaga el error", async () => {
    const prueba = observabilidadDePrueba("worker");
    try {
      await expect(
        trazarTarea(prueba.obs, "vencer-relojes", async () => {
          throw new Error("sin base");
        }),
      ).rejects.toThrow("sin base");
      await trazarTarea(prueba.obs, "vencer-relojes", async () => undefined);

      await prueba.obs.forzarEnvio();
      const [fallida, exitosa] = prueba.spans();
      expect(fallida?.status.code).toBe(SpanStatusCode.ERROR);
      expect(exitosa?.status.code).toBe(SpanStatusCode.UNSET);

      const metrica = (await prueba.metricas()).scopeMetrics
        .flatMap((s) => s.metrics)
        .find((m) => m.descriptor.name === "crm.tarea.duracion");
      expect(metrica?.dataPointType).toBe(DataPointType.HISTOGRAM);
      const resultados = metrica?.dataPoints.map((p) => p.attributes) ?? [];
      expect(resultados).toEqual(
        expect.arrayContaining([
          { tarea: "vencer-relojes", resultado: "error" },
          { tarea: "vencer-relojes", resultado: "ok" },
        ]),
      );
    } finally {
      await prueba.obs.apagar();
    }
  });

  it("sin exportador la tarea corre igual y recibe un traceId propio", async () => {
    const obs = iniciarObservabilidad({ servicio: "worker" });
    const ids = await Promise.all([
      trazarTarea(obs, "x", async ({ traceId }) => traceId),
      trazarTarea(obs, "x", async ({ traceId }) => traceId),
    ]);
    for (const id of ids) expect(id).toMatch(/^[0-9a-f]{32}$/);
    expect(ids[0]).not.toBe(ids[1]);
    await obs.apagar();
  });
});
