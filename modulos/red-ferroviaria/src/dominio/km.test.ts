// Normalización de los km de los listados y longitudes y búsquedas con progresivas descendentes (REQ-RED-003): reglas
// puras, sin base.
import { ErrorDeDominio } from "@crm/nucleo";
import { describe, expect, it } from "vitest";
import { longitudDelTramo, normalizarKm, tramosEntre } from "./km.ts";
import { situacionEnLaConcesion, type Tramo, validarTramo } from "./tramos.ts";

function errorDe(trabajo: () => unknown) {
  try {
    trabajo();
  } catch (error) {
    if (error instanceof ErrorDeDominio) return error;
    throw error;
  }
  throw new Error("se esperaba un ErrorDeDominio");
}

describe("normalizarKm", () => {
  it("REQ-RED-003: normaliza km con separador de miles con punto, coma decimal y espacios sin perder las milésimas", () => {
    // Hallazgo 09: los totales de Belgrano se imprimen como «7.165,092».
    expect(normalizarKm("7.165,092")).toBe(7165.092);
    expect(normalizarKm("123.456,789")).toBe(123456.789);
    expect(normalizarKm(" 309,5 ")).toBe(309.5);
    expect(normalizarKm("1 234,005")).toBe(1234.005);
    expect(normalizarKm("1 234,050")).toBe(1234.05);
    expect(normalizarKm("km 12,345")).toBe(12.345);
    expect(normalizarKm("Km. 12,345")).toBe(12.345);
    expect(normalizarKm("0,001")).toBe(0.001);
    expect(normalizarKm("-3,250")).toBe(-3.25);
  });

  it("REQ-RED-003: guarda las milésimas exactas, sin error de coma flotante", () => {
    for (const [texto, km] of [
      ["0,1", 0.1],
      ["100,010", 100.01],
      ["999.999,999", 999999.999],
      ["1234.567", 1234.567],
      ["12.5", 12.5],
      ["12,3450", 12.345],
    ] as const) {
      expect(normalizarKm(texto)).toBe(km);
      expect(normalizarKm(texto).toFixed(3)).toBe(km.toFixed(3));
    }
    expect(normalizarKm(0.1 + 0.2)).toBe(0.3);
    expect(normalizarKm(42)).toBe(42);
  });

  it("REQ-RED-003: rechaza lo que no es un km, sin corregirlo en silencio", () => {
    for (const texto of [
      "",
      "   ",
      "abc",
      "12,3,4",
      "1.23,5",
      "12.34.5",
      "1,2345",
      "12,",
      ",5",
      "12 km",
      "1.000.000,000",
      "1e3",
      "0x10",
      "12;5",
    ]) {
      expect(
        errorDe(() => normalizarKm(texto)),
        texto,
      ).toMatchObject({ codigo: "km-invalido", estado: 422 });
    }
    for (const valor of [Number.NaN, Number.POSITIVE_INFINITY, 1_000_000, null, undefined, {}]) {
      expect(errorDe(() => normalizarKm(valor as never))).toMatchObject({ codigo: "km-invalido" });
    }
  });

  it("REQ-RED-003: rechaza un punto solo seguido de tres cifras, que puede ser de miles o decimal", () => {
    const error = errorDe(() => normalizarKm("1.200"));
    expect(error).toMatchObject({ codigo: "km-invalido" });
    expect(error.message).toContain("ambiguo");
  });

  it("nombra el campo en el error", () => {
    expect(errorDe(() => normalizarKm("x", "kmHasta")).errores).toEqual([
      { campo: "kmHasta", mensaje: expect.stringContaining("kmHasta") },
    ]);
  });
});

const ANEXO_I = { tipo: "anexo-i", linea: "belgrano", pagina: 22, fila: 7 } as const;
const tramo = (ramal: string, kmDesde: number, kmHasta: number): Tramo =>
  validarTramo({ ramal, kmDesde, kmHasta, origen: ANEXO_I, vigenteDesde: "2026-01-01" });

describe("progresivas descendentes", () => {
  // Técnico anexo III: el ramal F1 de Belgrano tiene progresivas descendentes.
  const ascendente = [tramo("c", 100, 150.25), tramo("c", 150.25, 210)];
  const descendente = [tramo("f1", 210, 150.25), tramo("f1", 150.25, 100)];

  it("REQ-RED-003: un ramal descendente da las mismas longitudes que uno ascendente", () => {
    expect(ascendente.map(longitudDelTramo)).toEqual([50.25, 59.75]);
    expect(descendente.map(longitudDelTramo).reverse()).toEqual([50.25, 59.75]);
    expect(longitudDelTramo(tramo("x", 0.1, 0.3))).toBe(0.2);
  });

  it("REQ-RED-003: un ramal descendente da las mismas búsquedas por km y por rango que uno ascendente", () => {
    for (const km of [100, 120, 150.249, 180.001, 210]) {
      const a = situacionEnLaConcesion(ascendente, { ramal: "c", km, fecha: "2026-06-01" });
      const d = situacionEnLaConcesion(descendente, { ramal: "f1", km, fecha: "2026-06-01" });
      expect(a.dentro && d.dentro, `km ${km}`).toBe(true);
      if (a.dentro && d.dentro) expect(longitudDelTramo(a.tramo)).toBe(longitudDelTramo(d.tramo));
    }
    for (const km of [99.999, 210.001]) {
      expect(situacionEnLaConcesion(descendente, { ramal: "f1", km, fecha: "2026-06-01" }).dentro).toBe(false);
    }
    const buscar = (tramos: Tramo[], ramal: string, kmA: number, kmB: number) =>
      tramosEntre(tramos, { ramal, kmA, kmB, fecha: "2026-06-01" }).map(longitudDelTramo).sort();
    expect(buscar(descendente, "f1", 140, 160)).toEqual(buscar(ascendente, "c", 140, 160));
    expect(buscar(descendente, "f1", 160, 140)).toEqual([50.25, 59.75]);
    expect(buscar(descendente, "f1", 120, 130)).toEqual(buscar(ascendente, "c", 130, 120));
    expect(buscar(descendente, "f1", 120, 130)).toEqual([50.25]);
    // Un rango que solo toca un extremo no se cuenta como compartido.
    expect(buscar(descendente, "f1", 210, 230)).toEqual([]);
    expect(buscar(ascendente, "c", 210, 230)).toEqual([]);
    expect(buscar(descendente, "otro", 100, 200)).toEqual([]);
  });

  it("tramosEntre solo devuelve los que rigen en la fecha y rechaza un rango inválido", () => {
    expect(tramosEntre(ascendente, { ramal: "c", kmA: 100, kmB: 200, fecha: "2025-12-31" })).toEqual([]);
    expect(errorDe(() => tramosEntre(ascendente, { ramal: "c", kmA: 1, kmB: 1, fecha: "2026-01-01" }))).toMatchObject({
      codigo: "ubicacion-invalida",
    });
    expect(errorDe(() => tramosEntre(ascendente, { ramal: "c", kmA: 1, kmB: 2, fecha: "2026-13-01" }))).toMatchObject({
      codigo: "ubicacion-invalida",
    });
  });
});
