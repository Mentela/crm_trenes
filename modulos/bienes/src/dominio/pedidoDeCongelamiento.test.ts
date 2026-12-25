import type { Usuario } from "@crm/identidad";
import { describe, expect, it } from "vitest";
import {
  ESTADOS_DE_PEDIDO_DE_CONGELAMIENTO,
  esLaMismaPersona,
  exigirConcesionarioDelPedido,
  exigirMismoContenido,
  exigirPedidoAbierto,
  exigirQueRespondaOtraPersona,
  exigirQueRetireQuienPidio,
  motivoDelPedido,
} from "./pedidoDeCongelamiento.ts";

describe("el pedido de congelar el inventario inicial", () => {
  it("REQ-BIE-006: otras mayúsculas u otros espacios no son otra persona; otro id, sí", () => {
    for (const a of ["usuario:Ana", " usuario:ana ", "usuario: ana", "usuario:\tana"]) {
      expect(esLaMismaPersona("usuario:ana", a), a).toBe(true);
      expect(() => exigirQueRespondaOtraPersona("usuario:ana", a)).toThrow(
        expect.objectContaining({ estado: 403, codigo: "separacion-de-funciones" }),
      );
      expect(() => exigirQueRetireQuienPidio("usuario:ana", a)).not.toThrow();
    }
    expect(() => exigirQueRespondaOtraPersona("usuario:ana", "usuario:anabel")).not.toThrow();
    expect(() => exigirQueRetireQuienPidio("usuario:ana", "usuario:anabel")).toThrow(
      expect.objectContaining({ estado: 403, codigo: "no-es-quien-pidio" }),
    );
  });

  it("REQ-BIE-006: solo un pedido abierto se responde, y solo con la misma huella", () => {
    for (const estado of ESTADOS_DE_PEDIDO_DE_CONGELAMIENTO) {
      if (estado === "abierto") expect(() => exigirPedidoAbierto(estado)).not.toThrow();
      else expect(() => exigirPedidoAbierto(estado)).toThrow(expect.objectContaining({ estado: 409 }));
    }
    expect(() => exigirMismoContenido("a", "a")).not.toThrow();
    expect(() => exigirMismoContenido("a", "b")).toThrow(expect.objectContaining({ codigo: "contenido-cambiado" }));
  });

  it("REQ-BIE-006: el motivo es obligatorio, sin los espacios de los bordes y con un largo máximo", () => {
    expect(motivoDelPedido("  Mal la fecha ")).toBe("Mal la fecha");
    expect(motivoDelPedido("x".repeat(1000))).toHaveLength(1000);
    for (const motivo of [undefined, null, "", " \n", "x".repeat(1001), "a\0"]) {
      expect(() => motivoDelPedido(motivo)).toThrow(expect.objectContaining({ estado: 422 }));
    }
  });

  it("REQ-BIE-006: es del concesionario: los demás roles que escriben en bienes no alcanzan", () => {
    const con = (...roles: Usuario["roles"]) => ({ roles }) as Usuario;
    expect(() => exigirConcesionarioDelPedido(con("concesionario"))).not.toThrow();
    for (const rol of ["subcontratista", "operador", "cnrt"] as const) {
      expect(() => exigirConcesionarioDelPedido(con(rol))).toThrow(expect.objectContaining({ estado: 403 }));
    }
  });
});
