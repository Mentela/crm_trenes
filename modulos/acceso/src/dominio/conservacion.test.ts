import { describe, expect, it } from "vitest";
import { conservarHasta } from "./conservacion.ts";

describe("conservación de los registros del acceso abierto (contrato 24.3.3)", () => {
  it("cada registro se conserva hasta el fin de la concesión más 10 años", () => {
    expect(conservarHasta("2077-02-28")).toBe("2087-02-28");
  });

  it("un 29 de febrero sin par diez años después pasa al 1 de marzo, nunca antes", () => {
    expect(conservarHasta("2076-02-29")).toBe("2086-03-01");
  });

  it("un fin de la concesión inválido no se acepta", () => {
    expect(() => conservarHasta("2077-02-30")).toThrow(/inválido/);
    expect(() => conservarHasta("28/02/2077")).toThrow(/inválido/);
  });
});
