import { ErrorDeDominio } from "@crm/nucleo";
import { describe, expect, it } from "vitest";
import {
  type DatosDeEje,
  estacionesParaCalibrar,
  validarEje,
  validarSistema,
  validarUmbralDeCalibracion,
} from "./eje.ts";

const eje = (cambios: Partial<DatosDeEje> = {}): DatosDeEje => ({
  ramal: "u-troncal",
  vertices: [
    [-58, -31],
    [-58, -31.5],
    [-58.01, -31.9],
  ],
  kmInicial: "200,000",
  kmFinal: 300,
  ...cambios,
});

function errorDe(trabajo: () => unknown) {
  try {
    trabajo();
  } catch (error) {
    if (error instanceof ErrorDeDominio) return error;
    throw error;
  }
  throw new Error("se esperaba un ErrorDeDominio");
}

describe("validarEje", () => {
  it("REQ-RED-024: el eje de un ramal es una línea WGS 84 de al menos dos vértices con el km de cada extremo", () => {
    expect(validarEje(eje())).toEqual({
      ramal: "u-troncal",
      vertices: [
        [-58, -31],
        [-58, -31.5],
        [-58.01, -31.9],
      ],
      kmInicial: 200,
      kmFinal: 300,
    });
    // Progresivas descendentes (técnico anexo III): el primer vértice puede tener el km mayor.
    expect(validarEje(eje({ kmInicial: 300, kmFinal: 200 })).kmInicial).toBe(300);
  });

  it("REQ-RED-024: rechaza un eje sin ramal, con menos de dos vértices, con vértices fuera de rango o con los dos extremos en el mismo km", () => {
    const error = errorDe(() =>
      validarEje({ ramal: "", vertices: [[-58, -31]], kmInicial: 10, kmFinal: "10,000" } as DatosDeEje),
    );
    expect(error.codigo).toBe("eje-invalido");
    expect(error.estado).toBe(422);
    expect(error.errores?.map((e) => e.campo)).toEqual(["ramal", "vertices", "kmFinal"]);

    const fueraDeRango = errorDe(() =>
      validarEje(
        eje({
          vertices: [
            [-58, -31],
            [-200, -31],
            [-58, Number.NaN],
          ],
        }),
      ),
    );
    expect(fueraDeRango.errores?.map((e) => e.campo)).toEqual(["vertices[1]", "vertices[2]"]);
    expect(errorDe(() => validarEje(eje({ vertices: "no" as unknown as DatosDeEje["vertices"] }))).codigo).toBe(
      "eje-invalido",
    );
    expect(errorDe(() => validarEje(eje({ kmInicial: "abc" }))).errores?.[0]?.campo).toBe("kmInicial");
  });
});

describe("validarUmbralDeCalibracion", () => {
  it("REQ-RED-024: el umbral de calibración es una distancia en metros mayor que cero", () => {
    expect(validarUmbralDeCalibracion(50)).toBe(50);
    for (const malo of [0, -1, Number.NaN, Number.POSITIVE_INFINITY, "50"]) {
      const error = errorDe(() => validarUmbralDeCalibracion(malo as number));
      expect(error.codigo).toBe("umbral-invalido");
      expect(error.estado).toBe(400);
    }
  });
});

describe("validarSistema", () => {
  it("REQ-RED-024: la capa se pide en WGS 84 (por omisión) o en POSGAR 07, con la faja opcional de 1 a 7", () => {
    expect(validarSistema(undefined, undefined)).toEqual({ sistema: "wgs84", faja: null });
    expect(validarSistema("posgar07", undefined)).toEqual({ sistema: "posgar07", faja: null });
    expect(validarSistema("posgar07", 6)).toEqual({ sistema: "posgar07", faja: 6 });
    for (const [sistema, faja] of [
      ["utm", undefined],
      ["wgs84", 5],
      ["posgar07", 0],
      ["posgar07", 8],
      ["posgar07", 5.5],
    ]) {
      const error = errorDe(() => validarSistema(sistema, faja));
      expect(error.codigo).toBe("sistema-de-coordenadas-invalido");
      expect(error.estado).toBe(400);
    }
  });
});

describe("estacionesParaCalibrar", () => {
  it("REQ-RED-024: salen las estaciones cuya distancia supera el umbral, de la más lejana a la más cercana", () => {
    const medidas = [
      { estacionId: "1", distanciaM: 12 },
      { estacionId: "2", distanciaM: 950 },
      { estacionId: "3", distanciaM: 50 },
      { estacionId: "4", distanciaM: 50.4 },
    ];
    expect(estacionesParaCalibrar(medidas, 50).map((m) => m.estacionId)).toEqual(["2", "4"]);
    expect(estacionesParaCalibrar(medidas, 1000)).toEqual([]);
  });
});
