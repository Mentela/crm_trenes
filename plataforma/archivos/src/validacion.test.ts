import { ErrorDeDominio } from "@crm/nucleo";
import { describe, expect, it } from "vitest";
import {
  huellaSha256,
  TIPOS,
  validarArchivo,
  validarClave,
  validarClaveComun,
  validarClaveDeExportacion,
  validarFirmaEmpaquetado,
  validarTipoEmpaquetado,
  validarVersion,
} from "./validacion.ts";

const PDF = new TextEncoder().encode("%PDF-1.7\n%evidencia\n");
const PNG = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13]);
const JPEG = Uint8Array.from([0xff, 0xd8, 0xff, 0xe0, 0, 16]);

const limites = { tamanoMaximo: 1024, tiposPermitidos: ["application/pdf", "image/png", "image/jpeg"] as const };

function errorDe(fn: () => unknown): ErrorDeDominio {
  try {
    fn();
  } catch (error) {
    if (error instanceof ErrorDeDominio) return error;
    throw error;
  }
  throw new Error("se esperaba un ErrorDeDominio");
}

describe("validarArchivo", () => {
  it("acepta PDF, PNG y JPEG cuyo contenido coincide con el tipo declarado", () => {
    expect(() => validarArchivo({ tipo: "application/pdf", contenido: PDF }, limites)).not.toThrow();
    expect(() => validarArchivo({ tipo: "image/png", contenido: PNG }, limites)).not.toThrow();
    expect(() => validarArchivo({ tipo: "image/jpeg", contenido: JPEG }, limites)).not.toThrow();
  });

  it("REQ-PLA-008: rechaza un tipo no permitido con 415", () => {
    const error = errorDe(() =>
      validarArchivo({ tipo: "application/x-msdownload", contenido: new Uint8Array([0x4d, 0x5a]) }, limites),
    );
    expect(error.codigo).toBe("tipo-no-permitido");
    expect(error.estado).toBe(415);
    expect(error.errores).toEqual([
      { campo: "tipo", mensaje: "Tipos permitidos: application/pdf, image/png, image/jpeg" },
    ]);
  });

  it("REQ-PLA-008: rechaza un tipo del catálogo que la configuración no habilita", () => {
    const soloPdf = { tamanoMaximo: 1024, tiposPermitidos: ["application/pdf"] as const };
    expect(errorDe(() => validarArchivo({ tipo: "image/png", contenido: PNG }, soloPdf)).codigo).toBe(
      "tipo-no-permitido",
    );
  });

  it("REQ-PLA-008: rechaza un contenido que no coincide con el tipo declarado", () => {
    const error = errorDe(() => validarArchivo({ tipo: "application/pdf", contenido: PNG }, limites));
    expect(error.codigo).toBe("contenido-no-coincide");
    expect(error.estado).toBe(415);
  });

  it("REQ-PLA-008: rechaza un archivo sobre el límite de tamaño con 413", () => {
    const grande = new Uint8Array(1025);
    grande.set(PDF);
    const error = errorDe(() => validarArchivo({ tipo: "application/pdf", contenido: grande }, limites));
    expect(error.codigo).toBe("archivo-demasiado-grande");
    expect(error.estado).toBe(413);
    expect(error.message).toContain("1024");
  });

  it("acepta un archivo justo en el límite", () => {
    const justo = new Uint8Array(1024);
    justo.set(PDF);
    expect(() => validarArchivo({ tipo: "application/pdf", contenido: justo }, limites)).not.toThrow();
  });

  it("rechaza un archivo vacío", () => {
    const error = errorDe(() => validarArchivo({ tipo: "application/pdf", contenido: new Uint8Array() }, limites));
    expect(error.codigo).toBe("archivo-vacio");
    expect(error.estado).toBe(400);
  });

  it("el catálogo tiene firma para cada tipo", () => {
    for (const [tipo, definicion] of Object.entries(TIPOS)) {
      expect(definicion.firma.length, tipo).toBeGreaterThan(0);
    }
  });
});

