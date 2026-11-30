import { ErrorDeDominio } from "@crm/nucleo";
import { calendarioAdministrativo } from "@crm/plazos";
import { describe, expect, it } from "vitest";
import {
  escenarioPorOmision,
  exposicionDelRelojGuardado,
  exposicionDeReferencia,
  MULTA_DEL_RELOJ,
  ROTULO_DE_EXPOSICION,
} from "./exposicion.ts";
import { ESCENARIOS_DE_PEAJE, escenarioDePeaje, MULTAS_DE_REFERENCIA, valorDeLaUP } from "./penalidades.ts";
import { type EntradaDeRelojes, type RelojDelSuceso, relojesDelSuceso, type TipoDeReloj } from "./relojes.ts";
import type { RelojGuardado } from "./tablero.ts";

const HORA = 3_600_000;
const conocido = new Date("2026-11-16T09:10:00-03:00");
const mas = (d: Date, horas: number) => new Date(d.getTime() + horas * HORA);

const base: EntradaDeRelojes = {
  clase: "accidente",
  interrumpe: true,
  motivosDeHechoRelevante: ["Accidente grave"],
  horaSuceso: conocido,
  horaConocimiento: conocido,
};

function reloj(tipo: TipoDeReloj, entrada: Partial<EntradaDeRelojes> = {}): RelojDelSuceso {
  const r = relojesDelSuceso({ ...base, ...entrada }, calendarioAdministrativo()).find((x) => x.tipo === tipo);
  if (!r) throw new Error(`No se abrió el reloj ${tipo}`);
  return r;
}

const topeBelgrano = escenarioDePeaje("belgrano_tope");
const pisoBelgrano = escenarioDePeaje("belgrano_piso");

describe("multas y escenarios de peaje", () => {
  it("REQ-SUC-036: la UP vale 100 veces el peaje máximo (anexo IV 3)", () => {
    expect(valorDeLaUP(0.02163)).toBeCloseTo(2.163, 10);
  });

  it("REQ-SUC-036: el módulo trae el piso y el tope del peaje máximo de cada línea", () => {
    expect(ESCENARIOS_DE_PEAJE.map((e) => [e.id, e.peajeMaximo])).toEqual([
      ["belgrano_piso", 0.00755],
      ["belgrano_tope", 0.02163],
      ["san_martin_piso", 0.00708],
      ["san_martin_tope", 0.02034],
      ["urquiza_piso", 0.00821],
      ["urquiza_tope", 0.02477],
    ]);
    for (const e of ESCENARIOS_DE_PEAJE) expect(e.norma).toMatch(/PBCP/);
    expect(MULTAS_DE_REFERENCIA.planDeRespuesta).toMatchObject({ up: 10_000, porDia: false, norma: "Anexo IV 5.2" });
    expect(MULTAS_DE_REFERENCIA.demoraDeInforme).toMatchObject({ up: 100, porDia: true, norma: "Anexo IV 5.5" });
  });

  it("REQ-SUC-036: un escenario desconocido o un peaje no positivo se rechazan", () => {
    expect(() => escenarioDePeaje("mitre_tope")).toThrow(ErrorDeDominio);
    const r = reloj("restitucion");
    expect(() => exposicionDeReferencia(r, mas(conocido, 30), { ...topeBelgrano, peajeMaximo: 0 })).toThrow(
      ErrorDeDominio,
    );
    expect(() => exposicionDeReferencia(r, mas(conocido, 30), { ...topeBelgrano, peajeMaximo: Number.NaN })).toThrow(
      ErrorDeDominio,
    );
  });
});

