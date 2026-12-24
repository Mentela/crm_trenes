import { describe, expect, it } from "vitest";
import type { SistemaParaArranque } from "./arranque.ts";
import { avisoDeLicenciaVencida } from "./avisosDeLinea.ts";
import { avisosDebidos, avisosDeLaLinea, diaSiguiente, diasEntre, relojesDeAviso } from "./licencia.ts";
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

  it("REQ-STC-002: con 30 días o menos avisa solo el umbral más chico, aunque la licencia se vea por primera vez", () => {
    // El de 90 ya salió cuando faltaban 90; si la licencia se carga con 30 o menos, avisar los dos sería ruido.
    expect(avisosDebidos(licencia, el("2028-01-30"))).toEqual([
      { umbralDias: 30, venceEl: "2028-02-29", restanteDias: 30 },
    ]);
    expect(avisosDebidos(licencia, el("2028-02-29"))).toEqual([
      { umbralDias: 30, venceEl: "2028-02-29", restanteDias: 0 },
    ]);
  });

  it("REQ-STC-002: una licencia vencida sigue avisando, una vez por día hábil: ya no por umbral", () => {
    // ADR 0019: la API arranca y las rutas de operación de esa línea responden 503 `stc-no-habilitado`.
    const sistema: SistemaParaArranque = {
      linea: "belgrano",
      tipo: "stc_bcyl",
      instrumento: licencia,
      rigeDesde: "2027-03-01",
    };
    expect(avisoDeLicenciaVencida([sistema], "belgrano", el("2028-03-01"))).toEqual({
      motivo: "instrumento-vencido",
      sistema,
      instrumento: licencia,
      venceEl: "2028-02-29",
      umbralDias: null,
      restanteDias: -1,
    });
    expect(avisosDebidos(licencia, el("2028-03-01"))).toEqual([]);
  });

  it("una vigencia más corta que el umbral avisa desde el primer día", () => {
    const corta: Instrumento = { ...licencia, vigenteDesde: "2027-03-01", venceEl: "2027-03-20" };
    expect(avisosDebidos(corta, el("2027-03-01")).map((a) => a.umbralDias)).toEqual([30]);
  });

  it("diasEntre cuenta días civiles, también cruzando un 29 de febrero", () => {
    expect(diasEntre("2028-02-28", "2028-03-01")).toBe(2);
    expect(diasEntre("2027-03-01", "2027-03-01")).toBe(0);
    expect(diasEntre("2027-03-02", "2027-03-01")).toBe(-1);
  });
});

describe("avisos de la línea con el historial de instrumentos", () => {
  const vigenteHasta2028: SistemaParaArranque = {
    linea: "belgrano",
    tipo: "stc_bcyl",
    instrumento: { tipo: "licencia", referencia: "LIC-1", vigenteDesde: "2027-01-01", venceEl: "2028-12-31" },
    rigeDesde: "2027-03-01",
  };
  const renovacion = (vigenteDesde: string, venceEl = "2030-12-31") => ({
    tipo: "licencia" as const,
    referencia: "LIC-2",
    vigenteDesde,
    venceEl,
  });

  it("REQ-STC-002: avisa la licencia vigente a la fecha, no la última cargada", () => {
    const conRenovacionConHueco = { ...vigenteHasta2028, renovaciones: [renovacion("2029-02-01")] };
    expect(avisosDeLaLinea([conRenovacionConHueco], "belgrano", el("2028-10-02"))).toEqual({
      sistema: conRenovacionConHueco,
      instrumento: vigenteHasta2028.instrumento,
      avisos: [{ umbralDias: 90, venceEl: "2028-12-31", restanteDias: 90 }],
    });
  });

  it("REQ-STC-002: si la renovación ya rige desde el vencimiento, no se avisa", () => {
    const contigua = { ...vigenteHasta2028, renovaciones: [renovacion("2029-01-01")] };
    expect(avisosDeLaLinea([contigua], "belgrano", el("2028-12-01"))?.avisos).toEqual([]);
    const superpuesta = { ...vigenteHasta2028, renovaciones: [renovacion("2028-12-15")] };
    // Mientras la vigente cubre el día, manda la que vence más tarde: ya es la renovación, lejos de vencer.
    expect(avisosDeLaLinea([superpuesta], "belgrano", el("2028-12-20"))?.instrumento.referencia).toBe("LIC-2");
    expect(avisosDeLaLinea([superpuesta], "belgrano", el("2028-12-01"))?.avisos).toEqual([]);
  });

  it("REQ-STC-002: un cambio de sistema que rige desde el día siguiente al vencimiento también cubre la línea", () => {
    const alternativo: SistemaParaArranque = {
      linea: "belgrano",
      tipo: "alternativo",
      instrumento: { tipo: "contrato", referencia: "C-1", vigenteDesde: "2029-01-01", venceEl: "2033-12-31" },
      rigeDesde: "2029-01-01",
    };
    expect(avisosDeLaLinea([vigenteHasta2028, alternativo], "belgrano", el("2028-12-01"))?.avisos).toEqual([]);
    // Un simulador desde el día siguiente no cubre: se avisa.
    const simulador: SistemaParaArranque = { ...alternativo, tipo: "simulador", instrumento: null };
    expect(avisosDeLaLinea([vigenteHasta2028, simulador], "belgrano", el("2028-12-01"))?.avisos).toEqual([
      { umbralDias: 30, venceEl: "2028-12-31", restanteDias: 30 },
    ]);
  });

  it("REQ-STC-002: sin sistema que rija, con el simulador o sin instrumento vigente, no hay un vencimiento por venir que avisar", () => {
    expect(avisosDeLaLinea([vigenteHasta2028], "belgrano", el("2027-02-01"))).toBeNull();
    expect(avisosDeLaLinea([vigenteHasta2028], "urquiza", el("2028-12-01"))).toBeNull();
    expect(
      avisosDeLaLinea([{ ...vigenteHasta2028, tipo: "simulador", instrumento: null }], "belgrano", el("2028-12-01")),
    ).toBeNull();
    expect(avisosDeLaLinea([vigenteHasta2028], "belgrano", el("2029-01-01"))).toBeNull();
  });

  it("diaSiguiente pasa de mes, de año y por el 29 de febrero", () => {
    expect(diaSiguiente("2028-12-31")).toBe("2029-01-01");
    expect(diaSiguiente("2028-02-28")).toBe("2028-02-29");
    expect(diaSiguiente("2027-02-28")).toBe("2027-03-01");
  });
});