describe("validarClave", () => {
  it("acepta claves con prefijo de módulo", () => {
    expect(() => validarClave("sucesos/suc_8b0f/informe-final.pdf")).not.toThrow();
  });

  it.each([
    ["vacía", ""],
    ["con ..", "sucesos/../peaje/x.pdf"],
    ["absoluta", "/sucesos/x.pdf"],
    ["con mayúsculas", "Sucesos/x.pdf"],
    ["con espacios", "sucesos/mi archivo.pdf"],
    ["con barra final", "sucesos/"],
    ["demasiado larga", `sucesos/${"a".repeat(600)}`],
  ])("rechaza una clave %s", (_caso, clave) => {
    const error = errorDe(() => validarClave(clave));
    expect(error.codigo).toBe("clave-invalida");
    expect(error.estado).toBe(400);
  });
});

describe("validarVersion", () => {
  it("REQ-PLA-011: acepta un id de versión de S3", () => {
    expect(() => validarVersion("3HL4kqtJlcpXroDTDmJ+rmSpXd3dIbrHY+MTRCxf3vjVBH40Nr8X8gdRQBpUMLUo")).not.toThrow();
  });

  it.each(["", " ", "  ", "\t\n"])("REQ-PLA-011: rechaza la versión %j con version-invalida (400)", (version) => {
    const error = errorDe(() => validarVersion(version));
    expect(error.codigo).toBe("version-invalida");
    expect(error.estado).toBe(400);
  });
});

describe("empaquetados de exportación", () => {
  const tar = new Uint8Array(512);
  tar.set(new TextEncoder().encode("ustar"), 257);
  const zip = Uint8Array.from([0x50, 0x4b, 0x03, 0x04, 0x14, 0]);

  it("REQ-PLA-011: acepta tar y zip cuya firma coincide con el tipo declarado", () => {
    expect(() => validarTipoEmpaquetado("application/x-tar")).not.toThrow();
    expect(() => validarTipoEmpaquetado("application/zip")).not.toThrow();
    expect(() => validarFirmaEmpaquetado("application/x-tar", tar)).not.toThrow();
    expect(() => validarFirmaEmpaquetado("application/zip", zip)).not.toThrow();
  });

  it("REQ-PLA-011: rechaza otro tipo con 415 y una firma que no coincide con 415", () => {
    expect(errorDe(() => validarTipoEmpaquetado("application/pdf")).codigo).toBe("tipo-no-permitido");
    const firma = errorDe(() => validarFirmaEmpaquetado("application/x-tar", zip));
    expect(firma.codigo).toBe("contenido-no-coincide");
    expect(firma.estado).toBe(415);
    expect(errorDe(() => validarFirmaEmpaquetado("application/zip", tar)).codigo).toBe("contenido-no-coincide");
    // Un tar más corto que su cabecera no tiene firma.
    expect(errorDe(() => validarFirmaEmpaquetado("application/x-tar", tar.subarray(0, 260))).codigo).toBe(
      "contenido-no-coincide",
    );
  });

  it("REQ-PLA-011: las claves exportaciones/* son solo del almacén de exportaciones", () => {
    expect(() => validarClaveComun("sucesos/1/acta.pdf")).not.toThrow();
    expect(() => validarClaveDeExportacion("exportaciones/2026/entrega.tar")).not.toThrow();
    expect(errorDe(() => validarClaveComun("exportaciones/2026/entrega.tar")).codigo).toBe("clave-de-otro-almacen");
    expect(errorDe(() => validarClaveDeExportacion("sucesos/1/acta.pdf")).codigo).toBe("clave-de-otro-almacen");
    expect(errorDe(() => validarClaveDeExportacion("exportaciones/../x")).codigo).toBe("clave-invalida");
  });
});

describe("prefijo de anclas", () => {
  it("REQ-PLA-003: el almacén común rechaza las claves auditoria/anclas/* con clave-de-otro-almacen", () => {
    const error = errorDe(() => validarClaveComun("auditoria/anclas/1.json"));
    expect(error.codigo).toBe("clave-de-otro-almacen");
    expect(error.estado).toBe(400);
    expect(() => validarClaveComun("auditoria/otros/1.json")).not.toThrow();
  });
});

describe("huellaSha256", () => {
  it("REQ-PLA-008: calcula la huella SHA-256 en hexadecimal", () => {
    expect(huellaSha256(new TextEncoder().encode("abc"))).toBe(
      "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad",
    );
  });
});
