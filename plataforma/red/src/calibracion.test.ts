import { ErrorDeDominio } from "@crm/nucleo";
import { describe, expect, it } from "vitest";
import { fraccionEnKm, kmEnFraccion, type PuntoDeCalibracion } from "./calibracion.ts";

// Eje de 1.000 unidades con progresivas históricas: el km 100 está al principio y el km 110 cae a 0,4 del eje.
const puntos: PuntoDeCalibracion[] = [
  { km: 110, fraccion: 0.4 },
  { km: 100, fraccion: 0 },
  { km: 115, fraccion: 0.9 },
];

const codigoDe = (trabajo: () => unknown) => {
  try {
    trabajo();
  } catch (error) {
    if (error instanceof ErrorDeDominio) return error.codigo;
    throw error;
  }
  return "sin error";
};

describe("calibración del eje por puntos fijos", () => {
  it("REQ-PLA-007: interpola linealmente entre los dos puntos fijos que rodean al km", () => {
    expect(fraccionEnKm("F1", puntos, 100)).toBe(0);
    expect(fraccionEnKm("F1", puntos, 105)).toBeCloseTo(0.2, 12);
    expect(fraccionEnKm("F1", puntos, 112.5)).toBeCloseTo(0.65, 12);
    expect(kmEnFraccion("F1", puntos, 0.65)).toBeCloseTo(112.5, 12);
    expect(kmEnFraccion("F1", puntos, 0.4)).toBeCloseTo(110, 12);
  });

  it("REQ-PLA-007: más allá del último punto fijo extrapola con el último intervalo hasta el final del eje", () => {
    // Último intervalo: 5 km en 0,5 del eje → 0,1 de eje por km; el eje termina en el km 116.
    expect(fraccionEnKm("F1", puntos, 116)).toBeCloseTo(1, 12);
    expect(kmEnFraccion("F1", puntos, 1)).toBeCloseTo(116, 12);
  });

  it("un km fuera del eje no se ubica: no se inventan coordenadas más allá de la geometría", () => {
    expect(codigoDe(() => fraccionEnKm("F1", puntos, 116.5))).toBe("km-fuera-del-ramal");
    expect(codigoDe(() => fraccionEnKm("F1", puntos, 99.9))).toBe("km-fuera-del-ramal");
    expect(() => fraccionEnKm("F1", puntos, 120)).toThrow("El ramal F1 va del km 100,000 al km 116,000");
  });

  it("sin dos puntos fijos el ramal no está calibrado", () => {
    expect(codigoDe(() => fraccionEnKm("F1", [{ km: 100, fraccion: 0 }], 100))).toBe("ramal-sin-calibrar");
    expect(codigoDe(() => kmEnFraccion("F1", [], 0.5))).toBe("ramal-sin-calibrar");
  });

  it("REQ-PLA-007: acepta progresivas que decrecen en el sentido del eje (técnico anexo III, ramal F1)", () => {
    const descendentes = [
      { km: 230, fraccion: 0 },
      { km: 220, fraccion: 0.5 },
      { km: 215, fraccion: 0.75 },
    ];
    expect(fraccionEnKm("F1", descendentes, 225)).toBeCloseTo(0.25, 12);
    expect(fraccionEnKm("F1", descendentes, 210)).toBeCloseTo(1, 12);
    expect(kmEnFraccion("F1", descendentes, 0.6)).toBeCloseTo(218, 12);
    expect(() => fraccionEnKm("F1", descendentes, 231)).toThrow("El ramal F1 va del km 210,000 al km 230,000");
  });

  it("rechaza una calibración en la que el km no avanza siempre en el mismo sentido que el eje", () => {
    const zigzag = [
      { km: 100, fraccion: 0 },
      { km: 110, fraccion: 0.5 },
      { km: 105, fraccion: 0.8 },
    ];
    expect(codigoDe(() => fraccionEnKm("F1", zigzag, 105))).toBe("calibracion-no-monotona");
    const mismoKm = [
      { km: 100, fraccion: 0.1 },
      { km: 100, fraccion: 0.2 },
    ];
    expect(codigoDe(() => kmEnFraccion("F1", mismoKm, 0.2))).toBe("calibracion-no-monotona");
    const repetidos = [
      { km: 100, fraccion: 0.2 },
      { km: 110, fraccion: 0.2 },
    ];
    expect(codigoDe(() => kmEnFraccion("F1", repetidos, 0.2))).toBe("calibracion-no-monotona");
  });

  it("rechaza km o fracciones que no son números finitos", () => {
    expect(codigoDe(() => fraccionEnKm("F1", puntos, Number.NaN))).toBe("ubicacion-invalida");
    expect(codigoDe(() => kmEnFraccion("F1", puntos, Number.POSITIVE_INFINITY))).toBe("ubicacion-invalida");
    expect(codigoDe(() => kmEnFraccion("F1", puntos, 1.5))).toBe("ubicacion-invalida");
  });
});
