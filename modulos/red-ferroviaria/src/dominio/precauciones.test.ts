import { describe, expect, it } from "vitest";
import { numeracionesConocidas, numeracionesDe, type VersionDeProgresivas } from "./numeraciones.ts";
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

  const ENERO = "2026-01-01";
  const boletin = { kmDesde: 12, kmHasta: 14, rigeDesde: "2026-06-12T03:00:00.000Z" };

  it("REQ-RED-010: si el corrimiento se registra después, sus km son los de antes aunque ya rigiera ese día", () => {
    // Desde el 10 el tramo tiene otros km; el boletín es del 12 y se guardó sin saberlo.
    const versiones = [
      { id: "1", ...tramo("1", 10, 20, ENERO, "2026-06-10") },
      { id: "2", ...tramo("1", 30, 20, "2026-06-10") },
    ];
    const todas = numeracionesDe(versiones);
    const antes = numeracionesConocidas(versiones, "1");
    expect(kmDeLaPrecaucion(todas, boletin, "2026-06-12", antes)).toEqual([{ kmDesde: 26, kmHasta: 28 }]);
    const unPunto = { ...boletin, kmHasta: 12 };
    expect(kmDeLaPrecaucion(todas, unPunto, "2026-06-12", antes)).toEqual([{ kmDesde: 28, kmHasta: 28 }]);
    // La que se guarda sabiéndolo dice los km nuevos.
    const despues = numeracionesConocidas(versiones, "2");
    const nueva = { ...boletin, kmDesde: 26, kmHasta: 28 };
    expect(kmDeLaPrecaucion(todas, nueva, "2026-06-20", despues)).toEqual([{ kmDesde: 26, kmHasta: 28 }]);
  });

  it("REQ-RED-010: si el tramo se desafecta, vuelve como otro y se corre, sale una vez y en los km de hoy", () => {
    const vuelve = numeracionesDe([
      tramo("1", 10, 20, ENERO, "2026-06-05"),
      tramo("2", 10, 20, "2026-06-05", "2026-06-10"),
      tramo("2", 15, 25, "2026-06-10"),
    ]);
    const p = { ...boletin, rigeDesde: "2026-06-01T03:00:00.000Z" };
    expect(kmDeLaPrecaucion(vuelve, p, "2026-06-07")).toEqual([{ kmDesde: 12, kmHasta: 14 }]);
    expect(kmDeLaPrecaucion(vuelve, p, "2026-06-12")).toEqual([{ kmDesde: 17, kmHasta: 19 }]);
    expect(kmDeLaPrecaucion(vuelve, { ...p, kmHasta: 12 }, "2026-06-12")).toEqual([{ kmDesde: 17, kmHasta: 17 }]);
  });

  it("REQ-RED-010: si no se puede saber dónde quedó, van los últimos km que tuvo su vía y también los del boletín", () => {
    // El tramo se corre y se desafecta; el que se incorpora después donde estaba al principio puede ser esa vía, o no.
    const perdida = numeracionesDe([
      tramo("1", 10, 20, ENERO, "2026-06-05"),
      tramo("1", 40, 50, "2026-06-05", "2026-06-08"),
      tramo("2", 10, 20, "2026-06-10"),
    ]);
    const p = { ...boletin, rigeDesde: "2026-06-01T03:00:00.000Z" };
    expect(kmDeLaPrecaucion(perdida, p, "2026-06-12")).toEqual([
      { kmDesde: 12, kmHasta: 14 },
      { kmDesde: 42, kmHasta: 44 },
    ]);
    const enUnKm = kmDeLaPrecaucion(perdida, { ...p, kmHasta: 12 }, "2026-06-12").map((x) => x.kmDesde);
    expect(enUnKm.sort((a, b) => a - b)).toEqual([12, 42]);
  });

  it("REQ-RED-010: si se saca un tramo mal cargado y se incorpora el que era, va con ese aunque después se corra", () => {
    // El que estaba cargado ya no cuenta: al guardar la precaución, de los que quedan no se conocía ninguno.
    const versiones = [
      { id: "7", ...tramo("7", 11, 21, ENERO, "2026-06-14") },
      { id: "8", ...tramo("7", 31, 41, "2026-06-14") },
    ];
    const n = numeracionesDe(versiones);
    const nada = numeracionesConocidas(versiones, "6");
    expect(kmDeLaPrecaucion(n, boletin, "2026-06-13", nada)).toEqual([{ kmDesde: 12, kmHasta: 14 }]);
    expect(kmDeLaPrecaucion(n, boletin, "2026-06-15", nada)).toEqual([{ kmDesde: 32, kmHasta: 34 }]);
  });

  it("REQ-RED-010: el hueco entre dos tramos que no se movieron no la parte, aunque se haya corrido otro", () => {
    const conHueco = numeracionesDe([
      tramo("1", 10, 20),
      tramo("2", 22, 30),
      tramo("3", 40, 50, ENERO, "2026-06-10"),
      tramo("3", 45, 55, "2026-06-10"),
    ]);
    const p = { kmDesde: 24, kmHasta: 18, rigeDesde: "2026-06-01T03:00:00.000Z" };
    expect(kmDeLaPrecaucion(conHueco, p, "2026-06-12")).toEqual([{ kmDesde: 24, kmHasta: 18 }]);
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
        cargaPorEje: null,
        rigeDesde: "2026-06-01T03:00:00.000Z",
      },
    });
  });

  it("REQ-BOL-017 y REQ-RED-010: el tipo A limita la velocidad, la carga por eje o las dos; el B no deja circular", () => {
    const base = { renglonId: "r1", boletin: "BV 1", linea: "urquiza", ramal: "uc", kmDesde: 10, kmHasta: 12 };
    const leer = (que: object) => leerInclusion({ ...base, rigeDesde: "2026-06-01T00:00:00-03:00", ...que });
    const limita = (que: object) => {
      const l = leer(que);
      return l.valido ? [l.leido.velocidad, l.leido.cargaPorEje] : l.errores.map((x) => x.campo);
    };
    expect(limita({ tipo: "A", velocidad: 12 })).toEqual([12, null]);
    expect(limita({ tipo: "A", cargaPorEje: 17.504 })).toEqual([null, 17.5]);
    expect(limita({ tipo: "A", velocidad: null, cargaPorEje: 17 })).toEqual([null, 17]);
    expect(limita({ tipo: "A", velocidad: 12, cargaPorEje: 17 })).toEqual([12, 17]);
    expect(limita({ tipo: "B", velocidad: 0 })).toEqual([0, null]);
    expect(limita({ tipo: "B", velocidad: 0, cargaPorEje: 17 })).toEqual([0, 17]);
    // Ninguna de las dos, o una que no vale: se rechaza entera, y no se guarda sin ella.
    expect(limita({ tipo: "A" })).toEqual(["velocidad"]);
    expect(limita({ tipo: "A", velocidad: null, cargaPorEje: null })).toEqual(["velocidad"]);
    expect(limita({ tipo: "A", velocidad: 0, cargaPorEje: 17 })).toEqual(["velocidad"]);
    expect(limita({ tipo: "B", cargaPorEje: 17 })).toEqual(["velocidad"]);
    for (const cargaPorEje of [0, -1, 0.001, 50.1, "17", Number.NaN]) {
      expect(limita({ tipo: "A", velocidad: 12, cargaPorEje }), String(cargaPorEje)).toEqual(["cargaPorEje"]);
    }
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
