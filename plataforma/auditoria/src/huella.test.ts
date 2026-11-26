import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import { canonico, GENESIS, huellaDeRegistro, normalizar } from "./huella.ts";

const base = {
  secuencia: 1,
  registradoEn: new Date("2026-11-26T12:00:00.123Z"),
  actor: "usuario:ana",
  accion: "crear",
  recurso: "sucesos.suceso/S-1",
  antes: null,
  despues: { estado: "abierto", km: 12.5 },
  huellaAnterior: GENESIS,
};

describe("huella de un registro de auditoría", () => {
  it("REQ-PLA-003: es el SHA-256 de la huella anterior seguida del contenido canónico", () => {
    const esperada = createHash("sha256")
      .update(
        `${GENESIS}[1,"2026-11-26T12:00:00.123Z","usuario:ana","crear","sucesos.suceso/S-1",null,{"estado":"abierto","km":12.5}]`,
      )
      .digest("hex");

    expect(huellaDeRegistro(base)).toBe(esperada);
    expect(GENESIS).toBe("0".repeat(64));
  });

  it("no depende del orden de las claves, así la relectura desde jsonb da la misma huella", () => {
    const reordenado = { ...base, despues: { km: 12.5, estado: "abierto" } };
    expect(huellaDeRegistro(reordenado)).toBe(huellaDeRegistro(base));
  });

  it("cambia si cambia cualquier campo o la huella anterior", () => {
    const original = huellaDeRegistro(base);
    const variantes = [
      { ...base, secuencia: 2 },
      { ...base, registradoEn: new Date("2026-11-26T12:00:00.124Z") },
      { ...base, actor: "usuario:beto" },
      { ...base, accion: "modificar" },
      { ...base, recurso: "sucesos.suceso/S-2" },
      { ...base, antes: {} },
      { ...base, despues: { estado: "cerrado", km: 12.5 } },
      { ...base, huellaAnterior: "f".repeat(64) },
    ];
    for (const variante of variantes) expect(huellaDeRegistro(variante)).not.toBe(original);
  });

  it("normaliza a JSON puro: fechas a ISO, undefined a null, sin claves undefined", () => {
    expect(normalizar(undefined)).toBeNull();
    expect(normalizar(null)).toBeNull();
    expect(normalizar({ a: undefined, b: new Date("2026-01-02T03:04:05.000Z"), c: [1, undefined] })).toEqual({
      b: "2026-01-02T03:04:05.000Z",
      c: [1, null],
    });
  });

  it("serializa en forma canónica objetos anidados y arreglos", () => {
    expect(canonico({ z: [{ b: 1, a: 2 }, "x"], a: { d: null, c: true } })).toBe(
      '{"a":{"c":true,"d":null},"z":[{"a":2,"b":1},"x"]}',
    );
  });
});
