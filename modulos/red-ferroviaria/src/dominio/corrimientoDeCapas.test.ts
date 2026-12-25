// Qué segmentos de las capas de la vía van con su tramo cuando se corre, y cuáles lo frenan (T1-507).
import { describe, expect, it } from "vitest";
import {
  type CorrimientoDeTramo,
  capasQueNoSeCorren,
  correrVersiones,
  cortesDeLosSegmentos,
  type VersionDelRamal,
} from "./corrimientoDeCapas.ts";

const DIA = "2026-05-01";
const tramo = (kmDesde: number, kmHasta: number, vigenteDesde = "2026-01-01", vigenteHasta: string | null = null) => ({
  ramal: "c",
  kmDesde,
  kmHasta,
  vigenteDesde,
  vigenteHasta,
});
const version = (kmDesde: number, kmHasta: number, mas: Partial<VersionDelRamal> = {}): VersionDelRamal => ({
  segmentoId: "1",
  versionId: "1",
  capa: "clase",
  via: "unica",
  kmDesde,
  kmHasta,
  valor: { recibida: "I" },
  vigenteDesde: "2026-01-01",
  vigenteHasta: null,
  ...mas,
});
const correr = (desde: [number, number], hasta: [number, number]): CorrimientoDeTramo => ({
  vigente: tramo(...desde),
  nueva: tramo(...hasta, DIA),
});
const frenan = (
  c: CorrimientoDeTramo,
  versiones: VersionDelRamal[],
  mas: { otros?: ReturnType<typeof tramo>[]; dias?: string[]; conActa?: boolean } = {},
) => capasQueNoSeCorren({ ...c, otros: [], dias: [DIA], conActa: false, ...mas }, versiones);

describe("correr las versiones", () => {
  it("REQ-RED-003: cada km de cada segmento va al que le toca a su misma vía, corriendo, invirtiendo o las dos cosas", () => {
    for (const [hasta, aDonde] of [
      [[15, 25], (km: number) => km + 5],
      [[3, 13], (km: number) => km - 7],
      [[20, 10], (km: number) => 30 - km],
      [[28, 18], (km: number) => 38 - km],
    ] as [[number, number], (km: number) => number][]) {
      for (const [a, b] of [
        [10, 12.345],
        [12.345, 20],
        [19.999, 12.001],
        [11, 12],
      ] as const) {
        const [corrida] = correrVersiones(correr([10, 20], hasta), [version(a, b)]);
        expect(corrida?.despues.kmDesde, `${a} a ${b} con el tramo en ${hasta}`).toBeCloseTo(aDonde(a), 6);
        expect(corrida?.despues.kmHasta).toBeCloseTo(aDonde(b), 6);
      }
    }
  });

  it("REQ-RED-003: no toca la que no es del tramo, la que terminó ni la que queda en los mismos km", () => {
    const c = correr([10, 20], [20, 10]);
    expect(correrVersiones(c, [version(10, 20), version(14, 16), version(20, 30), version(0, 10)])).toEqual([]);
    expect(correrVersiones(c, [version(10, 12, { vigenteHasta: DIA })])).toEqual([]);
  });

  it("REQ-RED-009: cierra o reemplaza según desde cuándo y hasta cuándo rige, y conserva los días de antes", () => {
    const c = correr([10, 20], [15, 25]);
    const dias = (v: Partial<VersionDelRamal>) => {
      const [corrida] = correrVersiones(c, [version(10, 20, v)]);
      return [corrida?.cierre, ...(corrida?.nuevas.map((n) => [n.kmDesde, n.vigenteDesde, n.vigenteHasta]) ?? [])];
    };
    expect(dias({})).toEqual(["baja", [15, DIA, null]]);
    expect(dias({ vigenteHasta: "2026-06-01" })).toEqual([
      "reemplazo",
      [10, "2026-01-01", DIA],
      [15, DIA, "2026-06-01"],
    ]);
    expect(dias({ vigenteDesde: DIA })).toEqual(["reemplazo", [15, DIA, null]]);
    expect(dias({ vigenteDesde: "2026-06-01" })).toEqual(["reemplazo", [15, "2026-06-01", null]]);
  });
});

