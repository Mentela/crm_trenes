import { describe, expect, it } from "vitest";
import { numeracionesDe, type VersionDeProgresivas } from "./numeraciones.ts";
import { kmDeLaPrecaucion, leerExclusion, leerInclusion, seSuperponen } from "./precauciones.ts";

const tramo = (
  tramoId: string,
  kmDesde: number,
  kmHasta: number,
  vigenteDesde = "2026-01-01",
  vigenteHasta: string | null = null,
): VersionDeProgresivas => ({ tramoId, kmDesde, kmHasta, vigenteDesde, vigenteHasta });

describe("los km de una precaución a una fecha", () => {
  // El 10 de junio el segundo tramo se corre 5 km hacia arriba, y entre los dos queda un hueco.
  const n = numeracionesDe([
    tramo("1", 10, 20),
    tramo("2", 20, 30, "2026-01-01", "2026-06-10"),
    tramo("2", 25, 35, "2026-06-10"),
  ]);
  const el = (kmDesde: number, kmHasta: number, fecha: string) =>
    kmDeLaPrecaucion(n, { kmDesde, kmHasta, rigeDesde: "2026-06-01T03:00:00.000Z" }, fecha);

  it("REQ-RED-010: si se corrió un solo tramo de los dos que toca, sale una vez por cada parte", () => {
    expect(el(18, 22, "2026-06-09")).toEqual([{ kmDesde: 18, kmHasta: 22 }]);
    expect(el(18, 22, "2026-06-10")).toEqual([
      { kmDesde: 18, kmHasta: 20 },
      { kmDesde: 25, kmHasta: 27 },
    ]);
  });

  it("REQ-RED-010: un punto en la unión de los dos queda en los dos lados", () => {
    expect(el(20, 20, "2026-06-10").sort((a, b) => a.kmDesde - b.kmDesde)).toEqual([
      { kmDesde: 20, kmHasta: 20 },
      { kmDesde: 25, kmHasta: 25 },
    ]);
    expect(el(30, 30, "2026-06-10")).toEqual([{ kmDesde: 35, kmHasta: 35 }]);
    // Fuera de todo tramo no hay nada que correr.
    expect(el(50, 50, "2026-06-10")).toEqual([{ kmDesde: 50, kmHasta: 50 }]);
  });

  it("REQ-RED-010: si no se puede saber dónde quedó, van también los km del boletín", () => {
    // El tramo se desafecta, vuelve como otro y se corre: sus números de antes no dicen dónde está ahora.
    const perdida = numeracionesDe([
      tramo("1", 10, 20, "2026-01-01", "2026-06-05"),
      tramo("2", 10, 20, "2026-06-05", "2026-06-10"),
      tramo("2", 15, 25, "2026-06-10"),
    ]);
    const p = { kmDesde: 12, kmHasta: 14, rigeDesde: "2026-06-01T03:00:00.000Z" };
    expect(kmDeLaPrecaucion(perdida, p, "2026-06-12")).toContainEqual({ kmDesde: 12, kmHasta: 14 });
    expect(kmDeLaPrecaucion(perdida, { ...p, kmHasta: 12 }, "2026-06-12")).toContainEqual({ kmDesde: 12, kmHasta: 12 });
  });

  it("dos rangos que comparten un solo km se superponen, en cualquier sentido", () => {
    expect(seSuperponen({ kmDesde: 20, kmHasta: 10 }, { kmDesde: 20, kmHasta: 30 })).toBe(true);
    expect(seSuperponen({ kmDesde: 10, kmHasta: 20 }, { kmDesde: 20.001, kmHasta: 30 })).toBe(false);
  });
});

describe("el lector de los eventos de boletines (ADR 0012)", () => {
  it("REQ-RED-010: datos que no son un objeto no lo tiran, y un opcional vacío vale null", () => {
    for (const datos of [null, "x", [], 3]) {
      expect(leerInclusion(datos)).toMatchObject({ valido: false });
      expect(leerExclusion(datos)).toMatchObject({ valido: false });
    }
    const minimo = {
      ...{ renglonId: " r1 ", boletin: "BV 1", linea: "urquiza", ramal: "uc", kmDesde: 12.0004, kmHasta: 10 },
      ...{ tipo: "B", velocidad: 0, seccion: " ", rigeDesde: "2026-06-01T00:00:00-03:00" },
    };
    expect(leerInclusion(minimo)).toEqual({
      valido: true,
      leido: {
        ...minimo,
        renglonId: "r1",
        kmDesde: 12,
        seccion: null,
        contacto: null,
        rigeDesde: "2026-06-01T03:00:00.000Z",
      },
    });
  });

  it("REQ-RED-010: un instante que en UTC sale de los años 1 a 9999 no vale en ninguno de los dos lectores", () => {
    const conFecha = (rigeDesde: string) => [
      leerInclusion({ rigeDesde }),
      leerExclusion({ renglonId: "r1", rigeDesde }),
    ];
    const conError = (rigeDesde: string) =>
      conFecha(rigeDesde).map((l) => !l.valido && l.errores.some((x) => x.campo === "rigeDesde"));
    for (const mala of ["0000-06-01T00:00:00Z", "0001-01-01T00:00:00+03:00", "9999-12-31T23:30:00-03:00"]) {
      expect(conError(mala), mala).toEqual([true, true]);
    }
    for (const buena of ["0001-01-01T00:00:00Z", "9999-12-31T23:59:59Z"]) {
      expect(conError(buena), buena).toEqual([false, false]);
    }
  });
});