describe("exposición de referencia", () => {
  it("REQ-SUC-036: un reloj vencido da su multa en UP y en US$ con el peaje del escenario", () => {
    const e = exposicionDeReferencia(reloj("restitucion"), mas(conocido, 30), topeBelgrano);
    expect(e).toMatchObject({
      rotulo: "Exposición de referencia",
      exigible: false,
      up: 10_000,
      dias: null,
      usd: 21_630,
      norma: "Anexo IV 5.2",
      escenario: { id: "belgrano_tope", peajeMaximo: 0.02163 },
    });
    expect(ROTULO_DE_EXPOSICION).toBe("Exposición de referencia");
  });

  it("REQ-SUC-036: cambiar el peaje recalcula los US$ y no las UP", () => {
    const r = reloj("restitucion");
    const conTope = exposicionDeReferencia(r, mas(conocido, 30), topeBelgrano);
    const conPiso = exposicionDeReferencia(r, mas(conocido, 30), pisoBelgrano);
    expect(conPiso?.up).toBe(conTope?.up);
    expect(conPiso?.usd).toBe(7_550);
    const propio = exposicionDeReferencia(r, mas(conocido, 30), { ...topeBelgrano, peajeMaximo: 0.0123 });
    expect(propio).toMatchObject({ up: 10_000, usd: 12_300 });
  });

  it("REQ-SUC-006: la demora del hecho relevante suma 100 UP por día empezado (anexo IV 5.5)", () => {
    const r = reloj("hecho_relevante");
    // Vence a las 24 h: a las 24 h y 1 minuto es un día de demora; a las 72 h y 1 minuto, tres.
    expect(exposicionDeReferencia(r, mas(conocido, 24 + 1 / 60), topeBelgrano)).toMatchObject({ dias: 1, up: 100 });
    expect(exposicionDeReferencia(r, mas(conocido, 72 + 1 / 60), topeBelgrano)).toMatchObject({
      dias: 3,
      up: 300,
      usd: 648.9,
    });
  });

  it("REQ-SUC-004: un cumplimiento tarde también queda expuesto; a tiempo o sin vencer, no", () => {
    const tarde = reloj("restitucion", { inicioTrabajos: mas(conocido, 25) });
    expect(exposicionDeReferencia(tarde, mas(conocido, 40), topeBelgrano)).toMatchObject({ up: 10_000 });
    const aTiempo = reloj("restitucion", { inicioTrabajos: mas(conocido, 2) });
    expect(exposicionDeReferencia(aTiempo, mas(conocido, 40), topeBelgrano)).toBeNull();
    expect(exposicionDeReferencia(reloj("restitucion"), mas(conocido, 20), topeBelgrano)).toBeNull();
  });

  it("REQ-SUC-005: un reloj sin multa propia (objetivo o procedimiento) no tiene exposición", () => {
    expect(exposicionDeReferencia(reloj("restablecimiento"), mas(conocido, 30), topeBelgrano)).toBeNull();
  });

  it("REQ-SUC-030: la denuncia a la aseguradora es procedimiento sin multa propia", () => {
    const r = reloj("aseguradora", { primerParteDiarioEn: conocido });
    expect(exposicionDeReferencia(r, mas(conocido, 30), topeBelgrano)).toBeNull();
  });

  it("REQ-SUC-007: un descargo vencido expone 10.000 UP por infracción al PRE", () => {
    const r = reloj("pedido_de_informe", {
      pedidosDeInforme: [{ id: "p1", notificadoEn: conocido, descargoEn: null }],
    });
    expect(exposicionDeReferencia(r, mas(conocido, 49), escenarioDePeaje("urquiza_tope"))).toMatchObject({
      up: 10_000,
      usd: 24_770,
    });
  });

  it("REQ-SUC-008: un expediente vencido expone 10.000 UP por infracción al PRE", () => {
    const r = reloj("expediente");
    expect(exposicionDeReferencia(r, mas(conocido, 24 * 15), escenarioDePeaje("san_martin_piso"))).toMatchObject({
      up: 10_000,
      usd: 7_080,
    });
  });

  it("REQ-SUC-029: el reloj de demandas no tiene multa del anexo IV", () => {
    const r = reloj("demanda", {
      demandas: [{ id: "d1", recibidaEn: conocido, plazo: "48_horas_corridas", avisoEn: null }],
    });
    expect(exposicionDeReferencia(r, mas(conocido, 60), topeBelgrano)).toBeNull();
  });

  it("REQ-SUC-031: los relojes de fuerza mayor no tienen multa: sin ellos se pierde la eximición", () => {
    const r = reloj("fuerza_mayor_notificacion", { fuerzaMayor: { notificacionEn: null, informeEn: null } });
    expect(r.multa).toBeNull();
    expect(r.descripcion).toMatch(/eximición/);
  });
});

