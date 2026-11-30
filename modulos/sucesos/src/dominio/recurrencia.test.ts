import { describe, expect, it } from "vitest";
import {
  type CandidatoARecurrencia,
  enUnPasoANivel,
  inicioDeLaVentana,
  kilometroDe,
  type PasoCercano,
  recurrencia,
  TOLERANCIA_DEL_PASO_KM,
} from "./recurrencia.ts";

const HORA = new Date("2027-08-10T12:00:00-03:00");

const candidato = (id: string, km: number, cambios: Partial<CandidatoARecurrencia> = {}): CandidatoARecurrencia => ({
  id,
  numero: `BEL-2027-${id}`,
  horaSuceso: new Date("2027-05-01T10:00:00-03:00"),
  km,
  clase: "accidente",
  categoria: "colision",
  subtipo: "paso_nivel",
  gravedad: "accidente_leve",
  estado: "registrado",
  ...cambios,
});

const paso = (id: string, km: number, distanciaKm: number): PasoCercano => ({
  pasoANivelId: id,
  km,
  distanciaKm,
  denominacion: `Calle ${id}`,
});

describe("recurrencia por km y paso a nivel", () => {
  it("REQ-SUC-035: la ventana son los 12 meses anteriores al suceso (SO-PE-001 V.2.1: analizar la frecuencia)", () => {
    expect(inicioDeLaVentana(HORA)).toEqual(new Date("2026-08-10T12:00:00-03:00"));
    // Un 29 de febrero vuelve al 28 del año anterior, no al 1 de marzo.
    expect(inicioDeLaVentana(new Date("2028-02-29T15:00:00Z"))).toEqual(new Date("2027-02-28T15:00:00Z"));
  });

  it("REQ-SUC-035: el km es el kilómetro entero de la progresiva, a la milésima", () => {
    expect(kilometroDe(210.5)).toBe(210);
    expect(kilometroDe(210)).toBe(210);
    expect(kilometroDe(209.9999)).toBe(210);
  });

  it("REQ-SUC-035: un suceso con antecedentes en el mismo km queda recurrente; sin antecedentes, no", () => {
    const r = recurrencia({
      suceso: {
        km: 210.5,
        horaSuceso: HORA,
        pasoANivel: null,
        categoria: "descarrilamiento",
        subtipo: "falla_tecnica",
      },
      candidatos: [
        candidato("a", 210.1, { horaSuceso: new Date("2027-03-01T10:00:00-03:00") }),
        candidato("b", 211.2),
        candidato("c", 210.9, { horaSuceso: new Date("2027-07-01T10:00:00-03:00") }),
      ],
      pasosCercanos: [],
    });
    expect(r.recurrente).toBe(true);
    expect(r.kilometro).toBe(210);
    expect(r.pasoANivel).toBeNull();
    // Del más reciente al más viejo, cada uno con por qué cuenta.
    expect(r.antecedentes.map((a) => [a.id, a.motivos])).toEqual([
      ["c", ["km"]],
      ["a", ["km"]],
    ]);
    expect(r.ventana).toEqual({ desde: new Date("2026-08-10T12:00:00-03:00"), hasta: HORA });

    const solo = recurrencia({
      suceso: { km: 210.5, horaSuceso: HORA, pasoANivel: null, categoria: "descarrilamiento", subtipo: null },
      candidatos: [candidato("b", 211.2)],
      pasosCercanos: [],
    });
    expect(solo).toMatchObject({ recurrente: false, antecedentes: [] });
  });

  it("REQ-SUC-035: un suceso en un paso a nivel cuenta los del mismo paso aunque caigan en otro km", () => {
    // El paso está en el km 300,05; el suceso se cargó en el 299,98 y un antecedente en el 300,10.
    const pasos = [paso("pan-1", 300.05, 0.07), paso("pan-2", 300.4, 0.42)];
    const r = recurrencia({
      suceso: { km: 299.98, horaSuceso: HORA, pasoANivel: null, categoria: "colision", subtipo: "paso_nivel" },
      candidatos: [
        candidato("mismo-paso", 300.1),
        // Más cerca del otro paso: no es de este.
        candidato("otro-paso", 300.3),
        candidato("mismo-km", 299.2),
      ],
      pasosCercanos: pasos,
    });
    expect(r.pasoANivel).toEqual({ pasoANivelId: "pan-1", km: 300.05, distanciaKm: 0.07, denominacion: "Calle pan-1" });
    expect(r.recurrente).toBe(true);
    expect(Object.fromEntries(r.antecedentes.map((a) => [a.id, a.motivos]))).toEqual({
      "mismo-paso": ["paso_a_nivel"],
      "mismo-km": ["km"],
    });
  });

  it("REQ-SUC-035: un antecedente en el mismo km y el mismo paso lleva los dos motivos", () => {
    const r = recurrencia({
      suceso: { km: 300.02, horaSuceso: HORA, pasoANivel: "regular", categoria: "descarrilamiento", subtipo: null },
      candidatos: [candidato("x", 300.06)],
      pasosCercanos: [paso("pan-1", 300.05, 0.03)],
    });
    expect(r.antecedentes.map((a) => a.motivos)).toEqual([["km", "paso_a_nivel"]]);
  });

  it("REQ-SUC-035: sin un paso a la distancia de tolerancia, o en un cruce irregular, solo cuenta el km", () => {
    const lejos = paso("pan-1", 300.45, 0.5);
    const r = recurrencia({
      suceso: { km: 299.95, horaSuceso: HORA, pasoANivel: null, categoria: "colision", subtipo: "paso_nivel" },
      candidatos: [candidato("x", 300.5)],
      pasosCercanos: [lejos],
    });
    expect(lejos.distanciaKm).toBeGreaterThan(TOLERANCIA_DEL_PASO_KM);
    expect(r).toMatchObject({ pasoANivel: null, recurrente: false });

    const cruce = recurrencia({
      suceso: {
        km: 300,
        horaSuceso: HORA,
        pasoANivel: "cruce_irregular",
        categoria: "colision",
        subtipo: "paso_nivel",
      },
      candidatos: [candidato("x", 301.01)],
      pasosCercanos: [paso("pan-1", 300.01, 0.01)],
    });
    expect(cruce.pasoANivel).toBeNull();
  });

  it("REQ-SUC-035: un suceso fuera de un paso a nivel no busca pasos", () => {
    expect(enUnPasoANivel({ pasoANivel: null, categoria: "descarrilamiento", subtipo: "falla_tecnica" })).toBe(false);
    expect(enUnPasoANivel({ pasoANivel: null, categoria: "colision", subtipo: "paso_nivel" })).toBe(true);
    expect(enUnPasoANivel({ pasoANivel: null, categoria: "suicida", subtipo: "paso_nivel" })).toBe(true);
    expect(enUnPasoANivel({ pasoANivel: "regular", categoria: "otros", subtipo: null })).toBe(true);
    expect(enUnPasoANivel({ pasoANivel: "cruce_irregular", categoria: "colision", subtipo: "paso_nivel" })).toBe(false);
    const r = recurrencia({
      suceso: { km: 300, horaSuceso: HORA, pasoANivel: null, categoria: "descarrilamiento", subtipo: null },
      candidatos: [candidato("x", 300.4, { km: 301.02 })],
      pasosCercanos: [paso("pan-1", 300.01, 0.01)],
    });
    expect(r).toMatchObject({ pasoANivel: null, recurrente: false });
  });
});
