import { ErrorDeDominio } from "@crm/nucleo";
import { describe, expect, it } from "vitest";
import { estadoDeIntegridad, validarEvidencia } from "./evidencias.ts";

const AHORA = new Date("2027-07-08T12:00:00-03:00");

const campos = (fn: () => unknown) => {
  try {
    fn();
  } catch (error) {
    if (error instanceof ErrorDeDominio) return error.errores?.map((e) => e.campo);
    throw error;
  }
  throw new Error("No lanzó");
};

describe("evidencia del suceso", () => {
  it("REQ-SUC-010: la hora de captura es un instante que no está en el futuro y el autor es un identificador", () => {
    const enHora = new Date("2027-07-06T10:30:00-03:00");
    expect(() => validarEvidencia({ autor: "usuario:u-1", capturadaEn: enHora }, { ahora: AHORA })).not.toThrow();
    expect(() =>
      validarEvidencia({ autor: "dispositivo:camara-12", capturadaEn: AHORA }, { ahora: AHORA }),
    ).not.toThrow();
    const futura = new Date("2027-07-08T12:00:01-03:00");
    expect(campos(() => validarEvidencia({ autor: "Juan Pérez", capturadaEn: futura }, { ahora: AHORA }))).toEqual([
      "autor",
      "capturadaEn",
    ]);
    const invalida = new Date("x");
    expect(campos(() => validarEvidencia({ autor: "usuario:u-1", capturadaEn: invalida }, { ahora: AHORA }))).toEqual([
      "capturadaEn",
    ]);
  });

  it("REQ-SUC-010: la verificación compara la huella registrada con la recalculada", () => {
    const huella = "a".repeat(64);
    expect(estadoDeIntegridad(huella, huella)).toBe("integra");
    expect(estadoDeIntegridad(huella, "b".repeat(64))).toBe("alterada");
    expect(estadoDeIntegridad(huella, null)).toBe("faltante");
  });
});
