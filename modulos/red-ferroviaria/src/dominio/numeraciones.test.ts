// La cuenta que lleva los km de una numeración a otra (T1-517; técnico 24.1.3). Por la ruta: `src/http/kmDespuesDeCorrer*.test.ts`.
import { describe, expect, it } from "vitest";
import {
  cortarEn,
  diaDeLectura,
  enLaVia,
  extremosEn,
  llevarKm,
  llevarSeguido,
  numeracionesDe,
  type VersionDeProgresivas,
} from "./numeraciones.ts";

const ENERO = "2026-01-01";
const MAYO = "2026-05-01";
const JUNIO = "2026-06-01";
const SIEMPRE = { vigenteDesde: ENERO, vigenteHasta: null };
const version = (
  tramoId: string,
  [kmDesde, kmHasta]: [number, number],
  vigenteDesde = ENERO,
  vigenteHasta: string | null = null,
): VersionDeProgresivas => ({ tramoId, kmDesde, kmHasta, vigenteDesde, vigenteHasta });
const km = (kmDesde: number, kmHasta: number) => ({ kmDesde, kmHasta });
const dias = (llevado: { vigenteDesde: string; kmDesde: number; kmHasta: number }[]) =>
  llevado.map((d) => [d.vigenteDesde, d.kmDesde, d.kmHasta]);

/** El primero se invierte en mayo en el lugar; el segundo no cambia. */
const INVERTIDO = numeracionesDe([
  version("1", [10, 20], ENERO, MAYO),
  version("1", [20, 10], MAYO),
  version("2", [20, 30]),
]);
/** Uno solo, corrido dos veces: la segunda, invertido. Desordenadas a propósito. */
const DOS_VECES = numeracionesDe([
  version("1", [38, 28], JUNIO),
  version("1", [10, 20], ENERO, MAYO),
  version("1", [15, 25], MAYO, JUNIO),
]);

describe("llevar unos km a cada numeración", () => {
  it("REQ-RED-003: los mismos km de vía, con el número de cada día y desde cualquiera de las numeraciones", () => {
    const esperado = [
      [ENERO, 12, 15.5],
      [MAYO, 17, 20.5],
      [JUNIO, 36, 32.5],
    ];
    for (const [dia, desde, hasta] of esperado as [string, number, number][]) {
      const [parte] = llevarKm(DOS_VECES, km(desde, hasta), dia, SIEMPRE).partes;
      expect(dias(parte?.dias ?? []), dia).toEqual(esperado);
    }
  });

  it("REQ-RED-008: el que cubre entero un tramo que se invirtió en el lugar no cambia de versión", () => {
    const [parte] = llevarKm(INVERTIDO, km(20, 10), ENERO, SIEMPRE).partes;
    expect(parte?.dias).toEqual([{ ...km(20, 10), ...SIEMPRE }]);
    expect(dias(llevarSeguido(INVERTIDO, km(10, 30), ENERO, SIEMPRE, { campo: "km", comoSeguir: "" }))).toEqual([
      [ENERO, 10, 30],
    ]);
  });

  it("REQ-RED-008: lo que algún día queda separado sale en partes, y dice desde cuándo y dónde", () => {
    const { partes, separadosDesde, ajenoDesde } = llevarKm(INVERTIDO, km(15, 25), ENERO, SIEMPRE);
    expect(partes.map((p) => dias(p.dias))).toEqual([
      [
        [ENERO, 15, 20],
        [MAYO, 15, 10],
      ],
      [[ENERO, 20, 25]],
    ]);
    expect([separadosDesde, ajenoDesde]).toEqual([MAYO, null]);
    expect(() =>
      llevarSeguido(INVERTIDO, km(15, 25), ENERO, SIEMPRE, { campo: "kmHasta", comoSeguir: "Cortalo" }),
    ).toThrowError(
      expect.objectContaining({ estado: 422, message: expect.stringMatching(/2026-05-01.*20,000.*Cort/) }),
    );
    // Si termina antes del cambio, no se separa ningún día.
    expect(llevarKm(INVERTIDO, km(15, 25), ENERO, { vigenteDesde: ENERO, vigenteHasta: MAYO }).partes).toHaveLength(1);
  });

  it("REQ-RED-008: el hueco entre dos tramos no es vía: si no cambia, no separa, y si se cierra, tampoco", () => {
    const conHueco = [version("1", [10, 20], ENERO, MAYO), version("2", [22, 32])];
    const igual = numeracionesDe([version("1", [10, 20]), version("2", [22, 32])]);
    expect(llevarKm(igual, km(15, 25), ENERO, SIEMPRE).partes).toHaveLength(1);
    const cerrado = numeracionesDe([...conHueco, version("1", [12, 22], MAYO)]);
    expect(llevarKm(cerrado, km(15, 25), ENERO, SIEMPRE).partes.map((p) => dias(p.dias))).toEqual([
      [
        [ENERO, 15, 25],
        [MAYO, 17, 25],
      ],
    ]);
    const corrido = numeracionesDe([...conHueco, version("1", [5, 15], MAYO)]);
    expect(llevarKm(corrido, km(15, 25), ENERO, SIEMPRE).partes).toHaveLength(2);
  });

  it("REQ-RED-008: avisa si otro tramo se corrió hasta esos km y ahí no había ninguno", () => {
    const n = numeracionesDe([version("1", [10, 20], ENERO, MAYO), version("1", [30, 40], MAYO)]);
    expect(llevarKm(n, km(32, 35), ENERO, SIEMPRE).ajenoDesde).toBe(MAYO);
    expect(llevarKm(n, km(32, 35), MAYO, { vigenteDesde: MAYO, vigenteHasta: null }).ajenoDesde).toBeNull();
  });
});

