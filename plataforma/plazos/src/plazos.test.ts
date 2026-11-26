import { aProblema, ErrorDeDominio } from "@crm/nucleo";
import { describe, expect, it } from "vitest";
import {
  calcularVencimiento,
  calendarioAdministrativo,
  calendarioBancario,
  crearReloj,
  cumplirReloj,
  evaluarReloj,
  fechaCivilAR,
  sumarDiasCorridos,
  sumarDiasHabiles,
  sumarHoras,
} from "./index.ts";

const adm = calendarioAdministrativo();
const ban = calendarioBancario();
const iso = (d: Date) => d.toISOString();
const HORA = 3_600_000;

describe("cómputo de plazos", () => {
  it("REQ-PLA-005: suma N días hábiles salteando fines de semana y feriados", () => {
    // Lunes 16/11/2026 10:00 → 17, 18, 19, 20, (21-22 fin de semana, 23 feriado), 24.
    const vence = sumarDiasHabiles(new Date("2026-11-16T13:00:00.000Z"), 5, adm);
    expect(fechaCivilAR(vence)).toBe("2026-11-24");
    expect(iso(vence)).toBe("2026-11-25T02:59:59.999Z");
  });

  it("REQ-PLA-005: cuenta desde el día argentino aunque en UTC ya sea el siguiente", () => {
    // 16/11 23:30 en Argentina es 17/11 02:30 UTC: el primer día hábil es el 17.
    const vence = sumarDiasHabiles(new Date("2026-11-17T02:30:00.000Z"), 1, adm);
    expect(fechaCivilAR(vence)).toBe("2026-11-17");
  });

  it("REQ-PLA-005: hábiles bancarios usan su propio calendario", () => {
    // Jueves 05/11/2026: el viernes 6 es hábil administrativo pero no bancario (Día del Bancario).
    const desde = new Date("2026-11-05T15:00:00.000Z");
    expect(fechaCivilAR(sumarDiasHabiles(desde, 1, adm))).toBe("2026-11-06");
    expect(fechaCivilAR(sumarDiasHabiles(desde, 1, ban))).toBe("2026-11-09");
    // Martes 23/03/2027: 24 feriado; 25 Jueves Santo (bancos cerrados); 26 Viernes Santo.
    const semanaSanta = new Date("2027-03-23T15:00:00.000Z");
    expect(fechaCivilAR(sumarDiasHabiles(semanaSanta, 1, adm))).toBe("2027-03-25");
    expect(fechaCivilAR(sumarDiasHabiles(semanaSanta, 1, ban))).toBe("2027-03-29");
  });

  it("REQ-PLA-005: un plazo en días corridos que vence en inhábil pasa al hábil siguiente", () => {
    // Contrato 1.2.1.15. Viernes 13/11/2026 + 10 días = lunes 23 (feriado) → martes 24.
    const desde = new Date("2026-11-13T15:00:00.000Z");
    expect(fechaCivilAR(sumarDiasCorridos(desde, 10))).toBe("2026-11-23");
    expect(iso(sumarDiasCorridos(desde, 10, adm))).toBe("2026-11-25T02:59:59.999Z");
    expect(fechaCivilAR(sumarDiasCorridos(desde, 4, adm))).toBe("2026-11-17");
  });

  it("suma horas corridas sin mirar el calendario", () => {
    expect(iso(sumarHoras(new Date("2026-11-21T12:00:00.000Z"), 24))).toBe("2026-11-22T12:00:00.000Z");
    expect(iso(sumarHoras(new Date("2026-11-21T12:00:00.000Z"), 1.5))).toBe("2026-11-21T13:30:00.000Z");
  });

  it("calcula el vencimiento de cada clase de plazo", () => {
    const inicio = new Date("2026-11-16T13:00:00.000Z");
    expect(iso(calcularVencimiento(inicio, { unidad: "horas", cantidad: 48 }))).toBe("2026-11-18T13:00:00.000Z");
    expect(fechaCivilAR(calcularVencimiento(inicio, { unidad: "dias_corridos", cantidad: 7 }))).toBe("2026-11-23");
    expect(fechaCivilAR(calcularVencimiento(inicio, { unidad: "dias_corridos", cantidad: 7, calendario: adm }))).toBe(
      "2026-11-24",
    );
    expect(fechaCivilAR(calcularVencimiento(inicio, { unidad: "dias_habiles", cantidad: 15, calendario: adm }))).toBe(
      "2026-12-09",
    );
  });

  it("rechaza cantidades y fechas inválidas con un error de dominio por campo", () => {
    const inicio = new Date("2026-11-16T13:00:00.000Z");
    expect(() => sumarDiasHabiles(inicio, 0, adm)).toThrow(ErrorDeDominio);
    expect(() => sumarDiasHabiles(inicio, 2.5, adm)).toThrow(ErrorDeDominio);
    expect(() => sumarDiasCorridos(inicio, -1)).toThrow(ErrorDeDominio);
    expect(() => sumarHoras(inicio, 0)).toThrow(ErrorDeDominio);
    expect(() => sumarHoras(inicio, Number.POSITIVE_INFINITY)).toThrow(ErrorDeDominio);
    expect(() => sumarHoras(new Date("x"), 1)).toThrow(ErrorDeDominio);
    const desdeJson = JSON.parse('{"unidad":"semanas","cantidad":2}') as Parameters<typeof calcularVencimiento>[1];
    expect(() => calcularVencimiento(inicio, desdeJson)).toThrow(ErrorDeDominio);
    try {
      sumarDiasHabiles(inicio, -3, adm);
      expect.unreachable();
    } catch (error) {
      expect(aProblema(error)).toMatchObject({ status: 422, codigo: "plazo-invalido" });
      expect(aProblema(error).errores?.[0]?.campo).toBe("cantidad");
    }
  });
});

