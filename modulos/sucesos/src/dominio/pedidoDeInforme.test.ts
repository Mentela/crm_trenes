import { ErrorDeDominio } from "@crm/nucleo";
import { describe, expect, it } from "vitest";
import { huellaDelDescargo, huellaDelPedido, validarDescargo, validarPedidoDeInforme } from "./pedidoDeInforme.ts";

const SUCESO = new Date("2027-07-06T10:00:00-03:00");
const AHORA = new Date("2027-07-08T12:00:00-03:00");
const NOTIFICADO = new Date("2027-07-07T09:00:00-03:00");

function errorDe(fn: () => unknown): ErrorDeDominio {
  try {
    fn();
  } catch (error) {
    if (error instanceof ErrorDeDominio) return error;
    throw error;
  }
  throw new Error("No lanzó");
}

const campos = (fn: () => unknown) => errorDe(fn).errores?.map((e) => e.campo);

describe("pedido de informe al agente", () => {
  const valido = {
    agente: { nombre: "Juan Pérez", legajo: "4521" },
    notificadoEn: NOTIFICADO,
  };
  const contexto = { horaSuceso: SUCESO, ahora: AHORA };

  it("REQ-SUC-007: un pedido identifica al agente y se notifica después del suceso y no en el futuro", () => {
    expect(() => validarPedidoDeInforme(valido, contexto)).not.toThrow();
    expect(
      campos(() =>
        validarPedidoDeInforme(
          { agente: { nombre: " ", legajo: null }, notificadoEn: new Date("2027-07-06T09:00:00-03:00") },
          contexto,
        ),
      ),
    ).toEqual(["agente", "notificadoEn"]);
    expect(
      campos(() =>
        validarPedidoDeInforme({ ...valido, notificadoEn: new Date("2027-07-09T09:00:00-03:00") }, contexto),
      ),
    ).toEqual(["notificadoEn"]);
    expect(campos(() => validarPedidoDeInforme({ ...valido, notificadoEn: new Date("x") }, contexto))).toEqual([
      "notificadoEn",
    ]);
  });

  it("REQ-SUC-007: la huella del pedido cubre al agente y al contenido, sin depender del orden de las claves", () => {
    const h = huellaDelPedido(valido.agente, { a: "1", b: "2" });
    expect(h).toMatch(/^[0-9a-f]{64}$/);
    expect(huellaDelPedido({ legajo: "4521", nombre: "Juan Pérez" }, { b: "2", a: "1" })).toBe(h);
    expect(huellaDelPedido({ ...valido.agente, legajo: "4522" }, { a: "1", b: "2" })).not.toBe(h);
    expect(huellaDelPedido({ nombre: "Juan Pérez", legajo: "4521" }, { a: "1", b: "3" })).not.toBe(h);
    expect(huellaDelDescargo({ respuesta: "x" })).toMatch(/^[0-9a-f]{64}$/);
    expect(huellaDelDescargo({ respuesta: "x" })).not.toBe(huellaDelDescargo({ respuesta: "y" }));
  });
});

describe("descargo del agente", () => {
  const contexto = { notificadoEn: NOTIFICADO, ahora: AHORA };

  it("REQ-SUC-007: el descargo se firma después de la notificación, se recibe firmado y nunca en el futuro", () => {
    const firmadoEn = new Date("2027-07-07T15:00:00-03:00");
    const recibidoEn = new Date("2027-07-07T16:00:00-03:00");
    expect(() => validarDescargo({ firmadoEn, recibidoEn }, contexto)).not.toThrow();
    expect(
      campos(() =>
        validarDescargo(
          { firmadoEn: new Date("2027-07-07T08:00:00-03:00"), recibidoEn: new Date("2027-07-07T07:00:00-03:00") },
          contexto,
        ),
      ),
    ).toEqual(["firmadoEn", "recibidoEn"]);
    expect(
      campos(() => validarDescargo({ firmadoEn, recibidoEn: new Date("2027-07-09T16:00:00-03:00") }, contexto)),
    ).toEqual(["recibidoEn"]);
  });
});
