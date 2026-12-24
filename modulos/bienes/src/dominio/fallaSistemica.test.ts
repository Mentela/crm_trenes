import { describe, expect, it } from "vitest";
import {
  esFallaSistemica,
  MINIMO_DE_SOSPECHOSAS_PARA_LA_FALLA_SISTEMICA as MINIMO,
  superaElMaximoPorLinea,
} from "./fallaSistemica.ts";
import { MAXIMO_DE_FOTOS_POR_PEDIDO } from "./observacion.ts";

describe("la falla sistémica de una corrida de la conciliación de fotos (T1-393)", () => {
  it("REQ-BIE-005: el mínimo deja cerrar una foto perdida y también un pedido entero que no llegó al almacén", () => {
    expect(MINIMO).toBe(MAXIMO_DE_FOTOS_POR_PEDIDO + 1);
    expect(esFallaSistemica({ sospechosas: 1, respondidas: 1 })).toBe(false);
    expect(esFallaSistemica({ sospechosas: MAXIMO_DE_FOTOS_POR_PEDIDO, respondidas: MAXIMO_DE_FOTOS_POR_PEDIDO })).toBe(
      false,
    );
  });

  it("REQ-BIE-005: desde el mínimo, es sistémica si las sospechosas son más de la mitad de las respondidas", () => {
    expect(esFallaSistemica({ sospechosas: MINIMO, respondidas: MINIMO })).toBe(true);
    expect(esFallaSistemica({ sospechosas: MINIMO, respondidas: 2 * MINIMO - 1 })).toBe(true);
    // Justo la mitad no es la mayoría.
    expect(esFallaSistemica({ sospechosas: MINIMO, respondidas: 2 * MINIMO })).toBe(false);
  });

  it("REQ-BIE-005: de una línea se cierran a lo sumo las de un pedido por corrida, aunque no sean la mayoría", () => {
    expect(superaElMaximoPorLinea(MAXIMO_DE_FOTOS_POR_PEDIDO)).toBe(false);
    expect(superaElMaximoPorLinea(MAXIMO_DE_FOTOS_POR_PEDIDO + 1)).toBe(true);
  });
});
