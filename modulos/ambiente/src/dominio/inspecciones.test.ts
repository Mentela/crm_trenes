// Reglas puras de las inspecciones (REQ-AMB-009) y de las acciones correctivas (REQ-AMB-013).
import { describe, expect, it } from "vitest";
import {
  accionVencida,
  erroresDeAccion,
  erroresDeImplementacion,
  erroresDeVerificacion,
  estadoDelDesvio,
  estadoTrasVerificacion,
} from "./accionesCorrectivas.ts";
import { abreDesvio, type DatosDeInspeccion, erroresDeInspeccion } from "./inspecciones.ts";

const inspeccion = (cambios: Partial<DatosDeInspeccion> = {}): DatosDeInspeccion => ({
  linea: "belgrano",
  ramal: "c3",
  km: 2.5,
  sitio: "traza",
  sitioNombre: null,
  realizadaEl: "2027-04-10",
  responsable: "Inspección ambiental",
  ambito: "obra",
  aspecto: "residuos",
  resultado: "conforme",
  observaciones: null,
  legajoId: null,
  ...cambios,
});

const foto = { tipo: "image/jpeg" };
const campos = (errores: { campo: string }[]) => errores.map((e) => e.campo);

describe("inspección", () => {
  it("REQ-AMB-009: registra fecha, responsable, ubicación y evidencias; una obra o un obrador, con su nombre", () => {
    expect(erroresDeInspeccion(inspeccion(), { hoy: "2027-05-10", evidencias: [foto] })).toEqual([]);
    expect(
      campos(
        erroresDeInspeccion(inspeccion({ realizadaEl: "2027-05-11", responsable: " ", sitio: "obrador", km: -1 }), {
          hoy: "2027-05-10",
          evidencias: [],
        }),
      ),
    ).toEqual(["realizadaEl", "responsable", "km", "sitioNombre", "evidencias"]);
    expect(
      campos(erroresDeInspeccion(inspeccion(), { hoy: "2027-05-10", evidencias: [{ tipo: "text/plain" }] })),
    ).toEqual(["evidencias[0].tipo"]);
  });

  it("REQ-AMB-009: un «no conforme» describe lo encontrado y abre un desvío", () => {
    expect(
      campos(erroresDeInspeccion(inspeccion({ resultado: "no_conforme" }), { hoy: "2027-05-10", evidencias: [foto] })),
    ).toEqual(["observaciones"]);
    expect(abreDesvio("no_conforme")).toBe(true);
    expect(abreDesvio("conforme")).toBe(false);
  });
});

describe("acción correctiva", () => {
  const contexto = { detectadoEl: "2027-04-10", finDeConcesion: "2077-02-28" };
  const datos = {
    analisisDeCausa: "Faltan contenedores",
    descripcion: "Sumar contenedores",
    responsable: "Jefatura de obra",
    fechaImplementacion: "2027-05-10",
  };

  it("REQ-AMB-013: no se crea sin análisis de causa, responsable y fecha de implementación", () => {
    expect(erroresDeAccion(datos, contexto)).toEqual([]);
    expect(
      campos(
        erroresDeAccion({ ...datos, analisisDeCausa: "", responsable: " ", fechaImplementacion: "10/05" }, contexto),
      ),
    ).toEqual(["analisisDeCausa", "responsable", "fechaImplementacion"]);
    expect(campos(erroresDeAccion({ ...datos, fechaImplementacion: "2027-04-09" }, contexto))).toEqual([
      "fechaImplementacion",
    ]);
  });

  it("REQ-AMB-013: la implementación y la verificación tienen fechas coherentes; no eficaz, con su porqué", () => {
    expect(erroresDeImplementacion("2027-05-01", { detectadoEl: "2027-04-10", hoy: "2027-05-10" })).toEqual([]);
    expect(campos(erroresDeImplementacion("2027-05-11", { detectadoEl: "2027-04-10", hoy: "2027-05-10" }))).toEqual([
      "implementadaEl",
    ]);
    const ctx = { implementadaEl: "2027-05-01", hoy: "2027-05-10" };
    expect(
      erroresDeVerificacion({ verificadaEl: "2027-05-05", resultado: "eficaz", observaciones: null }, ctx),
    ).toEqual([]);
    expect(
      campos(erroresDeVerificacion({ verificadaEl: "2027-04-30", resultado: "no_eficaz", observaciones: " " }, ctx)),
    ).toEqual(["verificadaEl", "observaciones"]);
  });

  it("REQ-AMB-013: eficaz la cierra, no eficaz la reabre; vencida sin implementar; el desvío cierra con todas cerradas", () => {
    expect(estadoTrasVerificacion("eficaz")).toBe("cerrada");
    expect(estadoTrasVerificacion("no_eficaz")).toBe("abierta");
    expect(accionVencida({ estado: "abierta", fechaImplementacion: "2027-05-09" }, "2027-05-10")).toBe(true);
    expect(accionVencida({ estado: "abierta", fechaImplementacion: "2027-05-10" }, "2027-05-10")).toBe(false);
    expect(accionVencida({ estado: "implementada", fechaImplementacion: "2027-05-01" }, "2027-05-10")).toBe(false);
    expect(estadoDelDesvio([])).toBe("abierto");
    expect(estadoDelDesvio([{ estado: "cerrada" }, { estado: "implementada" }])).toBe("abierto");
    expect(estadoDelDesvio([{ estado: "cerrada" }, { estado: "cerrada" }])).toBe("cerrado");
  });
});
