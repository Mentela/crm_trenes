// Reglas puras de la condición legal de los cruces y las acciones legales (REQ-RED-014; anexo IV 5.3.3).
import { ErrorDeDominio } from "@crm/nucleo";
import { describe, expect, it } from "vitest";
import {
  expuestoSinAccionLegal,
  MULTA_PASO_NO_AUTORIZADO_UP,
  validarAccionLegal,
  validarCondicionLegal,
} from "./condicionLegal.ts";

function errorDe(fn: () => unknown) {
  try {
    fn();
  } catch (error) {
    if (error instanceof ErrorDeDominio) return error;
    throw error;
  }
  throw new Error("se esperaba un ErrorDeDominio");
}

describe("validarCondicionLegal", () => {
  it("REQ-RED-014: un cruce autorizado lleva su antecedente; uno no autorizado no lo necesita", () => {
    expect(validarCondicionLegal({ condicion: "autorizado", antecedente: " Res. SETOP 12/1985 " })).toEqual({
      condicion: "autorizado",
      antecedente: "Res. SETOP 12/1985",
    });
    expect(validarCondicionLegal({ condicion: "no-autorizado" })).toEqual({
      condicion: "no-autorizado",
      antecedente: null,
    });
    const error = errorDe(() => validarCondicionLegal({ condicion: "autorizado", antecedente: "  " }));
    expect(error.codigo).toBe("paso-a-nivel-invalido");
    expect(error.estado).toBe(422);
    expect(error.errores?.map((e) => e.campo)).toEqual(["antecedente"]);
  });

  it("REQ-RED-014: rechaza una condición que no es autorizado ni no autorizado", () => {
    const error = errorDe(() => validarCondicionLegal({ condicion: "irregular" }));
    expect(error.errores?.map((e) => e.campo)).toEqual(["condicion"]);
  });
});

describe("validarAccionLegal", () => {
  it("REQ-RED-014: la acción legal tiene fecha, tipo y constancia, y no puede ser futura", () => {
    expect(
      validarAccionLegal(
        { fecha: "2026-03-01", tipo: " Denuncia penal ", constancia: "Expte. 123/2026" },
        "2026-03-01",
      ),
    ).toEqual({ fecha: "2026-03-01", tipo: "Denuncia penal", constancia: "Expte. 123/2026" });
    const error = errorDe(() => validarAccionLegal({ fecha: "2026-03-02", tipo: "", constancia: " " }, "2026-03-01"));
    expect(error.codigo).toBe("paso-a-nivel-invalido");
    expect(error.errores?.map((e) => e.campo)).toEqual(["fecha", "tipo", "constancia"]);
    const fechaInexistente = errorDe(() =>
      validarAccionLegal({ fecha: "2026-02-30", tipo: "a", constancia: "b" }, "2026-03-01"),
    );
    expect(fechaInexistente.errores?.map((e) => e.campo)).toEqual(["fecha"]);
  });
});

describe("expuestoSinAccionLegal", () => {
  const fecha = "2026-03-01";

  it("REQ-RED-014: un paso vehicular no autorizado sin acción legal hasta la fecha está expuesto a 10.000 UP", () => {
    expect(MULTA_PASO_NO_AUTORIZADO_UP).toBe(10_000);
    expect(expuestoSinAccionLegal({ tipo: "vehicular", condicion: "no-autorizado", acciones: [] }, fecha)).toBe(true);
    // Una acción posterior a la fecha todavía no lo saca.
    expect(
      expuestoSinAccionLegal(
        { tipo: "vehicular", condicion: "no-autorizado", acciones: [{ fecha: "2026-03-02" }] },
        fecha,
      ),
    ).toBe(true);
    expect(
      expuestoSinAccionLegal({ tipo: "vehicular", condicion: "no-autorizado", acciones: [{ fecha }] }, fecha),
    ).toBe(false);
  });

  it("REQ-RED-014: un paso peatonal, de tipo sin dato, autorizado o de condición sin dato no se expone", () => {
    expect(expuestoSinAccionLegal({ tipo: "peatonal", condicion: "no-autorizado", acciones: [] }, fecha)).toBe(false);
    expect(
      expuestoSinAccionLegal({ tipo: { sinDato: true, texto: "" }, condicion: "no-autorizado", acciones: [] }, fecha),
    ).toBe(false);
    expect(expuestoSinAccionLegal({ tipo: "vehicular", condicion: "autorizado", acciones: [] }, fecha)).toBe(false);
    expect(expuestoSinAccionLegal({ tipo: "vehicular", condicion: null, acciones: [] }, fecha)).toBe(false);
  });
});
