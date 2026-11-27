// Lectura de los listados del pliego pasados a planilla (REQ-RED-004): reglas puras, sin base.
import { ErrorDeDominio } from "@crm/nucleo";
import { describe, expect, it } from "vitest";
import { leerPlanilla } from "./planilla.ts";

const COLUMNAS = ["pagina", "fila", "ramal", "km_desde"] as const;

describe("leerPlanilla", () => {
  it("REQ-RED-004: cada fila conserva su página, su fila, su línea del archivo y el texto original tal cual", () => {
    const { filas, rechazos } = leerPlanilla(
      "# extracto del anexo 1\n\npagina;fila;ramal;km_desde\n22;1; C14 ;1.234,500\r\n22;2;;0,000\n",
      COLUMNAS,
    );
    expect(rechazos).toEqual([]);
    expect(filas).toEqual([
      {
        pagina: 22,
        fila: 1,
        lineaDelArchivo: 4,
        texto: "22;1; C14 ;1.234,500",
        celdas: { pagina: "22", fila: "1", ramal: "C14", km_desde: "1.234,500" },
      },
      {
        pagina: 22,
        fila: 2,
        lineaDelArchivo: 5,
        texto: "22;2;;0,000",
        celdas: { pagina: "22", fila: "2", ramal: "", km_desde: "0,000" },
      },
    ]);
  });

  it("REQ-RED-004: una fila desalineada o sin página y fila válidas se rechaza con su texto, sin adivinar", () => {
    const { filas, rechazos } = leerPlanilla(
      "pagina;fila;ramal;km_desde\n22;1;C14\n22;x;C14;1\n0;3;C14;1\n22;5;C;1\n22;5;C;2\n",
      COLUMNAS,
    );
    expect(filas.map((f) => f.lineaDelArchivo)).toEqual([5]);
    expect(rechazos).toEqual([
      expect.objectContaining({
        lineaDelArchivo: 2,
        pagina: 22,
        fila: 1,
        motivo: "fila-desalineada",
        texto: "22;1;C14",
      }),
      expect.objectContaining({ lineaDelArchivo: 3, pagina: 22, fila: null, motivo: "ubicacion-invalida" }),
      expect.objectContaining({ lineaDelArchivo: 4, pagina: null, fila: 3, motivo: "ubicacion-invalida" }),
      expect.objectContaining({ lineaDelArchivo: 6, pagina: 22, fila: 5, motivo: "fila-repetida" }),
    ]);
  });

  it("REQ-RED-004: un archivo sin el encabezado esperado se rechaza entero", () => {
    let error: unknown;
    try {
      leerPlanilla("pagina;ramal;fila;km_desde\n22;C;1;1\n", COLUMNAS);
    } catch (e) {
      error = e;
    }
    expect(error).toBeInstanceOf(ErrorDeDominio);
    expect(error).toMatchObject({ codigo: "planilla-invalida", estado: 422 });
  });

  it("REQ-RED-004: un archivo vacío (solo notas) o que no es texto se rechaza entero", () => {
    for (const contenido of ["# solo una nota\n\n", 42 as unknown as string]) {
      expect(() => leerPlanilla(contenido, COLUMNAS)).toThrow(
        expect.objectContaining({ codigo: "planilla-invalida", estado: 422 }),
      );
    }
  });
});
