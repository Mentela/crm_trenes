// Reglas puras de la corrección del km y los datos del anexo de un paso a nivel (T1-419).
import { ErrorDeDominio } from "@crm/nucleo";
import { describe, expect, it } from "vitest";
import {
  decidirCorreccion,
  iniciosQueReemplaza,
  seSuperponen,
  validarPedidoDeCorreccion,
  valoresEnElTiempo,
} from "./datosDePaso.ts";

const errorDe = (f: () => unknown) => {
  try {
    f();
  } catch (error) {
    if (error instanceof ErrorDeDominio) return error;
    throw error;
  }
  throw new Error("se esperaba un ErrorDeDominio");
};
const inicial = { valor: "a", vigenteDesde: "2026-01-01" };
const sinCambios = (valor: string | null) => [{ valor, vigenteDesde: "2026-01-01", vigenteHasta: null }];
const datos = {
  km: sinCambios("240.500"),
  denominacion: sinCambios(null),
  provincia: sinCambios("AR-E"),
  tipo: valoresEnElTiempo({ valor: "vehicular", vigenteDesde: "2026-01-01" }, [
    { valor: "peatonal", vigenteDesde: "2026-03-01" },
  ]),
  caracter: sinCambios("publico"),
};

describe("valoresEnElTiempo", () => {
  it("REQ-RED-033: sin correcciones vale lo cargado; con una, cada valor rige hasta el inicio del siguiente", () => {
    expect(valoresEnElTiempo(inicial, [])).toEqual([{ ...inicial, vigenteHasta: null }]);
    expect(
      valoresEnElTiempo(inicial, [
        { valor: "c", vigenteDesde: "2026-05-01" },
        { valor: "b", vigenteDesde: "2026-03-01" },
      ]),
    ).toEqual([
      { valor: "a", vigenteDesde: "2026-01-01", vigenteHasta: "2026-03-01" },
      { valor: "b", vigenteDesde: "2026-03-01", vigenteHasta: "2026-05-01" },
      { valor: "c", vigenteDesde: "2026-05-01", vigenteHasta: null },
    ]);
  });

  it("REQ-RED-033: con el mismo inicio vale la última registrada", () => {
    expect(
      valoresEnElTiempo(inicial, [
        { valor: "b", vigenteDesde: "2026-01-01" },
        { valor: "c", vigenteDesde: "2026-01-01" },
      ]),
    ).toEqual([{ valor: "c", vigenteDesde: "2026-01-01", vigenteHasta: null }]);
  });

  it("REQ-RED-033: dos tramos seguidos con el mismo valor son uno solo, que recuerda los inicios del medio", () => {
    expect(
      valoresEnElTiempo(inicial, [
        { valor: "b", vigenteDesde: "2026-03-01" },
        { valor: "a", vigenteDesde: "2026-03-01" },
        { valor: "a", vigenteDesde: "2026-04-01" },
        { valor: "b", vigenteDesde: "2026-05-01" },
      ]),
    ).toEqual([
      {
        valor: "a",
        vigenteDesde: "2026-01-01",
        vigenteHasta: "2026-05-01",
        iniciosDelMedio: ["2026-03-01", "2026-04-01"],
      },
      { valor: "b", vigenteDesde: "2026-05-01", vigenteHasta: null },
    ]);
  });
});

describe("validarPedidoDeCorreccion", () => {
  it("REQ-RED-033: «cambio» lleva su día y «mal-cargado» no", () => {
    for (const pedido of [
      { caso: "cambio" as const, km: 1 },
      { caso: "cambio" as const, km: 1, vigenteDesde: "2026-02-01", enFecha: "2026-02-01" },
      { caso: "mal-cargado" as const, km: 1, vigenteDesde: "2026-02-01" },
      { caso: "mal-cargado" as const, km: 1, enFecha: "2026-02-31" },
      { caso: "otro" as never, km: 1 },
    ]) {
      expect(errorDe(() => validarPedidoDeCorreccion(pedido)).codigo).toBe("cambio-invalido");
    }
  });

  it("REQ-RED-013: pide al menos un dato, con un valor del pliego", () => {
    expect(errorDe(() => validarPedidoDeCorreccion({ caso: "mal-cargado" })).codigo).toBe("paso-a-nivel-invalido");
    expect(
      errorDe(() => validarPedidoDeCorreccion({ caso: "mal-cargado", tipo: "aéreo", provincia: "Narnia" })).errores,
    ).toMatchObject([{ campo: "provincia" }, { campo: "tipo" }]);
    expect(validarPedidoDeCorreccion({ caso: "mal-cargado", km: 240.5, provincia: "Entre Ríos" })).toEqual({
      caso: "mal-cargado",
      fecha: null,
      valores: { km: "240.500", provincia: "AR-E" },
    });
  });
});

