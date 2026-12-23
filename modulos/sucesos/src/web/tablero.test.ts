import { describe, expect, it } from "vitest";
import { ESTADOS_DEL_RELOJ } from "../dominio/relojes.ts";
import { NOMBRES_DE_RELOJ } from "../dominio/tablero.ts";
import { RELOJES } from "./detalle.ts";
import {
  ESTADOS_DE_RELOJ,
  estadoDelReloj,
  formatearUp,
  formatearUsd,
  periodoDeIndicadores,
  type RelojDelTablero,
  relojesPorUrgencia,
  resumenDelTablero,
  rutaDeIndicadores,
  rutaDelTablero,
  textoDeExposicion,
  textoDeRecurrencia,
} from "./tablero.ts";

const reloj = (cambios: Partial<RelojDelTablero> = {}): RelojDelTablero => ({
  clave: "restablecimiento",
  tipo: "restablecimiento",
  nombre: "Restablecer la circulación",
  inicio: "2026-11-27T12:00:00.000Z",
  vence: "2026-11-28T12:00:00.000Z",
  avisoDesde: "2026-11-28T06:00:00.000Z",
  cumplidoEn: null,
  estado: "en_curso",
  exposicion: null,
  ...cambios,
});

describe("tablero de sucesos: el estado de cada reloj", () => {
  it("REQ-SUC-034: dice los cinco estados con las palabras del dominio, un tono y un ícono propio", () => {
    expect(Object.fromEntries(Object.entries(ESTADOS_DE_RELOJ).map(([k, v]) => [k, v.texto]))).toEqual(
      ESTADOS_DEL_RELOJ,
    );
    const iconos = new Set(Object.values(ESTADOS_DE_RELOJ).map((e) => e.icono));
    expect(iconos.size).toBe(Object.keys(ESTADOS_DEL_RELOJ).length);
  });

  it("REQ-SUC-006: un envío retroactivo con constancia está a validar, ni cumplido ni vencido, aunque pase la hora", () => {
    const aValidar = reloj({ tipo: "hecho_relevante", aValidarEn: "2026-11-27T20:00:00Z" });
    expect(estadoDelReloj(aValidar, new Date("2026-11-28T05:00:00Z"))).toBe("a_validar");
    expect(estadoDelReloj(aValidar, new Date("2026-11-29T00:00:00Z"))).toBe("a_validar");
    expect(ESTADOS_DE_RELOJ.a_validar).toMatchObject({ texto: "A validar", tono: "neutro" });
    expect(resumenDelTablero([{ relojes: [aValidar] }], new Date("2026-11-29T00:00:00Z"))).toMatchObject({
      vencidos: 0,
      porVencer: 0,
    });
  });

  it("REQ-SUC-034: cada tipo de reloj del tablero tiene su norma en la pantalla", () => {
    for (const tipo of Object.keys(NOMBRES_DE_RELOJ))
      expect(RELOJES[tipo]?.nombre).toBe(NOMBRES_DE_RELOJ[tipo as never]);
  });

  it("REQ-SUC-034: evalúa el estado con la hora que corre, sin volver a pedir el tablero", () => {
    const r = reloj();
    expect(estadoDelReloj(r, new Date("2026-11-28T05:59:00Z"))).toBe("en_curso");
    expect(estadoDelReloj(r, new Date("2026-11-28T06:00:00Z"))).toBe("por_vencer");
    expect(estadoDelReloj(r, new Date("2026-11-28T12:00:00Z"))).toBe("por_vencer");
    expect(estadoDelReloj(r, new Date("2026-11-28T12:00:01Z"))).toBe("vencido");
    expect(estadoDelReloj(reloj({ cumplidoEn: "2026-11-28T11:00:00Z" }), new Date("2026-11-29T00:00:00Z"))).toBe(
      "cumplido",
    );
    expect(estadoDelReloj(reloj({ cumplidoEn: "2026-11-28T13:00:00Z" }), new Date("2026-11-29T00:00:00Z"))).toBe(
      "cumplido_tarde",
    );
  });

  it("REQ-SUC-034: ordena los relojes del más comprometido al cumplido y les suma la norma", () => {
    const ahora = new Date("2026-11-28T08:00:00Z");
    const relojes = [
      reloj({
        clave: "expediente",
        tipo: "expediente",
        vence: "2026-12-04T12:00:00Z",
        avisoDesde: "2026-12-03T00:00:00Z",
      }),
      reloj({ clave: "restitucion", tipo: "restitucion", cumplidoEn: "2026-11-27T14:00:00Z" }),
      reloj({ clave: "hecho_relevante", tipo: "hecho_relevante", vence: "2026-11-28T07:00:00Z" }),
      reloj(),
    ];
    const ordenados = relojesPorUrgencia(relojes, ahora);
    expect(ordenados.map((r) => [r.clave, r.estado])).toEqual([
      ["hecho_relevante", "vencido"],
      ["restablecimiento", "por_vencer"],
      ["expediente", "en_curso"],
      ["restitucion", "cumplido"],
    ]);
    expect(ordenados[0]?.norma).toBe("Contrato 24.3.1 y 4.1.1 inc. 20");
  });

  it("REQ-SUC-034: resume cuántos sucesos están abiertos y cuántos relojes vencidos y por vencer hay", () => {
    const ahora = new Date("2026-11-28T08:00:00Z");
    const suceso = (id: string, relojes: RelojDelTablero[]) => ({ id, relojes });
    expect(
      resumenDelTablero(
        [suceso("a", [reloj(), reloj({ clave: "x", vence: "2026-11-28T07:00:00Z" })]), suceso("b", [])],
        ahora,
      ),
    ).toEqual({ sucesos: 2, vencidos: 1, porVencer: 1 });
  });
});

