import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import { marcaDelEnvio } from "./envios.ts";
import { jsonCanonico } from "./versiones.ts";

const CLAVE = "0b9f6c1e-4c57-4d1a-9f6e-2b7a1c3d5e8f";
const contenido = {
  operacion: "punto-linea-base",
  datos: { km: 5.25, descripcion: "Residuos" },
  archivos: [
    { tipo: "image/jpeg", huella: "a".repeat(64) },
    { tipo: "image/png", huella: "b".repeat(64) },
  ],
};

describe("la marca de un envío", () => {
  it("REQ-PLA-003: es la misma para lo mismo, sin importar el orden de los campos ni las mayúsculas de la clave", () => {
    const igual = { ...contenido, datos: { descripcion: "Residuos", km: 5.25 } };
    expect(marcaDelEnvio(CLAVE.toUpperCase(), igual)).toEqual(marcaDelEnvio(CLAVE, contenido));
  });

  it("REQ-PLA-003: cambia con la operación, los datos, un archivo, su tipo o su orden", () => {
    const [uno, otro] = contenido.archivos as [(typeof contenido.archivos)[0], (typeof contenido.archivos)[0]];
    const distintos = [
      contenido,
      { ...contenido, operacion: "pasivo-linea-base" },
      { ...contenido, datos: { ...contenido.datos, descripcion: "Otra" } },
      { ...contenido, archivos: [otro, uno] },
      { ...contenido, archivos: [uno] },
      { ...contenido, archivos: [uno, { ...otro, tipo: "image/jpeg" }] },
    ];
    expect(new Set(distintos.map((c) => marcaDelEnvio(CLAVE, c).selloDelContenido)).size).toBe(distintos.length);
  });

  it("REQ-PLA-011: no guarda la clave, y sin ella el sello no se puede probar", () => {
    const marca = marcaDelEnvio(CLAVE, contenido);
    expect(JSON.stringify(marca)).not.toContain(CLAVE);
    const sinClave = createHash("sha256").update(jsonCanonico(contenido)).digest("hex");
    expect(marca.selloDelContenido).not.toBe(sinClave);
    const otraClave = CLAVE.replace("0b9f", "1b9f");
    expect(marcaDelEnvio(otraClave, contenido).selloDelContenido).not.toBe(marca.selloDelContenido);
  });
});
