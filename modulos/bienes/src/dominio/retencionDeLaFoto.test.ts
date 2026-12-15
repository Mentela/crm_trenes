// La retención que exige la conciliación de fotos para dar por guardado un objeto del almacén (T1-285; REQ-BIE-005;
// ADR 0002; técnico 17.2.2). La mínima sale de `retencionMinimaDesde` del almacén real (sin red: es pura), con la
// retención de 1 día del almacén de prueba.
import { configuracionDesdeEntorno, crearAlmacen } from "@crm/archivos";
import { describe, expect, it } from "vitest";
import { retencionSuficiente, TOLERANCIA_DE_LA_RETENCION_MS } from "./retencionDeLaFoto.ts";

const SEGUNDO = 1000;
const almacen = crearAlmacen(
  configuracionDesdeEntorno({ ARCHIVOS_S3_BUCKET: "crm-pruebas-retencion", ARCHIVOS_RETENCION_DIAS: "1" }),
);
const modificadoEn = new Date("2027-03-10T15:00:07Z");
const minima = almacen.retencionMinimaDesde(modificadoEn);
const enCompliance = (bloqueadoHasta: Date) => ({ modoBloqueo: "COMPLIANCE" as const, bloqueadoHasta });

describe("la retención que exige la conciliación de fotos (T1-285)", () => {
  it("REQ-BIE-005: la tolerancia es de 10 minutos", () => {
    expect(TOLERANCIA_DE_LA_RETENCION_MS).toBe(10 * 60 * SEGUNDO);
  });

  it("REQ-BIE-005: bloqueadoHasta igual a retencionMinimaDesde(modificadoEn) menos la tolerancia pasa; un segundo menos, no", () => {
    const enElBorde = new Date(minima.getTime() - TOLERANCIA_DE_LA_RETENCION_MS);
    expect(retencionSuficiente(enCompliance(enElBorde), minima)).toBe(true);
    expect(retencionSuficiente(enCompliance(new Date(enElBorde.getTime() - SEGUNDO)), minima)).toBe(false);
  });

  it("REQ-BIE-005: una subida que cruzó un segundo (modificadoEn un segundo después del ahora de subir) pasa", () => {
    // `subir` calcula `bloqueadoHasta` con su `ahora` antes del PutObject; S3 fija `LastModified` al terminar.
    const ahoraDeSubir = new Date("2027-03-10T15:00:06.400Z");
    const bloqueadoHasta = almacen.retencionMinimaDesde(ahoraDeSubir);
    const terminada = new Date(ahoraDeSubir.getTime() + SEGUNDO);
    expect(bloqueadoHasta.getTime()).toBeLessThan(almacen.retencionMinimaDesde(terminada).getTime());
    expect(retencionSuficiente(enCompliance(bloqueadoHasta), almacen.retencionMinimaDesde(terminada))).toBe(true);
  });

  it("REQ-BIE-005: sin retención o en GOVERNANCE no pasa, aunque la fecha alcance", () => {
    const lejos = new Date(minima.getTime() + 365 * 24 * 60 * 60 * SEGUNDO);
    expect(retencionSuficiente({ modoBloqueo: null, bloqueadoHasta: null }, minima)).toBe(false);
    expect(retencionSuficiente({ modoBloqueo: "GOVERNANCE", bloqueadoHasta: lejos }, minima)).toBe(false);
    expect(retencionSuficiente({ modoBloqueo: "COMPLIANCE", bloqueadoHasta: null }, minima)).toBe(false);
    expect(retencionSuficiente(enCompliance(lejos), minima)).toBe(true);
  });
});
