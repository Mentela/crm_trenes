import { describe, expect, it } from "vitest";
import type { Bloque } from "../documento.ts";
import { generarInforme } from "../generar.ts";
import { leerMetadatos } from "../pdf.ts";
import { datosDeEjemplo } from "./parte-diario.ejemplo.ts";
import { parteDiarioV1 } from "./parte-diario.ts";

// Fin del 1/3/2027 en hora argentina.
const corte = new Date("2027-03-02T02:59:59.000Z");

/**
 * Huella del PDF de `datosDeEjemplo` con la versión 1 y ese corte. Si este test falla, cambió el PDF que produce
 * la versión 1 (la plantilla, la maquetación, las fuentes o pdf-lib) y los partes ya emitidos dejarían de poder
 * reproducirse: el cambio va en una versión nueva de la plantilla, nunca editando esta huella.
 */
const HUELLA_V1 = "1588ebef4e4c75eb98601862b9cfe20dc883a6e79c1a54b189d29cd8e0b91675";

const tablas = (bloques: Bloque[]) =>
  bloques.filter((b): b is Extract<Bloque, { tipo: "tabla" }> => b.tipo === "tabla");

describe("plantilla parte diario v1", () => {
  it("REQ-PLA-009: el parte diario de ejemplo se reproduce byte a byte (huella fija de la versión 1)", async () => {
    const primero = await generarInforme(parteDiarioV1, { datos: datosDeEjemplo, corte });
    const segundo = await generarInforme(parteDiarioV1, { datos: structuredClone(datosDeEjemplo), corte });

    expect(segundo.huella).toBe(primero.huella);
    expect(primero.huella).toBe(HUELLA_V1);
    expect(await leerMetadatos(primero.pdf)).toMatchObject({ plantilla: "parte-diario", version: 1, corte });
  });

  it("arma el encabezado del formulario SO-PE-001/01 con el día y el corte en hora argentina", () => {
    const documento = parteDiarioV1.componer(datosDeEjemplo, { corte });

    expect(documento.titulo).toBe("Parte diario de novedades");
    expect(documento.subtitulos).toEqual(["Gerencia de Línea Belgrano · Seguridad Operacional"]);
    expect(documento.referencias).toEqual([
      "Día: lunes 1 de marzo de 2027",
      "Corte: 01/03/2027 23:59 (hora argentina)",
      "Formulario SO-PE-001/01",
    ]);
  });

  it("lista las secciones del parte en orden, con leyenda cuando una está vacía", () => {
    const { bloques } = parteDiarioV1.componer(datosDeEjemplo, { corte });

    expect(bloques.filter((b) => b.tipo === "seccion").map((b) => b.titulo)).toEqual([
      "Accidentes",
      "Incidentes",
      "Novedades anteriores en curso",
      "Ampliaciones",
      "Interrupciones de vía",
      "Medidas preventivas y correctivas del día",
    ]);
    const [accidentes, incidentes, anteriores, ampliaciones, interrupciones, medidas] = tablas(bloques);
    expect(accidentes?.filas).toEqual([
      [
        "SUC-2027-0001",
        "01/03/2027 07:15",
        "Arrollamiento en paso a nivel\nGrave",
        "Ramal C, km 1.234,500, entre Tostado y Villa Minetti",
        "Tren 4521\nBelgrano Cargas y Logística",
        "Vehículo particular embistió la formación en el PaN 12-345.",
        "En investigación",
      ],
    ]);
    expect(incidentes).toMatchObject({ filas: [], siVacia: "Sin novedades." });
    expect(anteriores?.filas[0]?.[4]).toBe("Tren 4400");
    expect(ampliaciones?.filas).toEqual([
      ["SUC-2027-0001", "B-0007 · 10:00", "Ampliación", "Se confirma un herido leve."],
    ]);
    expect(interrupciones?.filas).toEqual([
      ["SUC-2027-0001", "Ramal C, km 1.234,500", "01/03/2027 07:15", "01/03/2027 09:45", "2,5"],
      ["SUC-2027-0002", "Ramal F, km 12,000", "01/03/2027 17:00", "EN CURSO", "7,0"],
    ]);
    expect(medidas?.filas).toEqual([["SUC-2027-0001", "Reforzar la señalización del PaN 12-345", "Vía y Obras", "—"]]);
  });

  it("valida los datos y señala el campo que falla", () => {
    const { incidentes: _sinIncidentes, ...sinIncidentes } = datosDeEjemplo;
    expect(() => parteDiarioV1.validar(sinIncidentes)).toThrow(
      expect.objectContaining({
        codigo: "datos-invalidos",
        errores: [expect.objectContaining({ campo: "incidentes" })],
      }),
    );
    const horaMala = structuredClone(datosDeEjemplo);
    (horaMala.accidentes[0] as { hora: string }).hora = "ayer";
    expect(() => parteDiarioV1.validar(horaMala)).toThrow(
      expect.objectContaining({ errores: [expect.objectContaining({ campo: "accidentes[0].hora" })] }),
    );
    const horasNegativas = structuredClone(datosDeEjemplo);
    (horasNegativas.interrupciones[0] as { horas: number }).horas = -1;
    expect(() => parteDiarioV1.validar(horasNegativas)).toThrow(
      expect.objectContaining({ errores: [expect.objectContaining({ campo: "interrupciones[0].horas" })] }),
    );
    expect(parteDiarioV1.validar(structuredClone(datosDeEjemplo))).toEqual(datosDeEjemplo);
  });
});