describe("tablero de sucesos: los pedidos", () => {
  it("REQ-SUC-034: filtra por el alcance de la vista, el escenario y el cursor, sin parámetros vacíos", () => {
    expect(rutaDelTablero({})).toBe("/api/sucesos/tablero");
    expect(rutaDelTablero({ linea: "belgrano", ramal: "c3", escenario: "belgrano_piso", despuesDe: "abc=" })).toBe(
      "/api/sucesos/tablero?linea=belgrano&ramal=c3&escenario=belgrano_piso&despuesDe=abc%3D",
    );
    expect(rutaDelTablero({ linea: null, ramal: null, escenario: "" })).toBe("/api/sucesos/tablero");
  });

  it("REQ-SUC-035: los indicadores son de los últimos 12 meses calendario, por la fecha en Argentina", () => {
    // 28/11 a las 23:30 en Argentina ya es 29/11 en UTC.
    const periodo = periodoDeIndicadores(new Date("2026-11-29T02:30:00Z"));
    expect(periodo).toEqual({ desde: "2025-12-01", hasta: "2026-11-28" });
    expect(rutaDeIndicadores(periodo, { linea: "belgrano", ramal: null })).toBe(
      "/api/sucesos/indicadores?desde=2025-12-01&hasta=2026-11-28&linea=belgrano",
    );
    expect(periodoDeIndicadores(new Date("2026-01-10T12:00:00Z")).desde).toBe("2025-02-01");
  });
});

describe("tablero de sucesos: la exposición y la recurrencia", () => {
  it("REQ-SUC-036: la exposición se lee en UP y en US$ con su escenario y su norma, y nunca como exigible", () => {
    expect(formatearUsd(2596.5)).toBe("US$ 2.596,50");
    expect(formatearUp(1200)).toBe("1.200 UP");
    expect(
      textoDeExposicion({
        rotulo: "Exposición de referencia",
        exigible: false,
        up: 1200,
        dias: 2,
        usd: 2596.5,
        norma: "Anexo IV 5.5",
        descripcion: "Demora en restablecer",
        escenario: {
          id: "belgrano_tope",
          nombre: "Belgrano · tope",
          linea: "belgrano",
          peajeMaximo: 0.02163,
          norma: "PBCP Belgrano 7.2",
        },
      }),
    ).toBe("1.200 UP · US$ 2.596,50 con Belgrano · tope · 2 días de demora · Anexo IV 5.5 · no exigible");
  });

  it("REQ-SUC-035: un suceso recurrente dice cuántos antecedentes tiene y dónde; uno que no, nada", () => {
    const base = {
      recurrente: true,
      km: 12.4,
      toleranciaKm: 0.1,
      pasoANivel: null,
      antecedentes: [{ id: "a" }, { id: "b" }],
    };
    // SO-PE-001 V.2.1: el mismo km es la distancia real al suceso, no el km entero de la progresiva.
    expect(textoDeRecurrencia(base)).toBe("Recurrente: 2 antecedentes en 12 meses a 100 m o menos del km 12,400");
    expect(
      textoDeRecurrencia({
        ...base,
        antecedentes: [{ id: "a" }],
        pasoANivel: { denominacion: "PaN Ruta 9" },
      }),
    ).toBe("Recurrente: 1 antecedente en 12 meses en PaN Ruta 9");
    expect(textoDeRecurrencia({ ...base, recurrente: false, antecedentes: [] })).toBeNull();
  });
});
