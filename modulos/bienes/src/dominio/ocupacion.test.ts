import { ErrorDeDominio } from "@crm/nucleo";
import { describe, expect, it } from "vitest";
import {
  estadoDeOcupacion,
  exigirInmueble,
  validarMotivoDeLectura,
  validarOcupacion,
  validarOcupante,
} from "./ocupacion.ts";

const HOY = "2027-03-01";

const PRIMERO = { lat: -34.6, lon: -58.4 };
const POLIGONO = [PRIMERO, { lat: -34.6, lon: -58.39 }, { lat: -34.61, lon: -58.39 }];

function faltas(accion: () => unknown): string[] {
  try {
    accion();
  } catch (error) {
    expect(error).toBeInstanceOf(ErrorDeDominio);
    return ((error as ErrorDeDominio).errores ?? []).map((f) => f.campo);
  }
  throw new Error("no lanzó");
}

describe("validación de la ocupación", () => {
  it("REQ-BIE-004: no se guarda sin zona ni carácter (contrato 6.1.2)", () => {
    expect(faltas(() => validarOcupacion({}, HOY))).toEqual(["zona", "caracter"]);
    expect(
      faltas(() => validarOcupacion({ zona: { poligono: null, tramo: null }, caracter: "usurpacion" }, HOY)),
    ).toEqual(["zona"]);
    expect(faltas(() => validarOcupacion({ zona: { poligono: POLIGONO } }, HOY))).toEqual(["caracter"]);
  });

  it("REQ-BIE-004: la zona es un polígono de al menos tres vértices en la Argentina; se guarda sin repetir el primero", () => {
    const datos = validarOcupacion({ zona: { poligono: [...POLIGONO, PRIMERO] }, caracter: "intrusion" }, HOY);
    expect(datos.zona).toEqual({ poligono: POLIGONO, tramo: null });
    expect(
      faltas(() => validarOcupacion({ zona: { poligono: POLIGONO.slice(0, 2) }, caracter: "intrusion" }, HOY)),
    ).toEqual(["zona/poligono"]);
    expect(
      faltas(() =>
        validarOcupacion({ zona: { poligono: [{ lat: -58.4, lon: -34.6 }, ...POLIGONO] }, caracter: "intrusion" }, HOY),
      ),
    ).toEqual(["zona/poligono/0"]);
  });

  it("REQ-BIE-004: o un tramo de ramal entre dos km ordenados, con resolución de un metro", () => {
    expect(
      validarOcupacion(
        { zona: { tramo: { ramal: "c3", kmDesde: 12.3456, kmHasta: 12.9 } }, caracter: "usurpacion" },
        HOY,
      ).zona,
    ).toEqual({ poligono: null, tramo: { ramal: "c3", kmDesde: 12.346, kmHasta: 12.9 } });
    expect(
      faltas(() =>
        validarOcupacion({ zona: { tramo: { ramal: "c3", kmDesde: 13, kmHasta: 12 } }, caracter: "usurpacion" }, HOY),
      ),
    ).toEqual(["zona/tramo/kmHasta"]);
    expect(faltas(() => validarOcupacion({ zona: { tramo: { kmDesde: -1 } }, caracter: "usurpacion" }, HOY))).toEqual([
      "zona/tramo/ramal",
      "zona/tramo/kmDesde",
      "zona/tramo/kmHasta",
    ]);
  });

  it("REQ-BIE-004: el carácter «otra» exige el detalle; las fechas no son futuras y la liberación no es anterior", () => {
    expect(faltas(() => validarOcupacion({ zona: { poligono: POLIGONO }, caracter: "otra" }, HOY))).toEqual([
      "detalle",
    ]);
    expect(
      faltas(() =>
        validarOcupacion(
          { zona: { poligono: POLIGONO }, caracter: "usurpacion", desde: "2027-03-02", liberadaEl: "2020-01-01" },
          HOY,
        ),
      ),
    ).toEqual(["desde", "liberadaEl"]);
  });

  it("REQ-BIE-004: la identidad del ocupante es opcional", () => {
    expect(validarOcupante(undefined)).toBeNull();
    expect(validarOcupante("  ")).toBeNull();
    expect(validarOcupante(" Juan Pérez ")).toBe("Juan Pérez");
  });

  it("REQ-BIE-004: la ocupación es de los inmuebles", () => {
    expect(() => exigirInmueble("via", "bie_1")).toThrow(expect.objectContaining({ codigo: "bien-no-inmueble" }));
  });
});

describe("estado de ocupación del inmueble", () => {
  it("REQ-BIE-004: cada inmueble queda libre u ocupado", () => {
    expect(estadoDeOcupacion([], null)).toBe("sin_relevar");
    expect(estadoDeOcupacion([], "no_relevada")).toBe("sin_relevar");
    expect(estadoDeOcupacion([], "verificada")).toBe("libre");
    expect(estadoDeOcupacion([{ liberadaEl: null }], "verificada")).toBe("ocupado");
    expect(estadoDeOcupacion([{ liberadaEl: "2027-02-01" }], null)).toBe("libre");
  });
});

describe("motivo de la lectura de la identidad del ocupante", () => {
  it("REQ-BIE-004: el motivo es obligatorio, sin espacios de más y de hasta 500 caracteres", () => {
    expect(validarMotivoDeLectura("  Informe inicial  ")).toBe("Informe inicial");
    for (const motivo of ["", "   ", null, undefined, "x".repeat(501)]) {
      expect(faltas(() => validarMotivoDeLectura(motivo))).toEqual(["motivo"]);
    }
    expect(validarMotivoDeLectura("x".repeat(500))).toHaveLength(500);
  });
});
