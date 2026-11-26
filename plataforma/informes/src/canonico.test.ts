import { ErrorDeDominio } from "@crm/nucleo";
import { describe, expect, it } from "vitest";
import { jsonCanonico } from "./canonico.ts";

describe("jsonCanonico", () => {
  it("REQ-PLA-009: los mismos datos dan el mismo texto aunque las claves vengan en otro orden", () => {
    const a = jsonCanonico({ b: 1, a: { d: [3, { z: true, y: null }], c: "ñandú" } });
    const b = jsonCanonico({ a: { c: "ñandú", d: [3, { y: null, z: true }] }, b: 1 });

    expect(a).toBe(b);
    expect(a).toBe('{"a":{"c":"ñandú","d":[3,{"y":null,"z":true}]},"b":1}');
  });

  it("rechaza lo que no sobrevive a guardarse como JSON, con la ruta del valor", () => {
    const casos: [unknown, string][] = [
      [{ cuando: new Date("2027-03-01T00:00:00Z") }, "datos.cuando"],
      [{ lista: [1, undefined] }, "datos.lista[1]"],
      [{ falta: undefined }, "datos.falta"],
      [{ n: Number.NaN }, "datos.n"],
      [{ n: Number.POSITIVE_INFINITY }, "datos.n"],
      [{ f: () => 1 }, "datos.f"],
      [{ grande: 10n }, "datos.grande"],
      [{ mapa: new Map() }, "datos.mapa"],
    ];
    for (const [valor, campo] of casos) {
      let error: unknown;
      try {
        jsonCanonico(valor);
      } catch (e) {
        error = e;
      }
      expect(error).toBeInstanceOf(ErrorDeDominio);
      expect(error).toMatchObject({ codigo: "datos-invalidos", estado: 400, errores: [{ campo }] });
    }
  });

  it("acepta objetos sin prototipo y valores sueltos", () => {
    const sinPrototipo = Object.assign(Object.create(null) as Record<string, unknown>, { a: 1 });
    expect(jsonCanonico(sinPrototipo)).toBe('{"a":1}');
    expect(jsonCanonico("texto")).toBe('"texto"');
    expect(jsonCanonico(null)).toBe("null");
  });
});
