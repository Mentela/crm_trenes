import { describe, expect, it } from "vitest";
import { ESTADOS_DE_TRAMO, estadoDelTramo, tramoQueContiene } from "./capa.ts";

describe("estado del tramo de un bien en la capa geográfica", () => {
  it("REQ-BIE-008: un km fuera de los tramos del anexo I queda «fuera de la concesión»", () => {
    expect(estadoDelTramo({ dentro: false })).toBe("fuera_de_la_concesion");
  });

  it("REQ-BIE-008: en operación o a la demanda es «en operación»", () => {
    expect(estadoDelTramo({ dentro: true, situacion: "en-operacion" })).toBe("en_operacion");
    expect(estadoDelTramo({ dentro: true, situacion: "a-la-demanda" })).toBe("en_operacion");
  });

  it("REQ-BIE-008: sin operación, sin circulación o clausurado es «sin operación»", () => {
    for (const situacion of ["sin-operacion", "sin-circulacion", "clausurado-transitorio", "clausurado-definitivo"]) {
      expect(estadoDelTramo({ dentro: true, situacion })).toBe("sin_operacion");
    }
  });

  it("REQ-BIE-008: en proceso de traspaso es «en traspaso»", () => {
    expect(estadoDelTramo({ dentro: true, situacion: "en-traspaso" })).toBe("en_traspaso");
  });

  it("REQ-BIE-008: un tramo de la concesión sin situación registrada no se completa: queda «sin situación»", () => {
    expect(estadoDelTramo({ dentro: true, situacion: null })).toBe("sin_situacion");
    expect(estadoDelTramo({ dentro: true })).toBe("sin_situacion");
    expect(estadoDelTramo({ dentro: true, situacion: "otra-que-no-existe" })).toBe("sin_situacion");
  });

  it("los cinco estados de la capa, en el orden de la leyenda", () => {
    expect(ESTADOS_DE_TRAMO).toEqual([
      "en_operacion",
      "sin_operacion",
      "en_traspaso",
      "fuera_de_la_concesion",
      "sin_situacion",
    ]);
  });
});

describe("tramo ya resuelto que contiene un km (T1-102)", () => {
  const tramos = [
    { tramoId: "a", kmDesde: 50, kmHasta: 100 },
    { tramoId: "b", kmDesde: 300, kmHasta: 200 },
  ];

  it("REQ-BIE-008: un km dentro de un tramo ya resuelto de la página se ubica en ese tramo sin volver a preguntar", () => {
    expect(tramoQueContiene(tramos, 60)?.tramoId).toBe("a");
    expect(tramoQueContiene(tramos, 99.999)?.tramoId).toBe("a");
    expect(tramoQueContiene(tramos, 250)?.tramoId).toBe("b");
  });

  it("REQ-BIE-008: un km en el extremo de un tramo o fuera de los conocidos no se adivina: lo resuelve RED", () => {
    // Dos tramos contiguos comparten el km del extremo: cuál lo contiene lo decide RED, no la capa.
    expect(tramoQueContiene(tramos, 50)).toBeUndefined();
    expect(tramoQueContiene(tramos, 100)).toBeUndefined();
    expect(tramoQueContiene(tramos, 200)).toBeUndefined();
    expect(tramoQueContiene(tramos, 150)).toBeUndefined();
    // RED compara en metros: 99,9996 es el km 100,000, el extremo.
    expect(tramoQueContiene(tramos, 99.9996)).toBeUndefined();
    expect(tramoQueContiene([], 60)).toBeUndefined();
  });
});
