import { describe, expect, it } from "vitest";
import { analizarAnexo2, cerrarInformeDelAnexo2, nombreComparable } from "./anexo2.ts";

// Planilla de prueba con la forma del anexo 2 (datos inventados para el test, no son del pliego).
const PLANILLA = [
  "# Transcripción de prueba",
  "pagina;fila;nombre;ramal;latitud;longitud",
  `55;1;CONCORDIA;U Troncal;31°23'30" S;58°01'12" O`,
  `55;2;BASAVILBASO;U Troncal;32°22'S;58°52,5'O`,
  `55;3;LA PAZ;U Troncal;31 61 00 S;59°38'W`,
  `55;4;;U Troncal;31°23'30" S;58°01'12" O`,
  `55;5;FEDERAL;;31°23'30" S;58°01'12" O`,
  `55;6;Concordia;U Troncal;31°23'31" S;58°01'12" O`,
  `55;7;CONCORDIA;sin cierre`,
].join("\n");

describe("analizarAnexo2", () => {
  it("REQ-RED-012: convierte las coordenadas del anexo 2 a decimales y guarda las originales junto a ellas", () => {
    const { filas } = analizarAnexo2({ linea: "urquiza", archivo: "anexo2.csv", contenido: PLANILLA });
    expect(filas.map((f) => [f.nombre, f.ramal, f.latitud, f.longitud])).toEqual([
      [
        "CONCORDIA",
        "u-troncal",
        { original: `31°23'30" S`, decimal: -31.391667 },
        { original: `58°01'12" O`, decimal: -58.02 },
      ],
      [
        "BASAVILBASO",
        "u-troncal",
        { original: "32°22'S", decimal: -32.366667 },
        { original: "58°52,5'O", decimal: -58.875 },
      ],
    ]);
    expect(filas[0]?.origen).toEqual({ archivo: "anexo2.csv", pagina: 55, fila: 1 });
  });

  it("REQ-RED-012: una conversión inválida queda en el informe de carga con su motivo y el texto original", () => {
    const analizado = analizarAnexo2({ linea: "urquiza", archivo: "anexo2.csv", contenido: PLANILLA });
    const { informe } = cerrarInformeDelAnexo2(analizado, [
      { lineaDelArchivo: 4, motivo: "punto-desconocido", detalle: "No está en la red" },
    ]);
    expect(informe.filas).toEqual({ leidas: 7, cargadas: 1, observadas: 0, rechazadas: 6 });
    expect(informe.entradas.map((e) => [e.fila, e.motivo])).toEqual([
      [2, "punto-desconocido"],
      [3, "coordenada-invalida"],
      [4, "celda-vacia"],
      [5, "sin-ramal"],
      [6, "duplicado"],
      [7, "fila-desalineada"],
    ]);
    expect(informe.entradas[1]).toMatchObject({
      archivo: "anexo2.csv",
      pagina: 55,
      estado: "rechazada",
      texto: `55;3;LA PAZ;U Troncal;31 61 00 S;59°38'W`,
      detalle: expect.stringContaining("minutos"),
    });
  });

  it("los nombres se comparan sin tildes, mayúsculas ni puntos", () => {
    expect(nombreComparable("Concepción  del Uruguay")).toBe(nombreComparable("CONCEPCION DEL URUGUAY"));
    expect(nombreComparable("Gral. Racedo")).toBe("gral racedo");
  });
});
