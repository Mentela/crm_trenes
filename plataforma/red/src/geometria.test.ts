import { ErrorDeDominio } from "@crm/nucleo";
import { describe, expect, it } from "vitest";
import { lineaWgs84, puntoWgs84 } from "./geometria.ts";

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
