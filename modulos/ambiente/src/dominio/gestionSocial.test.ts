// Reglas puras de la gestión social (REQ-AMB-012): reuniones, convenios y permisos de paso con su documento y su
// vencimiento, y reclamos de la comunidad con su plazo de respuesta.
import { describe, expect, it } from "vitest";
import {
  type DatosDeReclamo,
  type DatosDeRegistroSocial,
  erroresDeReclamo,
  erroresDeRegistroSocial,
  erroresDeRespuesta,
  reclamoSinRespuestaVencido,
  responderAntesDel,
  transicionDeReclamo,
  vigenciaDelRegistro,
} from "./gestionSocial.ts";

const HOY = "2027-05-10";
const campos = (errores: { campo: string }[]) => errores.map((e) => e.campo);

const registro = (cambios: Partial<DatosDeRegistroSocial> = {}): DatosDeRegistroSocial => ({
  clase: "convenio",
  fecha: "2027-04-10",
  linea: "belgrano",
  ramal: "c3",
  km: 2.5,
  partes: ["Concesionaria", "Municipalidad de Tafí Viejo"],
  asunto: "Uso del cruce peatonal del km 2,5",
  venceEl: "2028-04-10",
  avisoDiasAntes: 30,
  ...cambios,
});

const reclamo = (cambios: Partial<DatosDeReclamo> = {}): DatosDeReclamo => ({
  recibidoEl: "2027-04-10",
  linea: "belgrano",
  ramal: "c3",
  km: 2.5,
  reclamante: "Vecinos del barrio Las Talitas",
  contacto: null,
  canal: "nota",
  descripcion: "Ruido nocturno de las cuadrillas",
  ...cambios,
});

describe("reuniones, convenios y permisos de paso", () => {
  it("REQ-AMB-012: cada registro tiene fecha, ramal y km, partes y documento de la clase que corresponde", () => {
    expect(erroresDeRegistroSocial(registro(), { hoy: HOY, documento: "convenio" })).toEqual([]);
    expect(
      campos(
        erroresDeRegistroSocial(registro({ fecha: "2027-05-11", km: -1, partes: [], asunto: " " }), {
          hoy: HOY,
          documento: "acta",
        }),
      ),
    ).toEqual(["fecha", "km", "partes", "asunto", "documento.clase"]);
    expect(
      erroresDeRegistroSocial(registro({ clase: "reunion", venceEl: null }), { hoy: HOY, documento: "minuta" }),
    ).toEqual([]);
    expect(erroresDeRegistroSocial(registro({ clase: "permiso_de_paso" }), { hoy: HOY, documento: "permiso" })).toEqual(
      [],
    );
  });

  it("REQ-AMB-012: las partes no se repiten ni quedan vacías", () => {
    expect(
      campos(erroresDeRegistroSocial(registro({ partes: ["Concesionaria", " concesionaria "] }), { hoy: HOY })),
    ).toEqual(["partes"]);
    expect(campos(erroresDeRegistroSocial(registro({ partes: ["Concesionaria", " "] }), { hoy: HOY }))).toEqual([
      "partes[1]",
    ]);
  });

  it("REQ-AMB-012: solo un convenio o un permiso de paso vence, después de su fecha y con aviso de 0 a 365 días", () => {
    expect(campos(erroresDeRegistroSocial(registro({ clase: "reunion" }), { hoy: HOY }))).toEqual(["venceEl"]);
    expect(campos(erroresDeRegistroSocial(registro({ venceEl: "2027-04-10" }), { hoy: HOY }))).toEqual(["venceEl"]);
    expect(campos(erroresDeRegistroSocial(registro({ avisoDiasAntes: 400 }), { hoy: HOY }))).toEqual([
      "avisoDiasAntes",
    ]);
    expect(erroresDeRegistroSocial(registro({ venceEl: null }), { hoy: HOY })).toEqual([]);
  });

  it("REQ-AMB-012: uno con vencimiento avisa antes: «por vencer» desde la anticipación, «vencido» desde el día siguiente", () => {
    expect(vigenciaDelRegistro(registro({ venceEl: null }), HOY)).toBeNull();
    expect(vigenciaDelRegistro(registro({ venceEl: "2027-06-30", avisoDiasAntes: 30 }), HOY)).toBe("vigente");
    expect(vigenciaDelRegistro(registro({ venceEl: "2027-06-09", avisoDiasAntes: 30 }), HOY)).toBe("por_vencer");
    expect(vigenciaDelRegistro(registro({ venceEl: "2027-05-09" }), HOY)).toBe("vencido");
  });
});

describe("reclamos de la comunidad", () => {
  it("REQ-AMB-012: cada reclamo tiene recepción, ubicación, reclamante, canal y descripción", () => {
    expect(erroresDeReclamo(reclamo(), { hoy: HOY })).toEqual([]);
    expect(
      campos(
        erroresDeReclamo(
          reclamo({ recibidoEl: "2027-05-11", km: -2, reclamante: "", canal: "fax" as never, descripcion: "" }),
          { hoy: HOY },
        ),
      ),
    ).toEqual(["recibidoEl", "km", "reclamante", "canal", "descripcion"]);
  });

  it("REQ-AMB-012: el plazo de respuesta corre desde la recepción y vencido sin respuesta da la alerta", () => {
    expect(responderAntesDel("2027-04-10", 15)).toBe("2027-04-25");
    expect(reclamoSinRespuestaVencido({ estado: "recibido", responderAntesDel: "2027-05-09" }, HOY)).toBe(true);
    expect(reclamoSinRespuestaVencido({ estado: "en_tratamiento", responderAntesDel: "2027-05-09" }, HOY)).toBe(true);
    expect(reclamoSinRespuestaVencido({ estado: "recibido", responderAntesDel: HOY }, HOY)).toBe(false);
    expect(reclamoSinRespuestaVencido({ estado: "respondido", responderAntesDel: "2027-05-09" }, HOY)).toBe(false);
    expect(reclamoSinRespuestaVencido({ estado: "cerrado", responderAntesDel: "2027-05-09" }, HOY)).toBe(false);
  });

  it("REQ-AMB-012: la respuesta es fechada, no anterior a la recepción ni futura", () => {
    const contexto = { recibidoEl: "2027-04-10", hoy: HOY };
    expect(erroresDeRespuesta({ respuesta: "Se cambió el horario", respondidoEl: "2027-04-12" }, contexto)).toEqual([]);
    expect(campos(erroresDeRespuesta({ respuesta: " ", respondidoEl: "2027-04-09" }, contexto))).toEqual([
      "respuesta",
      "respondidoEl",
    ]);
    expect(campos(erroresDeRespuesta({ respuesta: "Ok", respondidoEl: "2027-05-11" }, contexto))).toEqual([
      "respondidoEl",
    ]);
  });

  it("REQ-AMB-012: el estado pasa a «en tratamiento» a mano, a «respondido» solo con la respuesta y a «cerrado» después", () => {
    expect(transicionDeReclamo("recibido", "en_tratamiento")).toBe(true);
    expect(transicionDeReclamo("en_tratamiento", "recibido")).toBe(false);
    expect(transicionDeReclamo("recibido", "respondido")).toBe(false);
    expect(transicionDeReclamo("en_tratamiento", "cerrado")).toBe(false);
    expect(transicionDeReclamo("respondido", "cerrado")).toBe(true);
    expect(transicionDeReclamo("cerrado", "en_tratamiento")).toBe(false);
  });
});
