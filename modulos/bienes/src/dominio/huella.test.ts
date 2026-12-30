// JSON canónico y huella del contenido congelado del inventario inicial (REQ-BIE-006).
import { describe, expect, it } from "vitest";
import { huellaDeContenido, jsonCanonico, nuevaSal } from "./huella.ts";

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

describe("valor al azar del contenido", () => {
  it("REQ-PLA-003: son 32 bytes siempre en hexadecimal en minúsculas, y no se repiten", () => {
    const valores = Array.from({ length: 200 }, nuevaSal);
    for (const valor of valores) expect(valor).toMatch(/^[0-9a-f]{64}$/);
    expect(new Set(valores).size).toBe(valores.length);
  });

  it("REQ-PLA-003: es un campo más del contenido: con otro, o sin él, la huella es otra", () => {
    const contenido = { linea: "belgrano", bienes: [{ responsable: "Ana Pérez" }] };
    const [sal, otra] = [nuevaSal(), nuevaSal()];
    const huellas = [contenido, { ...contenido, sal }, { ...contenido, sal: otra }].map(huellaDeContenido);
    expect(new Set(huellas).size).toBe(3);
    expect(huellaDeContenido({ sal, ...contenido })).toBe(huellas[1]);
  });
});
