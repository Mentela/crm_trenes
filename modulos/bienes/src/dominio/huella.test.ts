// JSON canónico y huella del contenido congelado del inventario inicial (REQ-BIE-006).
import { describe, expect, it } from "vitest";
import { huellaDeContenido, jsonCanonico } from "./huella.ts";

describe("JSON canónico del inventario inicial", () => {
  it("REQ-BIE-006: ordena las claves, omite las indefinidas y conserva números, textos, nulos y listas", () => {
    expect(jsonCanonico({ z: [1.5, "a", null, { y: false, x: true }], a: undefined, m: { b: 2, a: 1 } })).toBe(
      '{"m":{"a":1,"b":2},"z":[1.5,"a",null,{"x":true,"y":false}]}',
    );
    expect(jsonCanonico(Object.assign(Object.create(null), { b: 1, a: 2 }))).toBe('{"a":2,"b":1}');
  });

  it("REQ-BIE-006: lo que no se puede congelar como JSON no tiene huella: números no finitos, fechas y otros objetos", () => {
    expect(() => huellaDeContenido({ km: Number.NaN })).toThrow("contenido.km: tiene que ser un número finito");
    expect(() => huellaDeContenido({ bienes: [new Date(0)] })).toThrow("contenido.bienes[0]: no se puede congelar");
    expect(() => huellaDeContenido({ f: () => 1 })).toThrow("es function");
    expect(() => huellaDeContenido({ m: new Map() })).toThrow("es object");
  });
});
