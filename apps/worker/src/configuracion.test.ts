import { describe, expect, it } from "vitest";
import { BASE_DE_DESARROLLO, ErrorDeConfiguracion, leerConfiguracion } from "./configuracion.ts";

describe("configuración del worker", () => {
  it("en desarrollo, sin DATABASE_URL, usa la base de docker compose", () => {
    const configuracion = leerConfiguracion({});
    expect(configuracion).toEqual({
      produccion: false,
      databaseUrl: BASE_DE_DESARROLLO,
      despachoCadaMs: 1000,
      sondeoSegundos: 2,
      cronSegundos: 30,
      apagadoMaxMs: 30_000,
      nivelDeLog: "info",
    });
    expect(BASE_DE_DESARROLLO).toBe("postgres://crm:crm@localhost:5432/crm");
  });

  it("toma los valores del entorno", () => {
    const configuracion = leerConfiguracion({
      NODE_ENV: "production",
      DATABASE_URL: "postgres://usuario:clave@base:5432/crm",
      WORKER_DESPACHO_MS: "500",
      WORKER_SONDEO_S: "0.5",
      WORKER_CRON_S: "10",
      WORKER_APAGADO_MS: "5000",
      LOG_LEVEL: "warn",
    });
    expect(configuracion).toEqual({
      produccion: true,
      databaseUrl: "postgres://usuario:clave@base:5432/crm",
      despachoCadaMs: 500,
      sondeoSegundos: 0.5,
      cronSegundos: 10,
      apagadoMaxMs: 5000,
      nivelDeLog: "warn",
    });
  });

  it("arranca con un error claro si falta DATABASE_URL en producción", () => {
    expect(() => leerConfiguracion({ NODE_ENV: "production" })).toThrow(ErrorDeConfiguracion);
    expect(() => leerConfiguracion({ NODE_ENV: "production" })).toThrow(/DATABASE_URL/);
  });

  it("rechaza valores inválidos y los nombra todos juntos", () => {
    let error: unknown;
    try {
      leerConfiguracion({
        DATABASE_URL: "no es una url",
        WORKER_DESPACHO_MS: "rápido",
        WORKER_CRON_S: "60",
        WORKER_APAGADO_MS: "-1",
        LOG_LEVEL: "charla",
      });
    } catch (e) {
      error = e;
    }
    expect(error).toBeInstanceOf(ErrorDeConfiguracion);
    const mensaje = (error as Error).message;
    for (const variable of ["DATABASE_URL", "WORKER_DESPACHO_MS", "WORKER_CRON_S", "WORKER_APAGADO_MS", "LOG_LEVEL"]) {
      expect(mensaje).toContain(variable);
    }
  });

  it("el mensaje de error nombra la variable sin mostrar su valor (la clave de la base)", () => {
    expect(() => leerConfiguracion({ DATABASE_URL: "mysql://u:secreta@base/crm" })).toThrow(
      "Configuración inválida del worker:\n  - DATABASE_URL: tiene que ser una URL postgres:// o postgresql://",
    );
  });

  it("REQ-PLA-003: lee DATABASE_URL_MIGRACION, que es opcional", () => {
    expect(leerConfiguracion({}).databaseUrlMigracion).toBeUndefined();
    expect(
      leerConfiguracion({ DATABASE_URL_MIGRACION: "postgres://crm_migrador:clave@base:5432/crm" }).databaseUrlMigracion,
    ).toBe("postgres://crm_migrador:clave@base:5432/crm");
  });

  it("REQ-PLA-003: rechaza una DATABASE_URL_MIGRACION que no es postgres sin mostrar su valor", () => {
    expect(() => leerConfiguracion({ DATABASE_URL_MIGRACION: "mysql://u:secreta@base/crm" })).toThrow(
      "Configuración inválida del worker:\n  - DATABASE_URL_MIGRACION: tiene que ser una URL postgres:// o postgresql://",
    );
  });
});
