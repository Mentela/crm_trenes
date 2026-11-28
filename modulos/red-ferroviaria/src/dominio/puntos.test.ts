import { ErrorDeDominio } from "@crm/nucleo";
import { describe, expect, it } from "vitest";
import { type DatosDePunto, desviosHabilitadosEn, puntosAMenosDe, validarDesvio, validarPunto } from "./puntos.ts";

const punto = (cambios: Partial<DatosDePunto> = {}): DatosDePunto => ({
  tipo: "estacion",
  nombre: "Concordia",
  ramal: "u-troncal",
  km: "237,500",
  fuente: "PBCP Urquiza anexo 1, p. 27",
  vigenteDesde: "2026-01-01",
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

describe("validarPunto", () => {
  it("REQ-RED-012: cada punto tiene tipo, nombre, ramal y km (normalizado a la milésima)", () => {
    expect(validarPunto(punto())).toEqual({ ...punto(), km: 237.5, limitesDePatio: null });
    for (const tipo of ["apeadero", "puerto"] as const) expect(validarPunto(punto({ tipo })).tipo).toBe(tipo);
  });

  it("REQ-RED-012: un patio lleva el km de inicio y de fin de su límite, con el km del patio entre ellos", () => {
    const patio = validarPunto(punto({ tipo: "patio", km: 10, limitesDePatio: { kmInicio: "12,300", kmFin: 9 } }));
    expect(patio.limitesDePatio).toEqual({ kmInicio: 12.3, kmFin: 9 });
  });

  it("REQ-RED-012: rechaza con todos los problemas juntos un punto sin tipo, nombre, ramal, km, fuente o fecha", () => {
    const error = errorDe(() =>
      validarPunto({
        tipo: "anden",
        nombre: " ",
        ramal: "U Troncal",
        km: "x",
        fuente: "",
        vigenteDesde: "1/1/26",
      } as never),
    );
    expect(error).toMatchObject({ codigo: "punto-invalido", estado: 422 });
    expect(error.errores?.map((e) => e.campo)).toEqual(["tipo", "nombre", "ramal", "km", "fuente", "vigenteDesde"]);
  });

  it("REQ-RED-012: un patio sin límites, con límites que coinciden o que no contienen su km se rechaza", () => {
    expect(errorDe(() => validarPunto(punto({ tipo: "patio" }))).errores?.[0]?.campo).toBe("limitesDePatio");
    expect(
      errorDe(() => validarPunto(punto({ tipo: "patio", km: 5, limitesDePatio: { kmInicio: 5, kmFin: 5 } }))).errores,
    ).toEqual([expect.objectContaining({ campo: "limitesDePatio.kmFin" })]);
    expect(
      errorDe(() => validarPunto(punto({ tipo: "patio", km: 20, limitesDePatio: { kmInicio: 5, kmFin: 10 } }))).errores,
    ).toEqual([expect.objectContaining({ campo: "km" })]);
  });

  it("REQ-RED-012: solo un patio lleva límites", () => {
    expect(errorDe(() => validarPunto(punto({ limitesDePatio: { kmInicio: 1, kmFin: 2 } }))).errores).toEqual([
      expect.objectContaining({ campo: "limitesDePatio" }),
    ]);
  });
});

describe("validarDesvio", () => {
  it("REQ-RED-012: un desvío particular tiene empalme (ramal y km) y titular", () => {
    expect(validarDesvio({ ramal: "c", km: "1.234,5", titular: "  Molinos SA " })).toEqual({
      ramal: "c",
      km: 1234.5,
      titular: "Molinos SA",
      descripcion: null,
    });
    const error = errorDe(() => validarDesvio({ ramal: "", km: "", titular: "" }));
    expect(error).toMatchObject({ codigo: "desvio-invalido", estado: 422 });
    expect(error.errores?.map((e) => e.campo)).toEqual(["ramal", "km", "titular"]);
  });
});

describe("desviosHabilitadosEn", () => {
  const desvios = [
    { id: "a", vigenteDesde: "2026-01-01", vigenteHasta: null },
    { id: "b", vigenteDesde: "2026-01-01", vigenteHasta: "2026-06-01" },
    { id: "c", vigenteDesde: "2026-06-01", vigenteHasta: null },
  ];

  it("REQ-RED-012: a una fecha devuelve solo los vigentes ese día (habilitación inclusive, baja exclusive)", () => {
    expect(desviosHabilitadosEn(desvios, "2025-12-31").map((d) => d.id)).toEqual([]);
    expect(desviosHabilitadosEn(desvios, "2026-05-31").map((d) => d.id)).toEqual(["a", "b"]);
    expect(desviosHabilitadosEn(desvios, "2026-06-01").map((d) => d.id)).toEqual(["a", "c"]);
  });
});

describe("puntosAMenosDe", () => {
  it("REQ-RED-012: los puntos del ramal a menos de la distancia, del más cercano al más lejano, con su distancia", () => {
    const puntos = [
      { nombre: "A", ramal: "r", km: 10 },
      { nombre: "B", ramal: "r", km: 12.5 },
      { nombre: "C", ramal: "r", km: 7.999 },
      { nombre: "D", ramal: "otro", km: 11 },
      { nombre: "E", ramal: "r", km: 13.001 },
    ];
    expect(puntosAMenosDe(puntos, { ramal: "r", km: 11, distanciaKm: 2 })).toEqual([
      { nombre: "A", ramal: "r", km: 10, distanciaKm: 1 },
      { nombre: "B", ramal: "r", km: 12.5, distanciaKm: 1.5 },
    ]);
    expect(puntosAMenosDe(puntos, { ramal: "r", km: 11, distanciaKm: 3.001 }).map((p) => p.nombre)).toEqual([
      "A",
      "B",
      "E",
      "C",
    ]);
  });
});
