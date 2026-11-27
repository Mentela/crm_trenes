import { ErrorDeDominio } from "@crm/nucleo";
import { describe, expect, it } from "vitest";
import {
  buscarJurisdiccionSuperpuesta,
  type DatosDeJurisdiccion,
  type ExtensionDeJurisdiccion,
  huecosDeJurisdiccion,
  jurisdiccionEn,
  validarJurisdiccion,
} from "./jurisdiccion.ts";

const datos = (cambios: Partial<DatosDeJurisdiccion> = {}): DatosDeJurisdiccion => ({
  ramal: "c",
  kmDesde: 0,
  kmHasta: "1.234,5",
  provincia: "AR-S",
  fuente: "PBCP Belgrano anexo 1, mapa",
  vigenteDesde: "2026-01-01",
  ...cambios,
});

function errorDe(fn: () => unknown) {
  try {
    fn();
  } catch (error) {
    if (error instanceof ErrorDeDominio) return error;
    throw error;
  }
  throw new Error("se esperaba un ErrorDeDominio");
}

const segmento = (
  kmDesde: number,
  kmHasta: number,
  cambios: Partial<ExtensionDeJurisdiccion> & { provincia?: string } = {},
) => ({ ramal: "c", kmDesde, kmHasta, vigenteDesde: "2026-01-01", vigenteHasta: null, provincia: "AR-S", ...cambios });

describe("validarJurisdiccion", () => {
  it("REQ-RED-020: un segmento lleva ramal, km desde y hasta, provincia, y departamento o municipio si están", () => {
    expect(validarJurisdiccion(datos({ municipio: " Rosario ", departamento: "" }))).toEqual({
      ramal: "c",
      kmDesde: 0,
      kmHasta: 1234.5,
      provincia: "AR-S",
      departamento: null,
      municipio: "Rosario",
      fuente: "PBCP Belgrano anexo 1, mapa",
      vigenteDesde: "2026-01-01",
      vigenteHasta: null,
    });
  });

  it("REQ-RED-020: rechaza una provincia que no está en el catálogo, sin fuente o sin largo", () => {
    const error = errorDe(() => validarJurisdiccion(datos({ provincia: "Santa Fe" as never, fuente: "", kmHasta: 0 })));
    expect(error.codigo).toBe("jurisdiccion-invalida");
    expect(error.estado).toBe(422);
    expect(error.errores?.map((e) => e.campo).sort()).toEqual(["fuente", "kmHasta", "provincia"]);
  });
});

describe("jurisdiccionEn", () => {
  const segmentos = [segmento(0, 100, { provincia: "AR-B" }), segmento(100, 250, { provincia: "AR-S" })];

  it("REQ-RED-020: cada km cae en exactamente una provincia, también el que comparten dos segmentos contiguos", () => {
    expect(jurisdiccionEn(segmentos, { ramal: "c", km: 50, fecha: "2026-06-01" })?.provincia).toBe("AR-B");
    expect(jurisdiccionEn(segmentos, { ramal: "c", km: 100, fecha: "2026-06-01" })?.provincia).toBe("AR-S");
    expect(jurisdiccionEn(segmentos, { ramal: "c", km: 250, fecha: "2026-06-01" })?.provincia).toBe("AR-S");
    expect(jurisdiccionEn(segmentos, { ramal: "c", km: 250.001, fecha: "2026-06-01" })).toBeUndefined();
    expect(jurisdiccionEn(segmentos, { ramal: "c", km: 50, fecha: "2025-12-31" })).toBeUndefined();
  });

  it("REQ-RED-020: con progresivas descendentes da lo mismo", () => {
    const descendentes = [segmento(100, 0, { provincia: "AR-B" }), segmento(250, 100, { provincia: "AR-S" })];
    expect(jurisdiccionEn(descendentes, { ramal: "c", km: 100, fecha: "2026-06-01" })?.provincia).toBe("AR-S");
    expect(jurisdiccionEn(descendentes, { ramal: "c", km: 0, fecha: "2026-06-01" })?.provincia).toBe("AR-B");
  });
});

describe("buscarJurisdiccionSuperpuesta", () => {
  it("REQ-RED-020: dos provincias para el mismo km a la vez se detectan; los contiguos y los de otra época, no", () => {
    const existentes = [segmento(0, 100)];
    expect(buscarJurisdiccionSuperpuesta(existentes, segmento(99, 200))).toBe(existentes[0]);
    expect(buscarJurisdiccionSuperpuesta(existentes, segmento(200, 50))).toBe(existentes[0]);
    expect(buscarJurisdiccionSuperpuesta(existentes, segmento(100, 200))).toBeUndefined();
    expect(buscarJurisdiccionSuperpuesta(existentes, segmento(0, 100, { ramal: "c3" }))).toBeUndefined();
    expect(
      buscarJurisdiccionSuperpuesta(
        [segmento(0, 100, { vigenteHasta: "2026-06-01" })],
        segmento(0, 100, { vigenteDesde: "2026-06-01" }),
      ),
    ).toBeUndefined();
  });
});

describe("huecosDeJurisdiccion", () => {
  const tramo = (tramoId: string, kmDesde: number, kmHasta: number, ramal = "c") => ({
    tramoId,
    ramal,
    kmDesde,
    kmHasta,
    vigenteDesde: "2026-01-01",
    vigenteHasta: null,
  });

  it("REQ-RED-020: lista los km concesionados sin provincia y no cuenta como hueco el km que comparten dos segmentos", () => {
    const huecos = huecosDeJurisdiccion(
      [tramo("1", 0, 300), tramo("2", 50, 0, "c3"), tramo("3", 0, 10, "c12")],
      [segmento(20, 100), segmento(100, 150), segmento(200, 400), segmento(0, 10, { ramal: "c12" })],
      "2026-06-01",
    );
    expect(huecos).toEqual([
      { tramoId: "1", ramal: "c", kmDesde: 0, kmHasta: 20 },
      { tramoId: "1", ramal: "c", kmDesde: 150, kmHasta: 200 },
      { tramoId: "2", ramal: "c3", kmDesde: 0, kmHasta: 50 },
    ]);
  });

  it("REQ-RED-020: solo mira lo que rige en la fecha", () => {
    const tramos = [tramo("1", 0, 100)];
    const segmentos = [segmento(0, 100, { vigenteHasta: "2026-06-01" })];
    expect(huecosDeJurisdiccion(tramos, segmentos, "2026-05-31")).toEqual([]);
    expect(huecosDeJurisdiccion(tramos, segmentos, "2026-06-01")).toEqual([
      { tramoId: "1", ramal: "c", kmDesde: 0, kmHasta: 100 },
    ]);
    expect(huecosDeJurisdiccion(tramos, segmentos, "2025-12-31")).toEqual([]);
  });
});
