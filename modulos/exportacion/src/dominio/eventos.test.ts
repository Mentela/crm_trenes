// El payload del evento `exportacion.pedido-aprobado` y del trabajo `exportacion.completa`: `{ pedidoId }` y nada más
// (ADR 0016). Lo valida `apps/worker` antes de exportar: un payload mal formado no hace correr nada.
import { describe, expect, it } from "vitest";
import { validarDatosDePedidoAprobado } from "./eventos.ts";

const PEDIDO = "6f1c2a7e-3b4d-4e5f-8a9b-0c1d2e3f4a5b";

describe("payload del pedido aprobado", () => {
  it("REQ-PLA-011: acepta `{ pedidoId }` con un uuid y devuelve el mismo dato", () => {
    expect(validarDatosDePedidoAprobado({ pedidoId: PEDIDO })).toEqual({ pedidoId: PEDIDO });
  });

  it("REQ-PLA-011: rechaza un payload sin pedidoId", () => {
    expect(() => validarDatosDePedidoAprobado({})).toThrow(
      expect.objectContaining({
        codigo: "evento-invalido",
        errores: [{ campo: "pedidoId", mensaje: expect.stringContaining("uuid") }],
      }),
    );
  });

  it("REQ-PLA-011: rechaza un pedidoId que no es uuid", () => {
    for (const pedidoId of ["", "exp_1", 42, null, `${PEDIDO}x`, PEDIDO.replaceAll("-", "")]) {
      expect(() => validarDatosDePedidoAprobado({ pedidoId }), String(pedidoId)).toThrow(
        expect.objectContaining({ codigo: "evento-invalido" }),
      );
    }
  });

  it("REQ-PLA-011: rechaza campos que no se esperan", () => {
    expect(() => validarDatosDePedidoAprobado({ pedidoId: PEDIDO, incluyeReservados: true })).toThrow(
      expect.objectContaining({
        codigo: "evento-invalido",
        errores: [{ campo: "incluyeReservados", mensaje: "Campo no esperado" }],
      }),
    );
  });

  it("REQ-PLA-011: rechaza lo que no es un objeto", () => {
    for (const datos of [null, undefined, "x", [PEDIDO], 1]) {
      expect(() => validarDatosDePedidoAprobado(datos), String(datos)).toThrow(
        expect.objectContaining({ codigo: "evento-invalido" }),
      );
    }
  });
});
