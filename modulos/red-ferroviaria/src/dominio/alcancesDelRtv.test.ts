// Desde qué día rige seguido un valor con su decisión (T2-01; REQ-RED-010 y REQ-RED-033), sin base. El tramo t1 fue del 0 al
// 20 y, desde el 1 de junio, del 100 al 120. Las rutas están en `src/http/velocidadYCargaPorEje.test.ts`.
import { describe, expect, it } from "vitest";
import { desdeCuandoRige, type ValorDecidido } from "./alcancesDelRtv.ts";
import { numeracionesDe } from "./numeraciones.ts";

const N = numeracionesDe([
  { tramoId: "1", kmDesde: 0, kmHasta: 20, vigenteDesde: "2026-01-01", vigenteHasta: "2026-06-01" },
  { tramoId: "1", kmDesde: 100, kmHasta: 120, vigenteDesde: "2026-06-01", vigenteHasta: null },
]);
const [ENERO, MARZO, MAYO, JUNIO] = ["2026-01-01", "2026-03-01", "2026-05-01", "2026-06-01"] as const;
const HOY = "2026-06-15";
const DIAS = [JUNIO, MAYO, MARZO, ENERO];
const vale = (kmDesde: number, kmHasta: number, clave = "30", via: ValorDecidido["via"] = "unica"): ValorDecidido => ({
  ...{ via, kmDesde, kmHasta, clave },
});
const desde = (pedazo: ValorDecidido, historia: Record<string, ValorDecidido[]>) =>
  desdeCuandoRige(N, pedazo, HOY, DIAS, (dia) => historia[dia] ?? []).map((p) => [
    ...[p.via, p.kmDesde, p.kmHasta, p.vigenteDesde],
  ]);

describe("desde qué día rige seguido un valor", () => {
  it("REQ-RED-010: une las versiones que no lo cambian, también las de antes de correr el tramo", () => {
    const historia = { [ENERO]: [vale(5, 10)], [MARZO]: [vale(5, 12)], [MAYO]: [vale(5, 10)] };
    expect(desde(vale(105, 110), { ...historia, [JUNIO]: [vale(105, 110)] })).toEqual([["unica", 105, 110, ENERO]]);
  });

  it("REQ-RED-010: si solo una parte de los km lo tiene desde antes, cada parte dice su fecha", () => {
    const historia = { [ENERO]: [vale(5, 10)], [MARZO]: [vale(5, 10)], [MAYO]: [vale(5, 12)] };
    expect(desde(vale(105, 112), { ...historia, [JUNIO]: [vale(105, 112)] })).toEqual([
      ["unica", 105, 110, ENERO],
      ["unica", 110, 112, MAYO],
    ]);
  });

  it("REQ-RED-010: un día con otro valor, con otra decisión o sin ninguno corta la cuenta", () => {
    for (const medio of [[vale(5, 10, "25")], []]) {
      const historia = { [ENERO]: [vale(5, 10)], [MARZO]: medio, [MAYO]: [vale(5, 10)] };
      expect(desde(vale(105, 110), { ...historia, [JUNIO]: [vale(105, 110)] })).toEqual([["unica", 105, 110, MAYO]]);
    }
  });

  it("REQ-RED-010: si antes regía en una sola de las dos vías, sale una fila por vía", () => {
    const antes = [vale(5, 10, "30", "ascendente")];
    const historia = { [ENERO]: antes, [MARZO]: antes, [MAYO]: [vale(5, 10)] };
    expect(desde(vale(105, 110), { ...historia, [JUNIO]: [vale(105, 110)] })).toEqual([
      ["ascendente", 105, 110, ENERO],
      ["descendente", 105, 110, MAYO],
    ]);
  });
});
