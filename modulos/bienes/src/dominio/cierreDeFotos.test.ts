import { SIN_RESTRICCION, type Usuario } from "@crm/identidad";
import { describe, expect, it } from "vitest";
import {
  exigirConcesionario,
  exigirOtraPersona,
  MAXIMO_DE_FOTOS_POR_CIERRE,
  MOTIVO_DEL_CIERRE_MAXIMO,
  validarMotivoDelRechazo,
  validarPedidoDeCierre,
} from "./cierreDeFotos.ts";

const usuario = (roles: Usuario["roles"]): Usuario => ({
  id: "u",
  nombre: "u",
  empresa: "concesionaria",
  roles,
  alcance: { empresas: SIN_RESTRICCION, lineas: SIN_RESTRICCION, ramales: SIN_RESTRICCION },
});
const fotos = (n: number) => Array.from({ length: n }, (_, i) => `fob_${i}`);
const campos = (accion: () => unknown) => {
  try {
    accion();
  } catch (error) {
    return (error as { errores: { campo: string }[] }).errores.map((e) => e.campo);
  }
  return [];
};

describe("el pedido de cierre de fotos perdidas (T1-398)", () => {
  it("REQ-BIE-005: lleva motivo escrito y al menos una foto, y dice todas las faltas juntas", () => {
    expect(validarPedidoDeCierre({ motivo: "  Se perdieron  ", fotos: ["fob_1"] })).toEqual({
      motivo: "Se perdieron",
      fotos: ["fob_1"],
    });
    expect(campos(() => validarPedidoDeCierre({ motivo: "   ", fotos: [] }))).toEqual(["motivo", "fotos"]);
    expect(campos(() => validarPedidoDeCierre({}))).toEqual(["motivo", "fotos"]);
    expect(
      campos(() => validarPedidoDeCierre({ motivo: "x".repeat(MOTIVO_DEL_CIERRE_MAXIMO + 1), fotos: ["a"] })),
    ).toEqual(["motivo"]);
  });

  it("REQ-BIE-005: admite hasta el tope de fotos por pedido, sin repetir ninguna", () => {
    const motivo = "Se perdieron";
    expect(validarPedidoDeCierre({ motivo, fotos: fotos(MAXIMO_DE_FOTOS_POR_CIERRE) }).fotos).toHaveLength(20);
    expect(campos(() => validarPedidoDeCierre({ motivo, fotos: fotos(MAXIMO_DE_FOTOS_POR_CIERRE + 1) }))).toEqual([
      "fotos",
    ]);
    expect(campos(() => validarPedidoDeCierre({ motivo, fotos: ["a", "a"] }))).toEqual(["fotos"]);
  });

  it("REQ-BIE-005: el rechazo lleva su motivo", () => {
    expect(validarMotivoDelRechazo(" Falta buscarlas en el teléfono ")).toBe("Falta buscarlas en el teléfono");
    expect(campos(() => validarMotivoDelRechazo(" "))).toEqual(["motivo"]);
    expect(campos(() => validarMotivoDelRechazo(null))).toEqual(["motivo"]);
  });

  it("REQ-BIE-005: solo el rol concesionario, y responde otra persona que la que pidió, sin contar mayúsculas", () => {
    expect(() => exigirConcesionario(usuario(["concesionario", "datos_reservados"]))).not.toThrow();
    for (const rol of ["subcontratista", "operador", "cnrt", "datos_reservados"] as const) {
      expect(() => exigirConcesionario(usuario([rol]))).toThrow(expect.objectContaining({ estado: 403 }));
    }
    expect(() => exigirOtraPersona("usuario:ana", "usuario:beto")).not.toThrow();
    for (const actor of ["usuario:ana", "usuario:Ana", " usuario:ana "]) {
      expect(() => exigirOtraPersona("usuario:ana", actor)).toThrow(
        expect.objectContaining({ codigo: "separacion-de-funciones", estado: 403 }),
      );
    }
  });
});
