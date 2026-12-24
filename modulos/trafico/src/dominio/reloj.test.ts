// Reloj de la comunicación del sistema de tráfico (REQ-TRA-002): desde la firma del contrato, avisa antes del día 120
// de la transición y antes de la TdP si la línea todavía no comunicó a la AC el sistema que va a regir.
import { calendarioAdministrativo } from "@crm/plazos";
import { describe, expect, it } from "vitest";
import { avisosDebidos, avisosDeLoVencido, diasEntre, estadoDeLosHitos, relojDeHito } from "./reloj.ts";

// Firma el 2 de noviembre de 2026: el día 120 es el 2 de marzo de 2027. TdP el 1 de marzo de 2027.
const transicion = { firmaDelContrato: "2026-11-02", tomaDePosesion: "2027-03-01" };
const a = (fechaHora: string) => new Date(`${fechaHora}-03:00`);

describe("relojes de los hitos", () => {
  it("REQ-TRA-002: el día 120 corre desde la firma y vence al final del día 120 (PBCG 3.2.11)", () => {
    const reloj = relojDeHito(transicion, "dia-120", 30);
    expect(reloj.inicio).toEqual(a("2026-11-02T00:00:00"));
    expect(reloj.vencimiento).toEqual(a("2027-03-02T23:59:59.999"));
  });

  it("REQ-TRA-002: la TdP vence al final del día anterior: el sistema se comunica antes de que rija (contrato 5.2.2 inc. 2)", () => {
    const reloj = relojDeHito(transicion, "toma-de-posesion", 30);
    expect(reloj.vencimiento).toEqual(a("2027-02-28T23:59:59.999"));
  });

  it("diasEntre cuenta días civiles", () => {
    expect(diasEntre("2027-02-01", "2027-03-02")).toBe(29);
    expect(diasEntre("2027-03-02", "2027-02-01")).toBe(-29);
  });
});

describe("avisos debidos", () => {
  it("REQ-TRA-002: lejos de los dos hitos no avisa", () => {
    expect(avisosDebidos(transicion, a("2026-12-01T10:00:00"))).toEqual([]);
  });

  it("REQ-TRA-002: a 30 días del último día antes de la TdP avisa por la TdP; el día 120 todavía no", () => {
    // 29 de enero: faltan 30 días para el 28 de febrero y 32 para el 2 de marzo.
    expect(avisosDebidos(transicion, a("2027-01-29T08:00:00"))).toEqual([
      { hito: "toma-de-posesion", umbralDias: 30, venceEl: "2027-02-28", restanteDias: 30 },
    ]);
    expect(avisosDebidos(transicion, a("2027-01-28T23:00:00"))).toEqual([]);
  });

  it("REQ-TRA-002: a 7 días avisan los dos umbrales de los dos hitos", () => {
    expect(avisosDebidos(transicion, a("2027-02-23T08:00:00"))).toEqual([
      { hito: "dia-120", umbralDias: 30, venceEl: "2027-03-02", restanteDias: 7 },
      { hito: "dia-120", umbralDias: 7, venceEl: "2027-03-02", restanteDias: 7 },
      { hito: "toma-de-posesion", umbralDias: 30, venceEl: "2027-02-28", restanteDias: 5 },
      { hito: "toma-de-posesion", umbralDias: 7, venceEl: "2027-02-28", restanteDias: 5 },
    ]);
  });

  it("REQ-TRA-002: un hito vencido ya no avisa «antes»", () => {
    expect(avisosDebidos(transicion, a("2027-03-01T08:00:00"))).toEqual([
      { hito: "dia-120", umbralDias: 30, venceEl: "2027-03-02", restanteDias: 1 },
      { hito: "dia-120", umbralDias: 7, venceEl: "2027-03-02", restanteDias: 1 },
    ]);
    expect(avisosDebidos(transicion, a("2027-03-03T08:00:00"))).toEqual([]);
  });
});

describe("avisos de lo vencido", () => {
  const calendario = calendarioAdministrativo();

  it("REQ-TRA-002: hasta el último día del plazo no hay nada vencido", () => {
    expect(avisosDeLoVencido(transicion, a("2027-02-26T23:59:00"), calendario)).toEqual([]);
    // Martes 2 de marzo, último minuto del día 120: solo está vencida la TdP, que fue el lunes.
    expect(avisosDeLoVencido(transicion, a("2027-03-02T23:59:00"), calendario).map((v) => v.hito)).toEqual([
      "toma-de-posesion",
    ]);
  });

  it("REQ-TRA-002: vencido un hito, avisa sin umbral y con los días que pasaron", () => {
    expect(avisosDeLoVencido(transicion, a("2027-03-01T06:23:00"), calendario)).toEqual([
      { hito: "toma-de-posesion", umbralDias: null, venceEl: "2027-02-28", restanteDias: -1 },
    ]);
    expect(avisosDeLoVencido(transicion, a("2027-03-03T06:23:00"), calendario)).toEqual([
      { hito: "dia-120", umbralDias: null, venceEl: "2027-03-02", restanteDias: -1 },
      { hito: "toma-de-posesion", umbralDias: null, venceEl: "2027-02-28", restanteDias: -3 },
    ]);
  });

  it("REQ-TRA-002: en sábado, domingo o feriado no avisa lo vencido", () => {
    // 6 y 7 de marzo de 2027, fin de semana; 24, Día de la Memoria; 26, Viernes Santo.
    for (const dia of ["2027-03-06", "2027-03-07", "2027-03-24", "2027-03-26"]) {
      expect(avisosDeLoVencido(transicion, a(`${dia}T06:23:00`), calendario), dia).toEqual([]);
    }
    expect(avisosDeLoVencido(transicion, a("2027-03-25T06:23:00"), calendario)).toHaveLength(2);
  });
});

describe("estado de los hitos", () => {
  it("REQ-TRA-002: sin comunicación, cada hito dice si está en curso, por vencer o vencido", () => {
    // «Por vencer» desde el primer aviso (30 días).
    expect(estadoDeLosHitos(transicion, null, a("2027-01-29T10:00:00"))).toEqual([
      { hito: "dia-120", venceEl: "2027-03-02", estado: "en_curso" },
      { hito: "toma-de-posesion", venceEl: "2027-02-28", estado: "por_vencer" },
    ]);
    expect(estadoDeLosHitos(transicion, null, a("2027-03-01T10:00:00"))).toEqual([
      { hito: "dia-120", venceEl: "2027-03-02", estado: "por_vencer" },
      { hito: "toma-de-posesion", venceEl: "2027-02-28", estado: "vencido" },
    ]);
  });

  it("REQ-TRA-002: con la comunicación vigente los dos hitos quedan cumplidos", () => {
    expect(estadoDeLosHitos(transicion, "2027-01-15", a("2027-03-10T10:00:00"))).toEqual([
      { hito: "dia-120", venceEl: "2027-03-02", estado: "cumplido" },
      { hito: "toma-de-posesion", venceEl: "2027-02-28", estado: "cumplido" },
    ]);
  });

  it("una comunicación anterior a la firma (la firma se corrigió después) cuenta como cumplida al empezar", () => {
    expect(estadoDeLosHitos(transicion, "2026-10-01", a("2027-03-10T10:00:00")).map((h) => h.estado)).toEqual([
      "cumplido",
      "cumplido",
    ]);
  });
});