describe("decidirCorreccion", () => {
  const decidir = (pedido: Parameters<typeof validarPedidoDeCorreccion>[0]) =>
    decidirCorreccion(validarPedidoDeCorreccion(pedido), datos);

  it("REQ-RED-033: «mal cargado» toma el inicio del valor equivocado; sin fecha, el del último", () => {
    expect(decidir({ caso: "mal-cargado", tipo: "vehicular" })).toEqual([
      { campo: "tipo", anterior: "peatonal", valor: "vehicular", vigenteDesde: "2026-03-01", vigenteHasta: null },
    ]);
    expect(decidir({ caso: "mal-cargado", tipo: "peatonal", enFecha: "2026-02-10" })).toEqual([
      {
        campo: "tipo",
        anterior: "vehicular",
        valor: "peatonal",
        vigenteDesde: "2026-01-01",
        vigenteHasta: "2026-03-01",
      },
    ]);
  });

  it("REQ-RED-033: «cambio» rige desde su día y hasta el valor siguiente", () => {
    expect(decidir({ caso: "cambio", tipo: "peatonal", vigenteDesde: "2026-02-01" })).toEqual([
      {
        campo: "tipo",
        anterior: "vehicular",
        valor: "peatonal",
        vigenteDesde: "2026-02-01",
        vigenteHasta: "2026-03-01",
      },
    ]);
  });

  it("REQ-RED-033: rechaza lo anterior al paso, el mismo día de un valor, lo que está sin dato y lo que no cambia", () => {
    expect(errorDe(() => decidir({ caso: "cambio", km: 1, vigenteDesde: "2025-12-31" })).estado).toBe(422);
    expect(errorDe(() => decidir({ caso: "cambio", km: 1, vigenteDesde: "2026-01-01" })).message).toMatch(
      /«mal-cargado»/,
    );
    expect(errorDe(() => decidir({ caso: "mal-cargado", denominacion: "X" })).errores?.[0]?.campo).toBe("denominacion");
    expect(errorDe(() => decidir({ caso: "mal-cargado", km: "240,500" })).estado).toBe(409);
  });

  it("REQ-RED-013: un dato que ya tiene ese valor no se vuelve a registrar junto con otro que sí cambia", () => {
    expect(decidir({ caso: "mal-cargado", km: 240.5, caracter: "particular" }).map((c) => c.campo)).toEqual([
      "caracter",
    ]);
  });
});

describe("iniciosQueReemplaza", () => {
  const tramos = valoresEnElTiempo(inicial, [
    { valor: "a", vigenteDesde: "2026-03-01" },
    { valor: "a", vigenteDesde: "2026-04-01" },
  ]);

  it("REQ-RED-033: la corrección vale también en los inicios del medio que quedan después del suyo", () => {
    expect(iniciosQueReemplaza("2026-01-01", tramos)).toEqual(["2026-01-01", "2026-03-01", "2026-04-01"]);
    expect(iniciosQueReemplaza("2026-03-01", tramos)).toEqual(["2026-03-01", "2026-04-01"]);
    expect(iniciosQueReemplaza("2026-03-15", tramos)).toEqual(["2026-03-15", "2026-04-01"]);
    expect(iniciosQueReemplaza("2026-05-01", tramos)).toEqual(["2026-05-01"]);
  });
});

describe("seSuperponen", () => {
  it("REQ-RED-033: la baja es exclusive: dos vigencias pegadas no se tocan", () => {
    const a = { vigenteDesde: "2026-01-01", vigenteHasta: "2026-03-01" };
    const b = { vigenteDesde: "2026-03-01", vigenteHasta: null };
    expect([seSuperponen(a, b), seSuperponen(b, a)]).toEqual([false, false]);
    expect(seSuperponen(a, { ...b, vigenteDesde: "2026-02-28" })).toBe(true);
  });
});
