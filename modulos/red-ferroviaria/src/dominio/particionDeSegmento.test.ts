import { ErrorDeDominio } from "@crm/nucleo";
import { describe, expect, it } from "vitest";
import type { VersionDeSegmento } from "./correccionDeCapas.ts";
import { decidirParticion } from "./particionDeSegmento.ts";

const version = (
  versionId: string,
  [kmDesde, kmHasta]: [number, number],
  [vigenteDesde, vigenteHasta]: [string, string | null],
  valor: object = { recibida: null, actual: "II", exigida: "III" },
): VersionDeSegmento => ({
  versionId,
  via: "unica",
  kmDesde,
  kmHasta,
  valor: valor as VersionDeSegmento["valor"],
  vigenteDesde,
  vigenteHasta,
});
const estadoDe = (hacer: () => unknown) => {
  try {
    hacer();
  } catch (error) {
    if (error instanceof ErrorDeDominio) return { estado: error.estado, campo: error.errores?.[0]?.campo };
    throw error;
  }
  return null;
};

const ENERO = "2026-01-01";
const MARZO = "2026-03-01";
const MAYO = "2026-05-01";
/** La exigida cambió en marzo, y en mayo cambiaron los km. */
const HISTORIA = [
  version("1", [0, 10], [ENERO, MARZO], { recibida: "I", actual: "I", exigida: "II" }),
  version("2", [10, 0], [MARZO, MAYO], { recibida: "I", actual: "I", exigida: "III" }),
  version("3", [4, 20], [MAYO, null], { recibida: "I", actual: "II", exigida: "III" }),
];
/** Lo que se dice de cada km y cada día. */
const leido = (versiones: readonly VersionDeSegmento[]) =>
  [ENERO, MARZO, MAYO].flatMap((dia) =>
    Array.from({ length: 20 }, (_, i) => i + 0.5).map((km) => {
      const rigen = versiones.filter(
        (v) =>
          Math.min(v.kmDesde, v.kmHasta) < km &&
          km < Math.max(v.kmDesde, v.kmHasta) &&
          v.vigenteDesde <= dia &&
          (v.vigenteHasta === null || dia < v.vigenteHasta),
      );
      return rigen.map((v) => v.valor);
    }),
  );

describe("partir un segmento de clase de vía", () => {
  it("REQ-RED-009: parte todas las versiones, cada una con su vigencia, su valor y el sentido de sus km", () => {
    const { reemplazadas, primera, segunda } = decidirParticion(HISTORIA, { versionId: "3", km: 6 });
    expect(reemplazadas).toEqual(["1", "2", "3"]);
    expect(primera.map((v) => [v.versionId, v.kmDesde, v.kmHasta, v.campos])).toEqual([
      ["1", 0, 6, ["kmHasta"]],
      ["2", 6, 0, ["kmDesde"]],
      ["3", 4, 6, ["kmHasta"]],
    ]);
    expect(segunda.map((v) => [v.versionId, v.kmDesde, v.kmHasta, v.campos])).toEqual([
      ["1", 6, 10, ["kmDesde"]],
      ["2", 10, 6, ["kmHasta"]],
      ["3", 6, 20, ["kmDesde"]],
    ]);
    for (const parte of [primera, segunda]) {
      expect(parte.map((v) => [v.valor, v.vigenteDesde, v.vigenteHasta])).toEqual(
        HISTORIA.map((v) => [v.valor, v.vigenteDesde, v.vigenteHasta]),
      );
    }
  });

  it("REQ-RED-009: con cualquier corte, cada km dice lo mismo cada día y lo dice un solo segmento", () => {
    const antes = leido(HISTORIA);
    for (let km = 5; km < 20; km += 1) {
      const { reemplazadas, primera, segunda } = decidirParticion(HISTORIA, { versionId: "3", km });
      const quedan = HISTORIA.filter((v) => !reemplazadas.includes(v.versionId));
      expect(leido([...quedan, ...primera, ...segunda]), `km ${km}`).toEqual(antes);
      // Cada parte queda entera de su lado.
      for (const v of [...quedan, ...primera]) expect(Math.max(v.kmDesde, v.kmHasta)).toBeLessThanOrEqual(km);
      for (const v of segunda) expect(Math.min(v.kmDesde, v.kmHasta)).toBeGreaterThanOrEqual(km);
    }
  });

  it("REQ-RED-009: una versión que tenía otros km y quedó de un lado va entera a esa parte, con su cambio", () => {
    const { reemplazadas, primera, segunda } = decidirParticion(HISTORIA, { versionId: "3", km: 12 });
    expect(reemplazadas).toEqual(["3"]);
    expect([primera, segunda].map((p) => p.map((v) => v.versionId))).toEqual([["3"], ["3"]]);
    const conOtrosKm = [version("1", [10, 20], [ENERO, MAYO]), version("2", [0, 20], [MAYO, null])];
    const aLaSegunda = decidirParticion(conOtrosKm, { versionId: "2", km: 5 });
    expect(aLaSegunda.reemplazadas).toEqual(["1", "2"]);
    expect(aLaSegunda.primera.map((v) => v.versionId)).toEqual(["2"]);
    expect(aLaSegunda.segunda).toMatchObject([
      { versionId: "1", kmDesde: 10, kmHasta: 20, corregida: false, campos: [] },
      { versionId: "2", kmDesde: 5, kmHasta: 20, corregida: true },
    ]);
  });

  it("REQ-RED-009: rechaza un km en el borde o afuera (422), de la versión leída o de la última, y una versión que no vale (409)", () => {
    for (const km of [4, 20, 3.999, 20.001, -1]) {
      const error = estadoDe(() => decidirParticion(HISTORIA, { versionId: "3", km }));
      expect(error, `km ${km}`).toEqual({ estado: 422, campo: "km" });
    }
    // Adentro de la leída y afuera de la última, y al revés.
    expect(estadoDe(() => decidirParticion(HISTORIA, { versionId: "1", km: 2 }))).toMatchObject({ estado: 422 });
    expect(estadoDe(() => decidirParticion(HISTORIA, { versionId: "1", km: 15 }))).toMatchObject({ estado: 422 });
    expect(estadoDe(() => decidirParticion(HISTORIA, { versionId: "9", km: 6 }))).toMatchObject({ estado: 409 });
    expect(decidirParticion(HISTORIA, { versionId: "3", km: 4.001 }).primera).toHaveLength(3);
  });
});
