import { describe, expect, it } from "vitest";
import { documento, esCuilValido } from "./ficticios.ts";

describe("documento ficticio (Ley 25.326)", () => {
  it("reconoce un número que valida: el CUIT público de la agencia de recaudación", () => {
    expect(esCuilValido("33-69345023-9")).toBe(true);
    expect(esCuilValido("33-69345023-8")).toBe(false);
  });

  it("ningún CUIL ficticio valida, y todos se reconocen a simple vista", () => {
    const todos = Array.from({ length: 1000 }, (_, n) => documento(n));
    expect(todos.filter((d) => esCuilValido(d))).toEqual([]);
    expect(todos.filter((d) => !/^CUIL \d{2}-\d{8}-\d \(FICTICIO\)$/.test(d))).toEqual([]);
    expect(new Set(todos).size).toBe(1000);
  });
});
