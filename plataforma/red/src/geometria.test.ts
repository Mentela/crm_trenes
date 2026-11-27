import { ErrorDeDominio } from "@crm/nucleo";
import { describe, expect, it } from "vitest";
import { epsgPosgar07, fajaPosgar07, fajaPosgar07DeX, lineaWgs84, puntoWgs84 } from "./geometria.ts";

const errorDe = (accion: () => unknown) => {
  try {
    accion();
  } catch (error) {
    return error instanceof ErrorDeDominio ? { codigo: error.codigo, errores: error.errores } : error;
  }
  return null;
};

describe("geometrías WGS84 para escribir", () => {
  it("rechaza una línea de menos de dos vértices", () => {
    expect(errorDe(() => lineaWgs84([[-60, -32]]))).toMatchObject({ codigo: "ubicacion-invalida" });
  });

  it("señala el vértice y la componente fuera de rango", () => {
    expect(
      errorDe(() =>
        lineaWgs84([
          [-60, -32],
          [-200, -32],
        ]),
      ),
    ).toEqual({
      codigo: "ubicacion-invalida",
      errores: [{ campo: "vertices[1].lon", mensaje: "La longitud va de -180 a 180 grados" }],
    });
    expect(errorDe(() => puntoWgs84({ lon: -60, lat: Number.NaN }))).toEqual({
      codigo: "ubicacion-invalida",
      errores: [{ campo: "wgs84.lat", mensaje: "La latitud va de -90 a 90 grados" }],
    });
  });
});

describe("faja POSGAR 07 (técnico 25.2.14.2: Gauss-Krüger, fajas de 3° con meridianos centrales de 72° O a 54° O)", () => {
  it("REQ-RED-024: elige la faja cuyo meridiano central está más cerca de la longitud", () => {
    expect(fajaPosgar07(-72)).toBe(1);
    expect(fajaPosgar07(-68.83)).toBe(2); // Mendoza
    expect(fajaPosgar07(-65.4)).toBe(3); // Salta
    expect(fajaPosgar07(-64)).toBe(4);
    expect(fajaPosgar07(-60)).toBe(5);
    expect(fajaPosgar07(-58.4)).toBe(6); // Buenos Aires
    expect(fajaPosgar07(-54)).toBe(7);
  });

  it("REQ-RED-024: en el límite entre dos fajas va la del este, y fuera del país la faja extrema", () => {
    expect(fajaPosgar07(-61.5)).toBe(5);
    expect(fajaPosgar07(-61.500001)).toBe(4);
    expect(fajaPosgar07(-58.5)).toBe(6);
    expect(fajaPosgar07(-75)).toBe(1);
    expect(fajaPosgar07(-50)).toBe(7);
  });

  it("REQ-RED-024: cada faja tiene su EPSG, de 5343 (faja 1) a 5349 (faja 7)", () => {
    expect(([1, 2, 3, 4, 5, 6, 7] as const).map(epsgPosgar07)).toEqual([5343, 5344, 5345, 5346, 5347, 5348, 5349]);
  });

  it("REQ-RED-024: la faja de una coordenada x sale del prefijo de su falso este", () => {
    expect(fajaPosgar07DeX(5_500_000)).toBe(5);
    expect(fajaPosgar07DeX(2_412_345.6)).toBe(2);
    expect(errorDe(() => fajaPosgar07DeX(8_500_000))).toMatchObject({ codigo: "ubicacion-invalida" });
    expect(errorDe(() => fajaPosgar07DeX(500_000))).toMatchObject({ codigo: "ubicacion-invalida" });
    expect(errorDe(() => fajaPosgar07(Number.NaN))).toMatchObject({ codigo: "ubicacion-invalida" });
  });
});
