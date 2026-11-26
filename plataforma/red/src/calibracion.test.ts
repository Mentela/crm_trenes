import { ErrorDeDominio } from "@crm/nucleo";
import { describe, expect, it } from "vitest";
import { fraccionAKm, kmAFraccion, type PuntoFijo } from "./calibracion.ts";

// Ramal de 10 km de eje calibrado con puntos fijos que no están equiespaciados sobre la geometría.
const ascendente: PuntoFijo[] = [
  { km: 100, fraccion: 0 },
  { km: 102, fraccion: 0.25 },
  { km: 104, fraccion: 0.4 },
  { km: 110, fraccion: 1 },
];

// Anexo III: hay ramales cuyas progresivas decrecen en el sentido en que se dibujó la geometría.
const descendente: PuntoFijo[] = [
  { km: 50, fraccion: 0.1 },
  { km: 45, fraccion: 0.5 },
  { km: 40, fraccion: 0.9 },
];

const codigoDe = (accion: () => unknown) => {
  try {
    accion();
  } catch (error) {
    return error instanceof ErrorDeDominio ? error.codigo : "otro";
  }
  return "sin-error";
};

describe("calibración del eje por puntos fijos", () => {
  it("REQ-PLA-007: interpola linealmente el km entre los dos puntos fijos que lo rodean", () => {
    expect(kmAFraccion(101, ascendente)).toBeCloseTo(0.125, 12);
    expect(kmAFraccion(103, ascendente)).toBeCloseTo(0.325, 12);
    expect(kmAFraccion(107, ascendente)).toBeCloseTo(0.7, 12);
    expect(kmAFraccion(104, ascendente)).toBeCloseTo(0.4, 12);
  });

  it("REQ-PLA-007: la conversión inversa devuelve el mismo km", () => {
    for (const km of [100, 100.5, 101.999, 104, 105.25, 110]) {
      expect(fraccionAKm(kmAFraccion(km, ascendente), ascendente)).toBeCloseTo(km, 9);
    }
  });

  it("REQ-PLA-007: fuera de los puntos fijos extrapola con el intervalo extremo", () => {
    expect(kmAFraccion(99, ascendente)).toBeCloseTo(-0.125, 12);
    expect(fraccionAKm(0.05, descendente)).toBeCloseTo(50.625, 12);
    expect(fraccionAKm(0.95, descendente)).toBeCloseTo(39.375, 12);
    expect(kmAFraccion(111, ascendente)).toBeCloseTo(1.1, 12);
  });

  it("REQ-PLA-007: acepta progresivas que decrecen a lo largo del eje", () => {
    expect(kmAFraccion(47.5, descendente)).toBeCloseTo(0.3, 12);
    expect(kmAFraccion(41, descendente)).toBeCloseTo(0.82, 12);
    expect(fraccionAKm(0.7, descendente)).toBeCloseTo(42.5, 12);
  });

  it("no depende del orden en que llegan los puntos fijos", () => {
    const desordenados = [ascendente[2], ascendente[0], ascendente[3], ascendente[1]] as PuntoFijo[];
    expect(kmAFraccion(103, desordenados)).toBeCloseTo(0.325, 12);
  });

  it("rechaza una calibración que no avanza siempre en el mismo sentido", () => {
    const quebrada: PuntoFijo[] = [
      { km: 10, fraccion: 0 },
      { km: 12, fraccion: 0.3 },
      { km: 11, fraccion: 0.6 },
    ];
    expect(codigoDe(() => kmAFraccion(11.5, quebrada))).toBe("calibracion-invalida");
    const repetida: PuntoFijo[] = [
      { km: 10, fraccion: 0.2 },
      { km: 11, fraccion: 0.2 },
    ];
    expect(codigoDe(() => fraccionAKm(0.2, repetida))).toBe("calibracion-invalida");
    const kmRepetido: PuntoFijo[] = [
      { km: 10, fraccion: 0.2 },
      { km: 10, fraccion: 0.4 },
    ];
    expect(codigoDe(() => fraccionAKm(0.3, kmRepetido))).toBe("calibracion-invalida");
  });

  it("rechaza una calibración con menos de dos puntos fijos o valores no finitos", () => {
    expect(codigoDe(() => kmAFraccion(10, [{ km: 10, fraccion: 0 }]))).toBe("calibracion-invalida");
    expect(codigoDe(() => kmAFraccion(10, [...ascendente, { km: Number.NaN, fraccion: 0.5 }]))).toBe(
      "calibracion-invalida",
    );
    expect(codigoDe(() => kmAFraccion(Number.POSITIVE_INFINITY, ascendente))).toBe("ubicacion-invalida");
    expect(codigoDe(() => fraccionAKm(Number.NaN, ascendente))).toBe("ubicacion-invalida");
  });
});
