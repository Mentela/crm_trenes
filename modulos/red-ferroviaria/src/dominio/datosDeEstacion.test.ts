// Reglas puras de la corrección de una estación (T1-420; REQ-RED-012 y REQ-RED-033; reglamento operativo art. 14).
import { ErrorDeDominio } from "@crm/nucleo";
import { describe, expect, it } from "vitest";
import {
  atributosDelTexto,
  atributosEnTexto,
  decidirAtributos,
  decidirPosicion,
  exigirKmEntreLosLimites,
  exigirPatioDelMismoLado,
  posicionDelTexto,
  posicionEnTexto,
  validarPedidoDeEstacion,
} from "./datosDeEstacion.ts";

const errorDe = (f: () => unknown) => {
  try {
    f();
  } catch (error) {
    if (error instanceof ErrorDeDominio) return error;
    throw error;
  }
  throw new Error("se esperaba un ErrorDeDominio");
};
const campos = (f: () => unknown) => errorDe(f).errores?.map((x) => x.campo);
const mal = { caso: "mal-cargado" } as const;
const desde = (vigenteDesde: string) => ({ caso: "cambio", vigenteDesde }) as const;
const siempre = (valor: string | null) => [{ valor, vigenteDesde: "2026-01-01", vigenteHasta: null }];
const pedida = (...p: Parameters<typeof validarPedidoDeEstacion>) => validarPedidoDeEstacion(...p);
const limites = (kmInicio: number, kmFin: number) => ({ kmInicio, kmFin });

describe("los valores como texto", () => {
  it("REQ-RED-033: van y vuelven a la milésima y a la sexta cifra", () => {
    const patio = { tipo: "patio", limitesDePatio: limites(4, 2.5) } as const;
    expect(atributosEnTexto(patio)).toBe("patio 4.000 2.500");
    expect(atributosDelTexto("patio 4.000 2.500")).toEqual(patio);
    expect(atributosDelTexto("puerto")).toEqual({ tipo: "puerto", limitesDePatio: null });
    expect(posicionDelTexto(posicionEnTexto({ latitud: -31.391667, longitud: -58.02 }))).toEqual({
      ...{ latitud: -31.391667, longitud: -58.02 },
    });
    expect(posicionDelTexto(null)).toBeNull();
  });
});

describe("validarPedidoDeEstacion", () => {
  it("REQ-RED-012: junta todos los problemas del pedido", () => {
    expect(
      campos(() =>
        pedida({
          ...{ ...mal, tipo: "playa", limitesDePatio: limites(2, 2), km: 3 },
          posicion: { latitud: "a", longitud: "b" },
        }),
      ),
    ).toEqual(["tipo", "limitesDePatio.kmFin", "km", "posicion.latitud", "posicion.longitud"]);
    expect(campos(() => pedida({ ...desde("2026-05-01"), posicion: null }))).toEqual(["posicion"]);
    expect(campos(() => pedida(mal))).toEqual(["tipo"]);
  });
});

describe("decidirAtributos", () => {
  it("REQ-RED-012: un patio conserva sus límites si solo se corrige el tipo por el mismo, y los pierde al dejar de serlo", () => {
    expect(decidirAtributos(pedida({ ...mal, tipo: "patio" }), siempre("patio 2.000 4.000"))).toBeNull();
    expect(decidirAtributos(pedida({ ...mal, tipo: "puerto" }), siempre("patio 2.000 4.000"))).toMatchObject({
      ...{ anterior: { limitesDePatio: limites(2, 4) }, valor: { tipo: "puerto", limitesDePatio: null } },
      vigenteDesde: "2026-01-01",
    });
    expect(campos(() => decidirAtributos(pedida({ ...mal, tipo: "patio" }), siempre("puerto")))).toEqual([
      "limitesDePatio",
    ]);
  });
});

describe("decidirPosicion", () => {
  const posicion = { latitud: `31°23'30"S`, longitud: `58°01'12"O` };
  it("REQ-RED-012: sin una anterior, un «cambio» vale desde su día, también el primero", () => {
    for (const dia of ["2026-01-01", "2026-05-01"]) {
      const p = pedida({ ...desde(dia), posicion });
      expect(decidirPosicion({ ...p, posicion: p.posicion ?? null }, siempre(null))).toMatchObject({
        ...{ anterior: null, vigenteDesde: dia },
      });
    }
    expect(decidirPosicion({ ...pedida({ ...mal, posicion: null }), posicion: null }, siempre(null))).toBeNull();
  });
});

describe("exigirKmEntreLosLimites", () => {
  const km = (valor: number) => [{ km: valor, vigenteDesde: "2026-01-01", vigenteHasta: null }];
  it("REQ-RED-012: los extremos cuentan y los límites van en cualquier orden", () => {
    for (const valor of [2, 3, 4]) exigirKmEntreLosLimites(siempre("patio 4.000 2.000"), km(valor), "2026-01-01");
    expect(campos(() => exigirKmEntreLosLimites(siempre("patio 4.000 2.000"), km(4.001), "2026-01-01"))).toEqual([
      "km",
    ]);
    exigirKmEntreLosLimites(siempre("estacion"), km(9), "2026-01-01");
  });

  it("REQ-RED-012: mira cada día en que cambia el km o el patio, y dice el primero en que queda afuera", () => {
    const atributos = [
      { valor: "patio 2.000 4.000", vigenteDesde: "2026-01-01", vigenteHasta: "2026-05-01" },
      { valor: "patio 6.000 8.000", vigenteDesde: "2026-05-01", vigenteHasta: null },
    ];
    const kms = [
      { km: 3, vigenteDesde: "2026-01-01", vigenteHasta: "2026-04-01" },
      { km: 7, vigenteDesde: "2026-04-01", vigenteHasta: null },
    ];
    expect(errorDe(() => exigirKmEntreLosLimites(atributos, kms, "2026-01-01")).errores?.[0]?.mensaje).toContain(
      "2026-04-01",
    );
    exigirKmEntreLosLimites(atributos, kms, "2026-05-01");
  });
});

describe("exigirPatioDelMismoLado", () => {
  const limite = (vigenteHasta: string | null) => [{ ramal: "uc", km: 10, vigenteDesde: "2020-01-01", vigenteHasta }];
  const corregido = (valor: ReturnType<typeof limites> | null) => ({
    anterior: { tipo: "patio", limitesDePatio: limites(8, 9) } as const,
    valor: { tipo: valor ? "patio" : "puerto", limitesDePatio: valor } as const,
    ...{ vigenteDesde: "2026-01-01", vigenteHasta: null },
  });
  it("REQ-RED-007: no pasa un límite que rige, y sí uno que ya terminó o que ya pasaba", () => {
    const f = (antes: ReturnType<typeof limites>, fin: string | null, valor: ReturnType<typeof limites> | null) => () =>
      exigirPatioDelMismoLado(limite(fin), "uc", antes, corregido(valor));
    expect(errorDe(f(limites(8, 9), null, limites(8, 11))).codigo).toBe("cambio-de-extension");
    f(limites(8, 9), "2025-01-01", limites(8, 11))();
    f(limites(8, 12), null, limites(8, 11))();
    f(limites(8, 9), null, limites(8, 10))();
    f(limites(8, 9), null, null)();
  });
});
