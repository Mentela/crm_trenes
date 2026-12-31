// Reglas puras de las designaciones (ADR 0012, punto 2), con «hoy» como parámetro.
import { describe, expect, it } from "vitest";
import { cambiarVigencia, estaVigente, exigirQueNoSeaPropia } from "./designaciones.ts";

const HOY = "2027-04-10";
const designacion = (vigenteDesde: string, vigenteHasta: string | null = null, revocadaEn: string | null = null) => ({
  vigenteDesde,
  vigenteHasta,
  revocadaEn,
});

describe("vigencia de una designación", () => {
  it.each([
    ["sin fin", designacion("2027-04-01"), true],
    ["el primer día", designacion(HOY), true],
    ["el último día", designacion("2027-04-01", HOY), true],
    ["antes de empezar", designacion("2027-04-11"), false],
    ["vencida", designacion("2027-04-01", "2027-04-09"), false],
    ["revocada", designacion("2027-04-01", null, "2027-04-10T10:00:00.000Z"), false],
  ])("REQ-BOL-001: %s", (_, d, esperado) => {
    expect(estaVigente(d, HOY)).toBe(esperado);
  });

  it("REQ-BOL-001: la que no empezó se puede correr, nunca a un día que ya pasó", () => {
    const futura = designacion("2027-05-01", "2027-05-31");
    expect(cambiarVigencia(futura, { vigenteDesde: "2027-04-20" }, HOY)).toEqual({
      vigenteDesde: "2027-04-20",
      vigenteHasta: "2027-05-31",
    });
    expect(cambiarVigencia(futura, { vigenteHasta: null }, HOY).vigenteHasta).toBeNull();
    for (const cambio of [{ vigenteDesde: "2027-04-09" }, { vigenteDesde: "2027-06-01" }, { vigenteHasta: "x" }]) {
      expect(() => cambiarVigencia(futura, cambio, HOY)).toThrow(expect.objectContaining({ estado: 422 }));
    }
  });

  it("REQ-BOL-001: la propia se reconoce con otras mayúsculas o espacios", () => {
    for (const id of ["u-1", "U-1", " u-1 "]) {
      expect(() => exigirQueNoSeaPropia("u-1", id)).toThrow(expect.objectContaining({ estado: 403 }));
    }
    expect(() => exigirQueNoSeaPropia("u-1", "u-10")).not.toThrow();
    // Letra por letra, como la compara la base: la sigma final y la «İ» turca tampoco cambian quién es.
    for (const [a, b] of [
      ["u-σ", "U-Σ"],
      ["u-i", "U-İ"],
    ] as const) {
      expect(() => exigirQueNoSeaPropia(a, b)).toThrow(expect.objectContaining({ estado: 403 }));
    }
  });
});
