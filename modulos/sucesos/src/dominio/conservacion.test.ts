import { describe, expect, it } from "vitest";
import { ANIOS_DE_CONSERVACION, conservarHasta } from "./conservacion.ts";

describe("fecha de conservación de los registros de sucesos", () => {
  it("REQ-SUC-016: se conservan hasta el fin de la concesión más 10 años (contrato 24.3.3)", () => {
    expect(ANIOS_DE_CONSERVACION).toBe(10);
    expect(conservarHasta({ finDeConcesion: "2077-02-28" })).toBe("2087-02-28");
  });

  it("REQ-SUC-016: el plazo es configurable cuando la ley aplicable pide uno mayor (técnico 8.4.1.1)", () => {
    expect(conservarHasta({ finDeConcesion: "2077-02-28", aniosDeConservacion: 20 })).toBe("2097-02-28");
  });

  it("REQ-SUC-016: nunca menos de 10 años después del fin de la concesión", () => {
    expect(() => conservarHasta({ finDeConcesion: "2077-02-28", aniosDeConservacion: 9 })).toThrow(
      /no menos de 10 años/,
    );
    expect(() => conservarHasta({ finDeConcesion: "2077-02-28", aniosDeConservacion: 10.5 })).toThrow(
      /no menos de 10 años/,
    );
  });

  it("REQ-SUC-016: un 29 de febrero que no existe al final pasa al 1 de marzo, nunca un día antes", () => {
    expect(conservarHasta({ finDeConcesion: "2076-02-29" })).toBe("2086-03-01");
    expect(conservarHasta({ finDeConcesion: "2076-02-29", aniosDeConservacion: 12 })).toBe("2088-02-29");
  });

  it("un fin de la concesión mal escrito es un error de configuración, no una fecha inventada", () => {
    for (const malo of ["2077-02-30", "28/02/2077", "", "2077-2-28"]) {
      expect(() => conservarHasta({ finDeConcesion: malo })).toThrow(/Fin de la concesión inválido/);
    }
  });
});
