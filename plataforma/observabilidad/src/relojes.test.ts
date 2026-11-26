import type { ResourceMetrics } from "@opentelemetry/sdk-metrics";
import { describe, expect, it } from "vitest";
import { iniciarObservabilidad } from "./observabilidad.ts";
import { observabilidadDePrueba } from "./pruebas.ts";
import { observarRelojesVencidos } from "./relojes.ts";

function puntos(metricas: ResourceMetrics) {
  const metrica = metricas.scopeMetrics
    .flatMap((s) => s.metrics)
    .find((m) => m.descriptor.name === "crm.relojes.vencidos");
  return (metrica?.dataPoints ?? []).map((p) => ({ ...p.attributes, cantidad: p.value }));
}

describe("métrica de relojes vencidos", () => {
  it("informa cuántos relojes vencidos tiene cada módulo en cada lectura", async () => {
    const prueba = observabilidadDePrueba("worker");
    try {
      let vencidos = [
        { modulo: "sucesos", cantidad: 2 },
        { modulo: "regulatorio", cantidad: 0 },
      ];
      observarRelojesVencidos(prueba.obs, async () => vencidos);
      expect(puntos(await prueba.metricas())).toEqual(
        expect.arrayContaining([
          { modulo: "sucesos", cantidad: 2 },
          { modulo: "regulatorio", cantidad: 0 },
        ]),
      );

      vencidos = [{ modulo: "sucesos", cantidad: 5 }];
      expect(puntos(await prueba.metricas())).toEqual(expect.arrayContaining([{ modulo: "sucesos", cantidad: 5 }]));
    } finally {
      await prueba.obs.apagar();
    }
  });

  it("si la lectura falla, se informa y la recolección del resto de las métricas sigue", async () => {
    const prueba = observabilidadDePrueba("worker");
    const fallas: unknown[] = [];
    try {
      observarRelojesVencidos(
        prueba.obs,
        async () => {
          throw new Error("base caída");
        },
        (error) => fallas.push(error),
      );
      const metricas = await prueba.metricas();
      expect(puntos(metricas)).toEqual([]);
      expect(fallas).toHaveLength(1);
    } finally {
      await prueba.obs.apagar();
    }
  });

  it("dejar de observar saca la lectura; sin exportador no lee nunca", async () => {
    const prueba = observabilidadDePrueba("worker");
    let lecturas = 0;
    const dejar = observarRelojesVencidos(prueba.obs, () => {
      lecturas++;
      return [{ modulo: "sucesos", cantidad: 1 }];
    });
    await prueba.metricas();
    dejar();
    await prueba.metricas();
    expect(lecturas).toBe(1);
    await prueba.obs.apagar();

    const apagada = iniciarObservabilidad({ servicio: "worker" });
    observarRelojesVencidos(apagada, () => {
      lecturas++;
      return [];
    })();
    await apagada.forzarEnvio();
    expect(lecturas).toBe(1);
  });
});