describe("relojes", () => {
  const inicio = new Date("2026-11-16T12:10:00.000Z");
  const reloj24h = crearReloj({ inicio, plazo: { unidad: "horas", cantidad: 24 }, umbral: { horasAntes: 6 } });
  const en = (s: string) => evaluarReloj(reloj24h, new Date(s));

  it("REQ-PLA-005: un reloj de 24 h corridas avisa en el umbral configurado", () => {
    expect(iso(reloj24h.vencimiento)).toBe("2026-11-17T12:10:00.000Z");
    expect(iso(reloj24h.avisoDesde)).toBe("2026-11-17T06:10:00.000Z");
    expect(en("2026-11-16T13:00:00.000Z").estado).toBe("en_curso");
    expect(en("2026-11-17T06:09:59.999Z").estado).toBe("en_curso");
    expect(en("2026-11-17T06:10:00.000Z").estado).toBe("por_vencer");
    expect(en("2026-11-17T12:10:00.000Z").estado).toBe("por_vencer");
    expect(en("2026-11-17T12:10:00.001Z").estado).toBe("vencido");
  });

  it("REQ-PLA-005: el umbral también se configura como fracción consumida del plazo", () => {
    const reloj = crearReloj({ inicio, plazo: { unidad: "horas", cantidad: 24 }, umbral: { fraccionConsumida: 0.5 } });
    expect(iso(reloj.avisoDesde)).toBe("2026-11-17T00:10:00.000Z");
    expect(evaluarReloj(reloj, new Date("2026-11-17T00:09:00.000Z")).estado).toBe("en_curso");
    expect(evaluarReloj(reloj, new Date("2026-11-17T00:10:00.000Z")).estado).toBe("por_vencer");
  });

  it("REQ-PLA-005: un reloj en días hábiles vence al final del día con su calendario", () => {
    // Contrato 7.4.3.2: objeción a una obra adicional en 15 días hábiles; el silencio es conformidad.
    const reloj = crearReloj({
      inicio: new Date("2026-11-16T13:00:00.000Z"),
      plazo: { unidad: "dias_habiles", cantidad: 15, calendario: adm },
      umbral: { horasAntes: 72 },
    });
    expect(iso(reloj.vencimiento)).toBe("2026-12-10T02:59:59.999Z");
    expect(evaluarReloj(reloj, new Date("2026-12-07T12:00:00.000Z")).estado).toBe("por_vencer");
    expect(evaluarReloj(reloj, new Date("2026-12-10T03:00:00.000Z")).estado).toBe("vencido");
  });

  it("sin umbral explícito avisa cuando queda el último cuarto del plazo", () => {
    const reloj = crearReloj({ inicio, plazo: { unidad: "horas", cantidad: 24 } });
    expect(iso(reloj.avisoDesde)).toBe("2026-11-17T06:10:00.000Z");
  });

  it("informa restante, transcurrido y fracción consumida", () => {
    const e = en("2026-11-16T18:10:00.000Z");
    expect(e).toEqual({
      estado: "en_curso",
      restanteMs: 18 * HORA,
      transcurridoMs: 6 * HORA,
      fraccion: 0.25,
      aTiempo: null,
    });
    const vencido = en("2026-11-17T14:10:00.000Z");
    expect(vencido).toMatchObject({ estado: "vencido", restanteMs: -2 * HORA, fraccion: 1 });
    const antes = en("2026-11-16T12:00:00.000Z");
    expect(antes).toMatchObject({ estado: "en_curso", transcurridoMs: 0, fraccion: 0 });
  });

  it("un reloj cumplido queda cumplido y dice si fue a tiempo", () => {
    const cumplido = cumplirReloj(reloj24h, new Date("2026-11-16T15:00:00.000Z"));
    expect(reloj24h.cumplidoEn).toBeNull(); // no muta el original
    expect(evaluarReloj(cumplido, new Date("2026-11-18T00:00:00.000Z"))).toEqual({
      estado: "cumplido",
      restanteMs: null,
      transcurridoMs: 2 * HORA + 50 * 60_000,
      fraccion: 1,
      aTiempo: true,
    });
    const tarde = cumplirReloj(reloj24h, new Date("2026-11-17T13:00:00.000Z"));
    expect(evaluarReloj(tarde, new Date("2026-11-18T00:00:00.000Z"))).toMatchObject({
      estado: "cumplido",
      aTiempo: false,
    });
    const yaCumplido = crearReloj({
      inicio,
      plazo: { unidad: "horas", cantidad: 24 },
      cumplidoEn: new Date("2026-11-16T13:00:00.000Z"),
    });
    expect(evaluarReloj(yaCumplido, new Date("2026-11-20T00:00:00.000Z")).estado).toBe("cumplido");
  });

  it("un umbral mayor que el plazo avisa desde el inicio", () => {
    const reloj = crearReloj({ inicio, plazo: { unidad: "horas", cantidad: 2 }, umbral: { horasAntes: 5 } });
    expect(iso(reloj.avisoDesde)).toBe(iso(inicio));
    expect(evaluarReloj(reloj, inicio).estado).toBe("por_vencer");
  });

  it("rechaza umbrales inválidos y un cumplimiento anterior al inicio", () => {
    const plazo = { unidad: "horas", cantidad: 24 } as const;
    expect(() => crearReloj({ inicio, plazo, umbral: { horasAntes: -1 } })).toThrow(ErrorDeDominio);
    expect(() => crearReloj({ inicio, plazo, umbral: { fraccionConsumida: 0 } })).toThrow(ErrorDeDominio);
    expect(() => crearReloj({ inicio, plazo, umbral: { fraccionConsumida: 1.2 } })).toThrow(ErrorDeDominio);
    expect(() => crearReloj({ inicio: new Date("x"), plazo })).toThrow(ErrorDeDominio);
    expect(() => cumplirReloj(reloj24h, new Date("2026-11-16T12:00:00.000Z"))).toThrow(ErrorDeDominio);
    expect(() => evaluarReloj(reloj24h, new Date("x"))).toThrow(ErrorDeDominio);
  });
});