describe("exposición de un reloj guardado (tablero)", () => {
  const guardado = (tipo: TipoDeReloj, horas: number, cumplidoEn: Date | null = null): RelojGuardado => ({
    clave: tipo,
    tipo,
    inicio: conocido,
    vence: mas(conocido, horas),
    cumplidoEn,
    descartadoEn: null,
  });

  it("REQ-SUC-036: cada tipo de reloj guardado lleva la misma multa que le pone `relojesDelSuceso`", () => {
    const entrada: Partial<EntradaDeRelojes> = {
      primerParteDiarioEn: conocido,
      pedidosDeInforme: [{ id: "p1", notificadoEn: conocido, descargoEn: null }],
      demandas: [{ id: "d1", recibidaEn: conocido, plazo: "48_horas_corridas", avisoEn: null }],
      fuerzaMayor: { notificacionEn: mas(conocido, 2), informeEn: null },
    };
    const abiertos = relojesDelSuceso({ ...base, ...entrada }, calendarioAdministrativo());
    const tipos = new Set(abiertos.map((r) => r.tipo));
    expect([...tipos].sort()).toEqual(Object.keys(MULTA_DEL_RELOJ).sort());
    for (const r of abiertos) expect(MULTA_DEL_RELOJ[r.tipo], r.tipo).toEqual(r.multa);
  });

  it("REQ-SUC-036: un reloj vencido del tablero muestra la multa en UP y US$; el escenario cambia los US$ y no las UP", () => {
    const r = guardado("restitucion", 24);
    const conTope = exposicionDelRelojGuardado(r, mas(conocido, 30), topeBelgrano);
    const conPiso = exposicionDelRelojGuardado(r, mas(conocido, 30), pisoBelgrano);
    expect(conTope).toMatchObject({ rotulo: ROTULO_DE_EXPOSICION, exigible: false, up: 10_000, usd: 21_630 });
    expect(conPiso).toMatchObject({ up: 10_000, usd: 7_550 });
    // Por día de demora: 3 días empezados del hecho relevante con el piso de San Martín.
    const informe = guardado("hecho_relevante", 24);
    expect(
      exposicionDelRelojGuardado(informe, mas(conocido, 72 + 1 / 60), escenarioDePeaje("san_martin_piso")),
    ).toMatchObject({ dias: 3, up: 300, usd: 212.4 });
  });

  it("REQ-SUC-036: cumplido tarde expone hasta el cumplimiento; en curso, a tiempo, descartado o sin multa, no", () => {
    const tarde = guardado("hecho_relevante", 24, mas(conocido, 50));
    expect(exposicionDelRelojGuardado(tarde, mas(conocido, 200), topeBelgrano)).toMatchObject({ dias: 2, up: 200 });
    expect(exposicionDelRelojGuardado(guardado("restitucion", 24), mas(conocido, 10), topeBelgrano)).toBeNull();
    const aTiempo = guardado("restitucion", 24, mas(conocido, 3));
    expect(exposicionDelRelojGuardado(aTiempo, mas(conocido, 30), topeBelgrano)).toBeNull();
    const descartado = { ...guardado("restitucion", 24), descartadoEn: mas(conocido, 2) };
    expect(exposicionDelRelojGuardado(descartado, mas(conocido, 30), topeBelgrano)).toBeNull();
    expect(exposicionDelRelojGuardado(guardado("restablecimiento", 24), mas(conocido, 30), topeBelgrano)).toBeNull();
  });

  it("REQ-SUC-036: sin escenario elegido, cada suceso usa el tope del peaje de su línea", () => {
    expect(escenarioPorOmision("urquiza").id).toBe("urquiza_tope");
    expect(escenarioPorOmision("san_martin").id).toBe("san_martin_tope");
    // Una línea que no es de la concesión toma el tope más alto: la exposición no se subestima.
    expect(escenarioPorOmision("mitre").id).toBe("urquiza_tope");
  });
});
