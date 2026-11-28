import { describe, expect, it } from "vitest";
import { COLUMNAS_DEL_CSV, celda, type PasivoExportado, pasivosEnCsv } from "./exportacion.ts";

const coordenadas = {
  wgs84: { lat: -26.78, lon: -65.2 },
  posgar07: { x: 3480000.5, y: 7036000.25, faja: 3, epsg: 5345 },
};

const pasivo: PasivoExportado = {
  id: "pas_1",
  linea: "belgrano",
  ramal: "c3",
  kmInicio: 2,
  kmFin: 2.4,
  tipo: "otro",
  descripcion: 'Restos de durmientes, "quemados"',
  extensionEstimadaM: 400,
  relevadoEl: "2027-01-12",
  coordenadasInicio: coordenadas,
  coordenadasFin: null,
  fotos: [
    {
      id: "fot_1",
      huella: "a".repeat(64),
      clave: "ambiente/linea-de-base/pasivos/pas_1/fot_1.jpg",
      version: "v1",
      tomadaEn: "2027-01-10T13:30:00.000Z",
      posicion: { lat: -26.75, lon: -65.2 },
    },
    {
      id: "fot_2",
      huella: "b".repeat(64),
      clave: "ambiente/linea-de-base/pasivos/pas_1/fot_2.jpg",
      version: "v1",
      tomadaEn: "2027-01-10T13:31:00.000Z",
      posicion: { lat: -26.751, lon: -65.2 },
    },
  ],
};

describe("exportación de los pasivos de la línea de base", () => {
  it("REQ-AMB-002: el CSV lleva una fila por foto con el pasivo, sus coordenadas de inicio y fin y la huella", () => {
    const lineas = pasivosEnCsv([pasivo]).split("\r\n");
    expect(lineas[0]).toBe(COLUMNAS_DEL_CSV.join(","));
    expect(lineas).toHaveLength(4);
    expect(lineas[3]).toBe("");
    const primera = lineas[1] ?? "";
    expect(primera).toContain('"Restos de durmientes, ""quemados"""');
    expect(primera).toContain("-26.78,-65.2,3480000.5,7036000.25,5345,,,,,");
    expect(primera).toContain(`fot_1,${"a".repeat(64)},ambiente/linea-de-base/pasivos/pas_1/fot_1.jpg,v1`);
    expect(lineas[2]).toContain(`fot_2,${"b".repeat(64)}`);
  });

  it("una celda que una planilla leería como fórmula se neutraliza", () => {
    expect(celda("=HYPERLINK(1)")).toBe("'=HYPERLINK(1)");
    expect(celda("-algo")).toBe("'-algo");
    expect(celda(-2.5)).toBe("-2.5");
    expect(celda(null)).toBe("");
  });
});
