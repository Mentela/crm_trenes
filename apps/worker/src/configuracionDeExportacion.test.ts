import { describe, expect, it } from "vitest";
import { ErrorDeConfiguracion } from "./configuracion.ts";
import { AVISO_SIN_EXPORTACION, leerConfiguracionDeExportacion } from "./configuracionDeExportacion.ts";

const COMPLETA = {
  DATABASE_URL_EXPORTACION: "postgres://crm_exportacion:clave@base:5432/crm",
  ARCHIVOS_S3_BUCKET: "crm-archivos",
  ARCHIVOS_EXPORTACIONES_VENCIMIENTO_DIAS: "15",
};

describe("configuración de la exportación completa (ADR 0015)", () => {
  it("REQ-PLA-011: con la credencial de crm_exportacion y el almacén, el trabajo se configura", () => {
    const { exportacion, avisos } = leerConfiguracionDeExportacion({ NODE_ENV: "production", ...COMPLETA });
    expect(avisos).toEqual([]);
    expect(exportacion).toMatchObject({
      databaseUrl: COMPLETA.DATABASE_URL_EXPORTACION,
      archivos: { bucket: "crm-archivos" },
      exportaciones: { vencimientoDias: 15 },
    });
  });

  it("REQ-PLA-011: en producción DATABASE_URL_EXPORTACION y ARCHIVOS_S3_BUCKET son obligatorias", () => {
    const leer = () => leerConfiguracionDeExportacion({ NODE_ENV: "production" });
    expect(leer).toThrow(ErrorDeConfiguracion);
    try {
      leer();
    } catch (error) {
      const { problemas } = error as ErrorDeConfiguracion;
      expect(problemas).toHaveLength(2);
      expect(problemas[0]).toMatch(/^DATABASE_URL_EXPORTACION: obligatoria en producción/);
      expect(problemas[1]).toMatch(/^ARCHIVOS_S3_BUCKET: obligatoria en producción/);
    }
  });

  it("REQ-PLA-011: fuera de producción, sin ellas, el trabajo no se configura y queda el aviso", () => {
    expect(leerConfiguracionDeExportacion({})).toEqual({ exportacion: null, avisos: [AVISO_SIN_EXPORTACION] });
    expect(
      leerConfiguracionDeExportacion({ DATABASE_URL_EXPORTACION: COMPLETA.DATABASE_URL_EXPORTACION }).exportacion,
    ).toBeNull();
  });

  it("rechaza valores inválidos sin mostrar la credencial", () => {
    const leer = () =>
      leerConfiguracionDeExportacion({
        DATABASE_URL_EXPORTACION: "mysql://usuario:clave-secreta@base/crm",
        ARCHIVOS_S3_BUCKET: "crm",
        ARCHIVOS_S3_ACCESS_KEY_ID: "solo-la-clave",
      });
    expect(leer).toThrow(ErrorDeConfiguracion);
    try {
      leer();
    } catch (error) {
      const { problemas, message } = error as ErrorDeConfiguracion;
      expect(problemas).toEqual([
        "DATABASE_URL_EXPORTACION: tiene que ser una URL postgres:// o postgresql://",
        "ARCHIVOS_S3_ACCESS_KEY_ID y ARCHIVOS_S3_SECRET_ACCESS_KEY van juntas",
      ]);
      expect(message).not.toContain("clave-secreta");
    }
  });
});