describe("comparar dos días", () => {
  it("REQ-RED-010: los extremos en la numeración de otro día, en el sentido que se pide", () => {
    expect(extremosEn(DOS_VECES, km(12, 15), ENERO, JUNIO)).toEqual(km(33, 36));
    expect(extremosEn(DOS_VECES, km(12, 15), ENERO, JUNIO, km(9, 1))).toEqual(km(36, 33));
    expect(extremosEn(DOS_VECES, km(36, 33), JUNIO, ENERO, km(1, 9))).toEqual(km(12, 15));
  });

  it("REQ-RED-009 y REQ-RED-010: es la misma vía si y solo si lo era, tenga el número que tenga", () => {
    expect(enLaVia(DOS_VECES, km(12, 15), ENERO)).toEqual(enLaVia(DOS_VECES, km(36, 33), JUNIO));
    // El mismo número, otra vía.
    expect(enLaVia(DOS_VECES, km(15, 18), ENERO)).not.toEqual(enLaVia(DOS_VECES, km(15, 18), MAYO));
    expect(enLaVia(INVERTIDO, km(15, 25), ENERO)).toHaveLength(2);
    // Y no depende del orden en que se leyeron los tramos.
    const alReves = numeracionesDe([...INVERTIDO.flat()].reverse());
    expect(enLaVia(alReves, km(15, 25), ENERO)).toEqual(enLaVia(INVERTIDO, km(15, 25), ENERO));
  });

  it("REQ-RED-010: volver a incorporar un tramo desafectado no borra lo que se había cargado en esa vía", () => {
    const n = numeracionesDe([
      version("1", [10, 20], ENERO, MAYO),
      version("1", [15, 25], MAYO, JUNIO),
      // Más largo que el que salió.
      version("2", [15, 30], JUNIO),
    ]);
    expect(enLaVia(n, km(15, 25), JUNIO)).toEqual(enLaVia(n, km(10, 20), ENERO));
    const [sobra, ...mas] = enLaVia(n, km(25, 30), JUNIO);
    expect(mas).toEqual([]);
    expect(enLaVia(n, km(10, 20), ENERO)).not.toContainEqual(sobra);
  });

  it("REQ-RED-033: la numeración en que se lee una versión es la de hoy si rige, y si terminó, la última que vio", () => {
    expect(diaDeLectura(DOS_VECES, SIEMPRE, "2026-06-15")).toBe("2026-06-15");
    expect(diaDeLectura(DOS_VECES, { vigenteDesde: "2026-02-01", vigenteHasta: JUNIO }, "2026-06-15")).toBe(MAYO);
    expect(diaDeLectura(DOS_VECES, { vigenteDesde: "2026-02-01", vigenteHasta: MAYO }, "2026-06-15")).toBe(
      "2026-02-01",
    );
  });
});

describe("cortar en un punto de la vía", () => {
  it("REQ-RED-009: un corte por numeración, y de qué lado quedan los km menores del pedido", () => {
    expect(cortarEn(INVERTIDO, { ...km(10, 20), ...SIEMPRE }, { km: 12, dia: MAYO })).toEqual({
      cortes: [
        { vigenteDesde: ENERO, vigenteHasta: MAYO, km: 18, menoresPrimero: false },
        { vigenteDesde: MAYO, vigenteHasta: null, km: 12, menoresPrimero: true },
      ],
    });
  });

  it("REQ-RED-009: si no lo tiene adentro, de qué lado queda; si los dos lados se mezclan, no se puede", () => {
    const entero = { ...km(10, 14), vigenteDesde: ENERO, vigenteHasta: MAYO };
    expect(cortarEn(INVERTIDO, entero, { km: 15, dia: ENERO })).toEqual({ entera: "menores" });
    expect(cortarEn(INVERTIDO, entero, { km: 15, dia: MAYO })).toEqual({ entera: "mayores" });
    expect(cortarEn(INVERTIDO, { ...km(10, 30), ...SIEMPRE }, { km: 15, dia: MAYO })).toBeNull();
  });

  it("REQ-RED-009: en el hueco entre dos tramos el corte va en el km pedido, y los días en que ese km no está ahí, en el borde", () => {
    const n = numeracionesDe([
      version("1", [0, 10]),
      version("2", [20, 30], ENERO, MAYO),
      version("2", [40, 50], MAYO),
    ]);
    const corte = (hasta: number, km_: number, dia: string) =>
      cortarEn(
        n,
        { ...km(5, hasta), vigenteDesde: dia, vigenteHasta: dia === ENERO ? MAYO : null },
        { km: km_, dia: ENERO },
      );
    expect(corte(25, 20, ENERO)).toMatchObject({ cortes: [{ km: 20 }] });
    expect(corte(25, 10, ENERO)).toMatchObject({ cortes: [{ km: 10 }] });
    // En mayo el hueco va del 10 al 40.
    expect(corte(45, 20, MAYO)).toMatchObject({ cortes: [{ km: 20 }] });
  });
});
