// Reglas puras de la condición legal de los cruces y las acciones legales (REQ-RED-014; anexo IV 5.3.3).
import { ErrorDeDominio } from "@crm/nucleo";
import { describe, expect, it } from "vitest";
import {
  decidirCondicionLegal,
  expuestoSinAccionLegal,
  MULTA_PASO_NO_AUTORIZADO_UP,
  validarAccionLegal,
  validarCondicionLegal,
  validarPedidoDeCondicion,
  valorDeCondicion,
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

describe("corregir la condición legal", () => {
  it("REQ-RED-014: «sin dato» va solo con «mal-cargado» y sin antecedente; sin caso es «cambio», con su día", () => {
    expect(validarPedidoDeCondicion({ caso: "mal-cargado", condicion: "sin-dato" })).toEqual({
      caso: "mal-cargado",
      fecha: null,
      condicion: null,
    });
    expect(validarPedidoDeCondicion({ condicion: "no-autorizado", vigenteDesde: "2026-02-01" })).toEqual({
      caso: "cambio",
      fecha: "2026-02-01",
      condicion: { condicion: "no-autorizado", antecedente: null },
    });
    const campos = (pedido: Parameters<typeof validarPedidoDeCondicion>[0]) =>
      errorDe(() => validarPedidoDeCondicion(pedido)).errores?.map((e) => e.campo);
    expect(campos({ condicion: "sin-dato", vigenteDesde: "2026-02-01", antecedente: "Res. 1" })).toEqual([
      "condicion",
      "antecedente",
    ]);
    expect(campos({ condicion: "no-autorizado" })).toEqual(["vigenteDesde"]);
    expect(campos({ caso: "mal-cargado", condicion: "no-autorizado", vigenteDesde: "2026-02-01" })).toEqual([
      "vigenteDesde",
    ]);
  });

  it("REQ-RED-033: lo mal cargado vale desde el inicio de su tramo; un cambio, desde su día, que no es el de otro inicio", () => {
    const no = { condicion: "no-autorizado", antecedente: null } as const;
    const si = { condicion: "autorizado", antecedente: "Res. 1" } as const;
    const tramos = [
      { valor: null, vigenteDesde: "2026-01-01", vigenteHasta: "2026-02-01" },
      { valor: valorDeCondicion(no), vigenteDesde: "2026-02-01", vigenteHasta: null },
    ];
    const desde = (caso: "mal-cargado" | "cambio", fecha: string | null, condicion: typeof no | typeof si | null) =>
      decidirCondicionLegal({ caso, fecha, condicion }, tramos)?.vigenteDesde ?? null;
    expect(desde("mal-cargado", null, si)).toBe("2026-02-01");
    expect(desde("mal-cargado", null, null)).toBe("2026-02-01");
    expect(desde("mal-cargado", "2026-01-15", no)).toBe("2026-01-01");
    expect(desde("cambio", "2026-03-01", si)).toBe("2026-03-01");
    expect(desde("cambio", "2026-01-01", no)).toBe("2026-01-01");
    expect(desde("cambio", "2026-03-01", no)).toBeNull();
    expect(errorDe(() => desde("cambio", "2026-02-01", si)).codigo).toBe("cambio-invalido");
    expect(errorDe(() => desde("cambio", "2025-12-31", si)).codigo).toBe("cambio-invalido");
  });
});
