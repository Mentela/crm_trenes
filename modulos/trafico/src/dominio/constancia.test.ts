// La constancia de la comunicación a la AC (REQ-TRA-002, con su huella según REQ-PLA-008): un PDF o una imagen que
// es lo que dice ser y no está vacía ni es enorme.
import { describe, expect, it } from "vitest";
import { MAXIMO_DE_BYTES, validarConstancia } from "./constancia.ts";

const pdf = new TextEncoder().encode("%PDF-1.7\n%…\n");
const jpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2]);
const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0]);

describe("constancia", () => {
  it("REQ-TRA-002: acepta un PDF, un JPEG o un PNG que empiezan como tales", () => {
    expect(() => validarConstancia({ tipo: "application/pdf", contenido: pdf })).not.toThrow();
    expect(() => validarConstancia({ tipo: "image/jpeg", contenido: jpeg })).not.toThrow();
    expect(() => validarConstancia({ tipo: "image/png", contenido: png })).not.toThrow();
  });

  it("REQ-TRA-002: otro tipo es un 415", () => {
    expect(() => validarConstancia({ tipo: "text/plain", contenido: pdf })).toThrow(
      expect.objectContaining({ estado: 415, codigo: "tipo-no-permitido" }),
    );
  });

  it("REQ-TRA-002: un contenido que no es del tipo declarado, o vacío, es un 422", () => {
    for (const [tipo, contenido] of [
      ["application/pdf", jpeg],
      ["image/jpeg", png],
      ["image/png", pdf],
      ["application/pdf", new Uint8Array()],
    ] as const) {
      expect(() => validarConstancia({ tipo, contenido })).toThrow(
        expect.objectContaining({ estado: 422, codigo: "constancia-invalida" }),
      );
    }
  });

  it("REQ-TRA-002: una constancia de más de 20 MB es un 413", () => {
    const grande = new Uint8Array(MAXIMO_DE_BYTES + 1);
    grande.set(pdf);
    expect(() => validarConstancia({ tipo: "application/pdf", contenido: grande })).toThrow(
      expect.objectContaining({ estado: 413, codigo: "constancia-demasiado-grande" }),
    );
  });
});
