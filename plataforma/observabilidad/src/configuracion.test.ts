import { describe, expect, it } from "vitest";
import { configuracionDesdeEntorno } from "./configuracion.ts";

describe("configuración de la observabilidad desde el entorno", () => {
  it("sin OTEL_EXPORTER_OTLP_ENDPOINT no hay exportador (así corren los tests)", () => {
    expect(configuracionDesdeEntorno({}, "api")).toEqual({ servicio: "api" });
    expect(configuracionDesdeEntorno({ OTEL_EXPORTER_OTLP_ENDPOINT: "  " }, "api")).toEqual({ servicio: "api" });
  });

  it("con OTEL_EXPORTER_OTLP_ENDPOINT exporta por OTLP/HTTP, con el intervalo de métricas por defecto", () => {
    expect(configuracionDesdeEntorno({ OTEL_EXPORTER_OTLP_ENDPOINT: "http://colector:4318/" }, "worker")).toEqual({
      servicio: "worker",
      otlp: { endpoint: "http://colector:4318", intervaloMetricasMs: 60_000 },
    });
  });

  it("respeta OTEL_SERVICE_NAME y OTEL_METRIC_EXPORT_INTERVAL", () => {
    const configuracion = configuracionDesdeEntorno(
      {
        OTEL_EXPORTER_OTLP_ENDPOINT: "https://colector.ejemplo",
        OTEL_SERVICE_NAME: "api-staging",
        OTEL_METRIC_EXPORT_INTERVAL: "15000",
      },
      "api",
    );
    expect(configuracion).toEqual({
      servicio: "api-staging",
      otlp: { endpoint: "https://colector.ejemplo", intervaloMetricasMs: 15_000 },
    });
  });

  it("OTEL_SDK_DISABLED=true apaga el exportador aunque haya endpoint", () => {
    const entorno = { OTEL_EXPORTER_OTLP_ENDPOINT: "http://colector:4318", OTEL_SDK_DISABLED: "true" };
    expect(configuracionDesdeEntorno(entorno, "api")).toEqual({ servicio: "api" });
  });

  it("un endpoint inválido falla al arrancar nombrando la variable, sin mostrar su valor", () => {
    for (const valor of ["no-es-una-url", "ftp://colector:21", "http://usuario:clave@colector:4318"]) {
      const intento = () => configuracionDesdeEntorno({ OTEL_EXPORTER_OTLP_ENDPOINT: valor }, "api");
      expect(intento).toThrow(/OTEL_EXPORTER_OTLP_ENDPOINT/);
      try {
        intento();
      } catch (error) {
        expect(String(error)).not.toContain(valor);
      }
    }
  });

  it("un intervalo de métricas que no es un entero positivo falla al arrancar", () => {
    for (const valor of ["0", "-5", "rápido", "1.5"]) {
      expect(() =>
        configuracionDesdeEntorno(
          { OTEL_EXPORTER_OTLP_ENDPOINT: "http://colector:4318", OTEL_METRIC_EXPORT_INTERVAL: valor },
          "api",
        ),
      ).toThrow(/OTEL_METRIC_EXPORT_INTERVAL/);
    }
  });
});
