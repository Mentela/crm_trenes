// El compromiso con sal que la auditoría lleva en vez del contenido de los criterios (T2-07; REQ-ACC-019; Ley 25.326,
// art. 4). El vector es fijo y es el mismo de `modulos/sucesos` (T1-501) y `modulos/ambiente` (T1-498): si cambia, lo ya
// auditado deja de comprobarse. Se calculó aparte, con `printf … | sha256sum`.
import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import { compromisoDeHuellas, type HuellasConSal } from "./compromisoDeHuellas.ts";

const VECTOR = {
  sal: "000102030405060708090a0b0c0d0e0f101112131415161718191a1b1c1d1e1f",
  huellas: {
    "sucesos.csv": "a".repeat(64),
    "contenidos_de_documentos.json": "b".repeat(64),
    "Evidencia-1.png": "0".repeat(64),
  },
};
const COMPROMISO = "06f11159df3606af022e91e8a9f0c249e3033d62bbbb99d159bb14441e4a41c0";

describe("compromiso de huellas con sal", () => {
  it("REQ-ACC-019: el vector fijo da siempre el mismo compromiso: el SHA-256 de la versión, la sal y cada `nombre=huella` en orden, un renglón cada uno", () => {
    expect(compromisoDeHuellas(VECTOR)).toBe(COMPROMISO);
    const texto = [
      "crm-compromiso-de-huellas-v1",
      VECTOR.sal,
      `Evidencia-1.png=${"0".repeat(64)}`,
      `contenidos_de_documentos.json=${"b".repeat(64)}`,
      `sucesos.csv=${"a".repeat(64)}`,
      "",
    ].join("\n");
    expect(createHash("sha256").update(texto, "utf8").digest("hex")).toBe(COMPROMISO);
  });

  it("REQ-ACC-019: no depende del orden en que vienen las huellas", () => {
    const alReves = Object.fromEntries(Object.entries(VECTOR.huellas).reverse());
    expect(compromisoDeHuellas({ sal: VECTOR.sal, huellas: alReves })).toBe(COMPROMISO);
  });

  it("REQ-ACC-019: cambia si cambia una huella, un nombre o la sal, o si falta o sobra una", () => {
    const { "sucesos.csv": huella, ...sinUna } = VECTOR.huellas;
    for (const huellas of [
      { ...VECTOR.huellas, "sucesos.csv": `${"a".repeat(63)}b` },
      { ...sinUna, "otro.csv": huella },
      sinUna,
      { ...VECTOR.huellas, "otro.csv": huella },
    ]) {
      expect(compromisoDeHuellas({ sal: VECTOR.sal, huellas })).not.toBe(COMPROMISO);
    }
    expect(compromisoDeHuellas({ ...VECTOR, sal: "f".repeat(64) })).not.toBe(COMPROMISO);
  });

  it("REQ-ACC-019: no se arma con una sal corta, sin huellas, con una que no es un SHA-256 o con un nombre que confunda el formato", () => {
    const malos: HuellasConSal[] = [
      { ...VECTOR, sal: "00" },
      { ...VECTOR, sal: "A".repeat(64) },
      { ...VECTOR, huellas: {} },
      { ...VECTOR, huellas: { "sucesos.csv": "abc" } },
      { ...VECTOR, huellas: { "a=b": "a".repeat(64) } },
      { ...VECTOR, huellas: { "a\nb": "a".repeat(64) } },
      { ...VECTOR, huellas: { "": "a".repeat(64) } },
    ];
    for (const malo of malos) expect(() => compromisoDeHuellas(malo)).toThrow();
  });
});
