import { describe, expect, it } from "vitest";
import { huboOperador } from "./operador.ts";

describe("si hubo un operador (técnico 8.3.6)", () => {
  it.each([
    [false, false, false],
    [true, false, true],
    [false, true, true],
    [true, true, true],
  ])(
    "REQ-SUC-012, REQ-SUC-028: expediente con operador %s y convenio de pasajeros %s dan %s",
    (conOperador, conConvenio, esperado) => {
      expect(huboOperador({ conOperador, conConvenio })).toBe(esperado);
    },
  );
});
