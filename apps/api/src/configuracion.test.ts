import { describe, expect, it } from "vitest";
import { BASE_DE_DESARROLLO, ErrorDeConfiguracion, leerConfiguracion } from "./configuracion.ts";

describe("configuración de la API", () => {
  it("en desarrollo, sin variables, usa la base de docker compose y el realm local", () => {
    expect(leerConfiguracion({})).toEqual({
      produccion: false,
      databaseUrl: BASE_DE_DESARROLLO,
      puerto: 4100,
      host: "0.0.0.0",
      oidc: { emisor: "http://localhost:8080/realms/crm", audiencia: "crm-api" },
      apagadoMaxMs: 10_000,
      nivelDeLog: "info",
    });
  });

  it("toma los valores del entorno", () => {
    expect(
      leerConfiguracion({
        NODE_ENV: "production",
        DATABASE_URL: "postgres://usuario:clave@base:5432/crm",
        PUERTO_API: "8080",
        HOST_API: "127.0.0.1",
        OIDC_EMISOR: "https://identidad.ejemplo.ar/realms/crm",
        OIDC_AUDIENCIA: "crm-api",
        API_APAGADO_MS: "5000",
        LOG_LEVEL: "warn",
      }),
    ).toEqual({
      produccion: true,
      databaseUrl: "postgres://usuario:clave@base:5432/crm",
      puerto: 8080,
      host: "127.0.0.1",
      oidc: { emisor: "https://identidad.ejemplo.ar/realms/crm", audiencia: "crm-api" },
      apagadoMaxMs: 5000,
      nivelDeLog: "warn",
    });
  });

  it("una variable vacía cuenta como ausente", () => {
    expect(leerConfiguracion({ PUERTO_API: "", LOG_LEVEL: "" })).toMatchObject({ puerto: 4100, nivelDeLog: "info" });
  });

  it("arranca con un error claro si falta una variable obligatoria en producción, y las nombra todas", () => {
    let error: unknown;
    try {
      leerConfiguracion({ NODE_ENV: "production" });
    } catch (e) {
      error = e;
    }
    expect(error).toBeInstanceOf(ErrorDeConfiguracion);
    expect((error as Error).message).toBe(
      "Configuración inválida de la API:\n" +
        "  - DATABASE_URL: obligatoria en producción\n" +
        "  - OIDC_EMISOR: obligatoria en producción\n" +
        "  - OIDC_AUDIENCIA: obligatoria en producción",
    );
    expect((error as ErrorDeConfiguracion).problemas).toHaveLength(3);
  });

  it("rechaza valores inválidos y los nombra todos juntos", () => {
    let error: unknown;
    try {
      leerConfiguracion({
        DATABASE_URL: "no es una url",
        PUERTO_API: "70000",
        OIDC_EMISOR: "ftp://identidad",
        API_APAGADO_MS: "rápido",
        LOG_LEVEL: "charla",
      });
    } catch (e) {
      error = e;
    }
    expect(error).toBeInstanceOf(ErrorDeConfiguracion);
    const mensaje = (error as Error).message;
    for (const variable of ["DATABASE_URL", "PUERTO_API", "OIDC_EMISOR", "API_APAGADO_MS", "LOG_LEVEL"]) {
      expect(mensaje).toContain(`  - ${variable}: `);
    }
  });

  it("el mensaje nombra la variable sin mostrar su valor (la clave de la base)", () => {
    expect(() => leerConfiguracion({ DATABASE_URL: "mysql://u:secreta@base/crm" })).toThrow(
      "Configuración inválida de la API:\n  - DATABASE_URL: tiene que ser una URL postgres:// o postgresql://",
    );
  });

  it("REQ-PLA-003: lee la credencial del migrador (DATABASE_URL_MIGRACION), que es opcional", () => {
    expect(
      leerConfiguracion({ DATABASE_URL_MIGRACION: "postgres://migrador:clave@base:5432/crm" }).databaseUrlMigracion,
    ).toBe("postgres://migrador:clave@base:5432/crm");
    expect(leerConfiguracion({}).databaseUrlMigracion).toBeUndefined();
    expect(leerConfiguracion({ DATABASE_URL_MIGRACION: "" }).databaseUrlMigracion).toBeUndefined();
  });

  it("REQ-PLA-003: una DATABASE_URL_MIGRACION inválida se nombra sin mostrar su valor", () => {
    expect(() => leerConfiguracion({ DATABASE_URL_MIGRACION: "mysql://u:secreta@base/crm" })).toThrow(
      "Configuración inválida de la API:\n  - DATABASE_URL_MIGRACION: tiene que ser una URL postgres:// o postgresql://",
    );
  });
});
