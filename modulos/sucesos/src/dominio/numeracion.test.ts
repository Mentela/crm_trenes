import { describe, expect, it } from "vitest";
import { numeroDeSuceso, prefijoDeNumero } from "./numeracion.ts";

describe("número visible del suceso", () => {
  it("lleva el prefijo de la línea, el año del suceso y un correlativo de cuatro cifras", () => {
    expect(numeroDeSuceso({ linea: "belgrano", anio: 2027, correlativo: 1 })).toBe("BEL-2027-0001");
    expect(numeroDeSuceso({ linea: "san-martin", anio: 2028, correlativo: 123 })).toBe("SAN-2028-0123");
    expect(numeroDeSuceso({ linea: "urquiza", anio: 2030, correlativo: 12345 })).toBe("URQ-2030-12345");
  });

  it("el prefijo con el que se busca el último número del año", () => {
    expect(prefijoDeNumero("belgrano", 2027)).toBe("BEL-2027-");
  });

  it("rechaza un correlativo o un año que no son enteros positivos", () => {
    expect(() => numeroDeSuceso({ linea: "belgrano", anio: 2027, correlativo: 0 })).toThrow(RangeError);
    expect(() => numeroDeSuceso({ linea: "belgrano", anio: 20.5, correlativo: 1 })).toThrow(RangeError);
  });
});