describe("los cortes", () => {
  it("REQ-RED-009: en los bordes del tramo que caen adentro de una versión que se corre, y solo de esas", () => {
    const cortes = (c: CorrimientoDeTramo, ...versiones: VersionDelRamal[]) =>
      cortesDeLosSegmentos(c, versiones).get("1");
    const c = correr([10, 20], [11, 19]);
    expect(cortes(c, version(5, 30))).toEqual([10, 20]);
    expect(cortes(c, version(5, 15))).toEqual([10]);
    expect(cortes(c, version(30, 15))).toEqual([20]);
    expect(cortes(c, version(10, 20))).toBeUndefined();
    expect(cortes(c, version(5, 30, { vigenteHasta: DIA }))).toBeUndefined();
    // Dos versiones del mismo segmento con distintos km.
    expect(cortes(c, version(15, 30), version(5, 15, { versionId: "2" }))).toEqual([10, 20]);
    // Invertido, el que lo cubre entero no cambia de km: no hay por qué partirlo.
    expect(cortes(correr([10, 20], [20, 10]), version(5, 30))).toBeUndefined();
  });
});

describe("lo que frena", () => {
  const c = correr([10, 20], [15, 25]);

  it("REQ-RED-008: lo que no es del tramo y queda en sus km nuevos, de cualquier capa y vía; tocarse en una punta no", () => {
    expect(frenan(c, [version(22, 30)])[0]).toMatchObject({ campo: "segmentos-de-capa/1" });
    expect(frenan(c, [version(22, 30, { capa: "regimen", via: "descendente" })])).toHaveLength(1);
    expect(frenan(c, [version(25, 30)])).toEqual([]);
    expect(frenan(c, [version(22, 30, { vigenteHasta: DIA })])).toEqual([]);
  });

  it("REQ-RED-003: una punta que se apoyaba solo en el tramo, desde el día en que se queda sin ninguno", () => {
    const atras = correr([10, 20], [5, 15]);
    const deAlLado = tramo(20, 30);
    expect(frenan(atras, [version(10, 30)], { otros: [deAlLado] })).toEqual([]);
    const conBaja = { otros: [tramo(20, 30, "2026-01-01", "2026-06-01")], dias: [DIA, "2026-06-01"] };
    expect(frenan(atras, [version(10, 30)], conBaja)[0]?.mensaje).toContain("2026-06-01");
    const lejos = { otros: [tramo(40, 50)] };
    expect(frenan(atras, [version(10, 50)], lejos)[0]?.mensaje).toContain("km 20,000");
    expect(frenan(atras, [version(20, 50)], lejos)).toHaveLength(1);
    // El que ya no tenía ningún tramo debajo no empeora.
    expect(frenan(atras, [version(20, 30)], lejos)).toEqual([]);
  });

  it("REQ-RED-022: con el acta confirmada, partir uno de las capas que congela; los demás se parten igual", () => {
    const atras = correr([10, 20], [5, 15]);
    const mas = { otros: [tramo(20, 30)], conActa: true };
    expect(frenan(atras, [version(10, 30)], mas)[0]?.mensaje).toContain("Acta de TdP");
    expect(frenan(atras, [version(10, 20)], mas)).toEqual([]);
    expect(frenan(atras, [version(10, 30, { capa: "intervencion" })], mas)).toEqual([]);
  });

  it("REQ-RED-008: el que quedaría sin largo, y cada segmento una sola vez, por el primer día", () => {
    expect(frenan(correr([10, 20], [10, 10.005]), [version(12, 12.001)])[0]?.mensaje).toContain("sin largo");
    const tarde = version(22, 30, { versionId: "2", vigenteDesde: "2026-06-01" });
    const antes = version(23, 30, { versionId: "3", vigenteDesde: "2026-05-10", vigenteHasta: "2026-06-01" });
    const problemas = frenan(c, [tarde, antes]);
    expect(problemas).toHaveLength(1);
    expect(problemas[0]?.mensaje).toContain("2026-05-10");
  });
});
