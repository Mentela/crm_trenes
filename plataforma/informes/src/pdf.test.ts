import { huellaSha256 } from "@crm/archivos";
import { ErrorDeDominio } from "@crm/nucleo";
import { PDFDocument } from "pdf-lib";
import { describe, expect, it } from "vitest";
import type { Documento } from "./documento.ts";
import { generarPdf, leerMetadatos, type MetadatosDeInforme } from "./pdf.ts";

const documento: Documento = {
  titulo: "Parte diario de novedades",
  subtitulos: ["Gerencia de Línea Belgrano · Seguridad Operacional"],
  referencias: ["Día: lunes 1 de marzo de 2027"],
  bloques: [
    { tipo: "seccion", titulo: "Accidentes" },
    {
      tipo: "tabla",
      columnas: [
        { titulo: "Suceso", ancho: 1, mono: true },
        { titulo: "Lugar", ancho: 3 },
      ],
      filas: Array.from({ length: 80 }, (_, i) => [`S-${i}`, `Ramal C, km ${i},200`]),
      siVacia: "Sin novedades.",
    },
  ],
};

const metadatos: MetadatosDeInforme = {
  plantilla: "parte-diario",
  version: 1,
  corte: new Date("2027-03-02T02:59:59.000Z"),
  huellaDatos: "a".repeat(64),
};

describe("generarPdf", () => {
  it("REQ-PLA-009: el mismo documento con la misma plantilla, versión y corte da el mismo PDF (misma huella)", async () => {
    const primero = await generarPdf(documento, metadatos);
    await new Promise((listo) => setTimeout(listo, 1_100));
    const segundo = await generarPdf(structuredClone(documento), { ...metadatos, corte: new Date(metadatos.corte) });

    expect(Buffer.from(primero.subarray(0, 5)).toString("latin1")).toBe("%PDF-");
    expect(huellaSha256(segundo)).toBe(huellaSha256(primero));
    expect(Buffer.compare(Buffer.from(primero), Buffer.from(segundo))).toBe(0);
  });

  it("REQ-PLA-009: el PDF guarda la versión de plantilla y el corte en sus metadatos", async () => {
    const pdf = await generarPdf(documento, metadatos);

    expect(await leerMetadatos(pdf)).toEqual({ ...metadatos, titulo: "Parte diario de novedades" });
    const leido = await PDFDocument.load(pdf, { updateMetadata: false });
    expect(leido.getTitle()).toBe("Parte diario de novedades");
    expect(leido.getSubject()).toBe("parte-diario v1 · corte 2027-03-02T02:59:59.000Z");
    expect(leido.getKeywords()).toBe("plantilla=parte-diario version=1 corte=2027-03-02T02:59:59.000Z");
    // Ninguna fecha del sistema: el momento de la emisión vive en la base, no en el PDF.
    expect(leido.getCreationDate()).toBeUndefined();
    expect(leido.getModificationDate()).toBeUndefined();
    expect(leido.getPageCount()).toBeGreaterThan(1);
  });

  it("REQ-PLA-009: otra versión de plantilla, otro corte u otros datos dan otra huella", async () => {
    const base = huellaSha256(await generarPdf(documento, metadatos));
    const otraVersion = huellaSha256(await generarPdf(documento, { ...metadatos, version: 2 }));
    const otroCorte = huellaSha256(
      await generarPdf(documento, { ...metadatos, corte: new Date("2027-03-03T02:59:59.000Z") }),
    );
    const otrosDatos = huellaSha256(await generarPdf(documento, { ...metadatos, huellaDatos: "b".repeat(64) }));

    expect(new Set([base, otraVersion, otroCorte, otrosDatos]).size).toBe(4);
  });

  it("rechaza leer metadatos de un PDF que no emitió el sistema", async () => {
    const ajeno = await PDFDocument.create();
    ajeno.addPage();
    const pdf = await ajeno.save();

    await expect(leerMetadatos(pdf)).rejects.toBeInstanceOf(ErrorDeDominio);
    await expect(leerMetadatos(pdf)).rejects.toMatchObject({ codigo: "pdf-sin-metadatos" });

    const sinInfo = await PDFDocument.create({ updateMetadata: false });
    sinInfo.addPage();
    await expect(leerMetadatos(await sinInfo.save())).rejects.toMatchObject({ codigo: "pdf-sin-metadatos" });
  });

  it("rechaza metadatos que no se pueden reproducir", async () => {
    await expect(generarPdf(documento, { ...metadatos, version: 0 })).rejects.toThrow(/versión/);
    await expect(generarPdf(documento, { ...metadatos, corte: new Date("x") })).rejects.toThrow(/corte/);
    await expect(generarPdf(documento, { ...metadatos, huellaDatos: "xyz" })).rejects.toThrow(/huella/);
  });
});
