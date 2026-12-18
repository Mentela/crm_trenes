import { describe, expect, it } from "vitest";
import {
  type CandidatoARecurrencia,
  enUnPasoANivel,
  inicioDeLaVentana,
  mismoKm,
  type PasoCercano,
  recurrencia,
  type SucesoARevisar,
  TOLERANCIA_DEL_KM,
  TOLERANCIA_DEL_PASO_KM,
} from "./recurrencia.ts";

const HORA = new Date("2027-08-10T12:00:00-03:00");

const candidato = (id: string, km: number, cambios: Partial<CandidatoARecurrencia> = {}): CandidatoARecurrencia => ({
  id,
  numero: `BEL-2027-${id}`,
  horaSuceso: new Date("2027-05-01T10:00:00-03:00"),
  linea: "belgrano",
  ramal: "c3",
  km,
  pasoANivel: null,
  clase: "accidente",
  categoria: "colision",
  subtipo: "paso_nivel",
  gravedad: "accidente_leve",
  estado: "registrado",
  ...cambios,
});

/** Todos los sucesos de estos tests son de Belgrano C3, salvo que digan otra cosa. */
const EN_C3 = { linea: "belgrano", ramal: "c3" } as const;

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

  it("REQ-SUC-035: el mismo km es la distancia real, 100 m o menos en el mismo ramal, no el km entero de la progresiva", () => {
    expect(TOLERANCIA_DEL_KM).toBe(0.1);
    const en = (km: number, ramal = "c3") => ({ linea: "belgrano", ramal, km });
    // De un km entero al otro, pero a 90 m: cuentan (antes no).
    expect(mismoKm(en(1.95), en(2.04))).toBe(true);
    // En el mismo km entero, pero a casi un km: no cuentan (antes sí).
    expect(mismoKm(en(1.001), en(1.999))).toBe(false);
    // 100 m exactos cuentan, a la milésima.
    expect(mismoKm(en(5), en(5.1))).toBe(true);
    expect(mismoKm(en(5), en(5.101))).toBe(false);
    // El mismo km en otro ramal, o en otra línea, no cuenta.
    expect(mismoKm(en(12.4), en(12.4, "c14"))).toBe(false);
    expect(mismoKm(en(12.4), { linea: "san_martin", ramal: "c3", km: 12.4 })).toBe(false);
  });

  it("REQ-SUC-035: un candidato del mismo km en otro ramal no es antecedente", () => {
    const r = recurrencia({
      suceso: { ...EN_C3, km: 12.4, horaSuceso: HORA, pasoANivel: null, categoria: "descarrilamiento", subtipo: null },
      candidatos: [candidato("otro-ramal", 12.4, { ramal: "c14" }), candidato("mismo", 12.45)],
      pasosCercanos: [],
    });
    expect(r.antecedentes.map((a) => [a.id, a.motivos])).toEqual([["mismo", ["km"]]]);
  });

  it("REQ-SUC-035: un suceso con antecedentes en el mismo km queda recurrente; sin antecedentes, no", () => {
    const r = recurrencia({
      suceso: {
        ...EN_C3,
        km: 210.5,
        horaSuceso: HORA,
        pasoANivel: null,
        categoria: "descarrilamiento",
        subtipo: "falla_tecnica",
      },
      candidatos: [
        candidato("a", 210.45, { horaSuceso: new Date("2027-03-01T10:00:00-03:00") }),
        candidato("b", 211.2),
        candidato("c", 210.6, { horaSuceso: new Date("2027-07-01T10:00:00-03:00") }),
        // En el mismo km entero de la progresiva, pero a 400 m: no cuenta.
        candidato("d", 210.1),
      ],
      pasosCercanos: [],
    });
    expect(r.recurrente).toBe(true);
    expect(r.toleranciaKm).toBe(0.1);
    expect(r.pasoANivel).toBeNull();
    // Del más reciente al más viejo, cada uno con por qué cuenta.
    expect(r.antecedentes.map((a) => [a.id, a.motivos])).toEqual([
      ["c", ["km"]],
      ["a", ["km"]],
    ]);
    expect(r.ventana).toEqual({ desde: new Date("2026-08-10T12:00:00-03:00"), hasta: HORA });

    const solo = recurrencia({
      suceso: { ...EN_C3, km: 210.5, horaSuceso: HORA, pasoANivel: null, categoria: "descarrilamiento", subtipo: null },
      candidatos: [candidato("b", 211.2)],
      pasosCercanos: [],
    });
    expect(solo).toMatchObject({ recurrente: false, antecedentes: [] });
  });

  it("REQ-SUC-035: un suceso en un paso a nivel cuenta los del mismo paso aunque caigan en otro km", () => {
    // El paso está en el km 300,05; el suceso se cargó en el 299,98 y un antecedente en el 300,10 (a 120 m).
    const pasos = [paso("pan-1", 300.05, 0.07), paso("pan-2", 300.4, 0.42)];
    const r = recurrencia({
      suceso: {
        ...EN_C3,
        km: 299.98,
        horaSuceso: HORA,
        pasoANivel: null,
        categoria: "colision",
        subtipo: "paso_nivel",
      },
      candidatos: [
        candidato("mismo-paso", 300.1),
        // Más cerca del otro paso: no es de este.
        candidato("otro-paso", 300.3),
        // A 80 m del suceso y a 150 m del paso: cuenta por el km, no por el paso.
        candidato("mismo-km", 299.9),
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
      suceso: {
        ...EN_C3,
        km: 300.02,
        horaSuceso: HORA,
        pasoANivel: "regular",
        categoria: "descarrilamiento",
        subtipo: null,
      },
      candidatos: [candidato("x", 300.06)],
      pasosCercanos: [paso("pan-1", 300.05, 0.03)],
    });
    expect(r.antecedentes.map((a) => a.motivos)).toEqual([["km", "paso_a_nivel"]]);
  });

  it("REQ-SUC-035: sin un paso a la distancia de tolerancia, o en un cruce irregular, solo cuenta el km", () => {
    const lejos = paso("pan-1", 300.45, 0.5);
    const r = recurrencia({
      suceso: {
        ...EN_C3,
        km: 299.95,
        horaSuceso: HORA,
        pasoANivel: null,
        categoria: "colision",
        subtipo: "paso_nivel",
      },
      candidatos: [candidato("x", 300.5)],
      pasosCercanos: [lejos],
    });
    expect(lejos.distanciaKm).toBeGreaterThan(TOLERANCIA_DEL_PASO_KM);
    expect(r).toMatchObject({ pasoANivel: null, recurrente: false });

    const cruce = recurrencia({
      suceso: {
        ...EN_C3,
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
      suceso: { ...EN_C3, km: 300, horaSuceso: HORA, pasoANivel: null, categoria: "descarrilamiento", subtipo: null },
      candidatos: [candidato("x", 300.4, { km: 301.02 })],
      pasosCercanos: [paso("pan-1", 300.01, 0.01)],
    });
    expect(r).toMatchObject({ pasoANivel: null, recurrente: false });
  });

  it("REQ-SUC-035: un antecedente cuenta por el paso solo si él también fue en un paso a nivel (SO-PE-001 V.3.3.7)", () => {
    const suceso: SucesoARevisar = {
      ...EN_C3,
      km: 300.02,
      horaSuceso: HORA,
      pasoANivel: null,
      categoria: "colision",
      subtipo: "paso_nivel",
    };
    const pasosCercanos = [paso("pan-1", 300.05, 0.03)];
    const descarrilamiento = { clase: "accidente", categoria: "descarrilamiento", subtipo: "falla_tecnica" } as const;
    const r = recurrencia({
      suceso,
      candidatos: [
        // Un descarrilamiento a 50 m, en el mismo paso: cuenta por el km, no por el paso.
        candidato("descarrilamiento", 300.07, descarrilamiento),
        // Otro a 120 m del suceso y 90 m del paso: ni por el km ni por el paso.
        candidato("lejos", 300.14, descarrilamiento),
        // El mismo descarrilamiento con el formulario /03 «regular»: fue en el paso y cuenta por él.
        candidato("con-formulario", 300.14, { ...descarrilamiento, pasoANivel: "regular" }),
        // Una colisión en un cruce irregular no es del paso de la red.
        candidato("cruce", 300.14, { pasoANivel: "cruce_irregular" }),
      ],
      pasosCercanos,
    });
    expect(Object.fromEntries(r.antecedentes.map((a) => [a.id, a.motivos]))).toEqual({
      descarrilamiento: ["km"],
      "con-formulario": ["paso_a_nivel"],
    });
  });
});
