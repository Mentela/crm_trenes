import { describe, expect, it } from "vitest";
import type { DatosDePersona } from "./personas.ts";
import { nombraAUnaPersona } from "./personasEnTextos.ts";

const con = (dato: Partial<Record<"legajo" | "domicilio", string>>) =>
  [
    { nombre: null, documento: null, legajo: null, contacto: null, domicilio: null, ...dato },
  ] as unknown as DatosDePersona[];
const nombra = (texto: string, dato: Parameters<typeof con>[0]) => nombraAUnaPersona(texto, con(dato), []);

describe("legajos de pocos dígitos en un texto libre (Ley 25.326, art. 10)", () => {
  it.each([
    ["Recapacitar al legajo 45", "45"],
    ["Recapacitar al Legajo N.º 45.", "45"],
    ["Recapacitar al leg. nº 045", "45"],
    ["Citar a los legajos 12, 7 y 45", "45"],
    ["Recapacitar al legajo 7", "L-7"],
    ["Recapacitar al legajo L 7", "L-7"],
    ["Recapacitar a L-7", "L-7"],
    ["Recapacitar al legajo 123", "L-123"],
    ["Recapacitar al legajo L 123", "L-123"],
    ["Recapacitar a L 123", "L-123"],
    ["Recapacitar al legajo 45", "0045"],
  ])("REQ-SUC-014: «%s» nombra al legajo %s", (texto, legajo) => {
    expect(nombra(texto, { legajo })).toBe(true);
  });

  it.each([
    ["Reponer 45 durmientes", "45"],
    ["Recapacitar al legajo 450", "45"],
    ["Recapacitar al legajo 1.045", "45"],
    ["Recapacitar al legajo 88 en 45 días", "45"],
    ["Reponer 7 durmientes", "L-7"],
    ["Reponer 123 fijaciones", "L-123"],
  ])("REQ-SUC-014: «%s» no nombra al legajo %s", (texto, legajo) => {
    expect(nombra(texto, { legajo })).toBe(false);
  });
});

describe("domicilio en un texto libre (Ley 25.326, art. 10)", () => {
  it.each([
    ["Vive en Mitre 5", "Mitre 5, Quilmes", true],
    ["Vive en Mitre 742", "Mitre 742, Quilmes", true],
    ["Vive en 9 de Julio 742", "9 de Julio 742, Quilmes", true],
    ["Vive en Mitre 6", "Mitre 5, Quilmes", false],
    ["El 9 de julio se repuso la señal", "9 de Julio 742, Quilmes", false],
  ])("REQ-SUC-014: «%s» con el domicilio «%s»: %s", (texto, domicilio, esperado) => {
    expect(nombra(texto, { domicilio })).toBe(esperado);
  });
});
