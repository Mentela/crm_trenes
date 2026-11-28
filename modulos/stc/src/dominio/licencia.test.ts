import { describe, expect, it } from "vitest";
import { avisosDebidos, diasEntre, relojesDeAviso } from "./licencia.ts";
import type { Instrumento } from "./sistemaConectado.ts";

const licencia: Instrumento = {
  tipo: "licencia",
  referencia: "LIC-2027-001",
  vigenteDesde: "2027-03-01",
  venceEl: "2028-02-29",
};

/** Mediodía argentino de una fecha. */
const el = (fecha: string) => new Date(`${fecha}T12:00:00-03:00`);

describe("avisos de vencimiento de la licencia", () => {
  it("REQ-STC-002: hay un reloj por umbral, de 90 y de 30 días, que vence al final del último día de vigencia", () => {
    const relojes = relojesDeAviso(licencia);
    expect(relojes.map((r) => r.umbralDias)).toEqual([90, 30]);
    for (const { reloj } of relojes) {
      expect(reloj.inicio).toEqual(new Date("2027-03-01T00:00:00.000-03:00"));
      expect(reloj.vencimiento).toEqual(new Date("2028-02-29T23:59:59.999-03:00"));
    }
    // Avisa desde el día en que faltan 90 (o 30) días civiles: el 1 de diciembre (o el 30 de enero) a las 0 h.
    expect(relojes[0]?.reloj.avisoDesde).toEqual(new Date("2027-11-30T23:59:59.999-03:00"));
    expect(relojes[1]?.reloj.avisoDesde).toEqual(new Date("2028-01-29T23:59:59.999-03:00"));
  });

  it("REQ-STC-002: con más de 90 días por delante no avisa", () => {
    expect(avisosDebidos(licencia, el("2027-11-30"))).toEqual([]);
  });

  it("REQ-STC-002: con 90 días o menos avisa el umbral de 90, con los días que quedan", () => {
    expect(avisosDebidos(licencia, el("2027-12-01"))).toEqual([
      { umbralDias: 90, venceEl: "2028-02-29", restanteDias: 90 },
    ]);
    expect(avisosDebidos(licencia, el("2028-01-29"))).toEqual([
      { umbralDias: 90, venceEl: "2028-02-29", restanteDias: 31 },
    ]);
  });

  it("REQ-STC-002: con 30 días o menos avisan los dos umbrales (cada uno se emite una sola vez)", () => {
    expect(avisosDebidos(licencia, el("2028-01-30"))).toEqual([
      { umbralDias: 90, venceEl: "2028-02-29", restanteDias: 30 },
      { umbralDias: 30, venceEl: "2028-02-29", restanteDias: 30 },
    ]);
    expect(avisosDebidos(licencia, el("2028-02-29")).map((a) => a.restanteDias)).toEqual([0, 0]);
  });

  it("REQ-STC-002: una licencia vencida ya no avisa: la frena el control del arranque", () => {
    expect(avisosDebidos(licencia, el("2028-03-01"))).toEqual([]);
  });

  it("una vigencia más corta que el umbral avisa desde el primer día", () => {
    const corta: Instrumento = { ...licencia, vigenteDesde: "2027-03-01", venceEl: "2027-03-20" };
    expect(avisosDebidos(corta, el("2027-03-01")).map((a) => a.umbralDias)).toEqual([90, 30]);
  });

  it("diasEntre cuenta días civiles, también cruzando un 29 de febrero", () => {
    expect(diasEntre("2028-02-28", "2028-03-01")).toBe(2);
    expect(diasEntre("2027-03-01", "2027-03-01")).toBe(0);
    expect(diasEntre("2027-03-02", "2027-03-01")).toBe(-1);
  });
});
