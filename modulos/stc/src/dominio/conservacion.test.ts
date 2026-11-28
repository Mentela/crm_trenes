import { describe, expect, it } from "vitest";
import { conservarHasta } from "./conservacion.ts";

describe("conservación de los registros del STC (contrato 24.3.3)", () => {
  it("se conservan hasta el fin de la concesión más 10 años", () => {
    expect(conservarHasta("2077-02-28")).toBe("2087-02-28");
  });

  it("un 29 de febrero que no existe diez años después pasa al 1 de marzo, nunca un día antes", () => {
    expect(conservarHasta("2076-02-29")).toBe("2086-03-01");
  });

  it("un fin de concesión inválido es un error de configuración", () => {
    expect(() => conservarHasta("2077-02-30")).toThrow(/Fin de la concesión inválido/);
    expect(() => conservarHasta("28/02/2077")).toThrow(/Fin de la concesión inválido/);
  });
});
