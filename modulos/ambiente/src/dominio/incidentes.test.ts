// Reglas puras de los incidentes ambientales que nacen de los sucesos (REQ-AMB-010): qué suceso abre un incidente, cómo
// se lee el evento de sucesos con un esquema propio, y las faltas de la evaluación, las medidas, el aviso y el cierre.
import { describe, expect, it } from "vitest";
import {
  erroresDeAviso,
  erroresDeCierre,
  erroresDeEvaluacion,
  erroresDeMedida,
  leerSucesoAmbiental,
  origenesDelSuceso,
  requiereAvisoASeguridad,
} from "./incidentes.ts";

const sinMarcas = { incendio: false, derrame: false, danoAmbiental: false };

const foto = (cambios: Record<string, unknown> = {}) => ({
  sucesoId: "suc_1",
  numero: "BEL-2027-0001",
  empresaId: "concesionaria",
  linea: "belgrano",
  ramal: "c3",
  km: 12.345,
  categoria: "colision",
  horaSuceso: "2027-04-10T10:00:00-03:00",
  marcas: sinMarcas,
  // Campos que este lector no usa: los tolera (ADR 0009 §3).
  gravedad: "accidente_grave",
  victimas: { fatales: 0, heridosGraves: 0, heridosLeves: 0 },
  ...cambios,
});

const campos = (errores: { campo: string }[]) => errores.map((e) => e.campo);

describe("qué suceso abre un incidente ambiental", () => {
  it("REQ-AMB-010: un suceso de tipo incendio o derrame, o con daño ambiental, abre un incidente; los demás no", () => {
    expect(origenesDelSuceso({ categoria: "colision", marcas: sinMarcas })).toEqual([]);
    expect(origenesDelSuceso({ categoria: "incendio_derrame", marcas: sinMarcas })).toEqual(["incendio_o_derrame"]);
    expect(origenesDelSuceso({ categoria: "colision", marcas: { ...sinMarcas, incendio: true } })).toEqual([
      "incendio",
    ]);
    expect(
      origenesDelSuceso({
        categoria: "incendio_derrame",
        marcas: { incendio: true, derrame: true, danoAmbiental: true },
      }),
    ).toEqual(["incendio", "derrame", "dano_ambiental"]);
    expect(origenesDelSuceso({ categoria: "descarrilamiento", marcas: { ...sinMarcas, danoAmbiental: true } })).toEqual(
      ["dano_ambiental"],
    );
  });

  it("REQ-AMB-010: solo el derrame exige el aviso a Seguridad del Trabajo", () => {
    expect(requiereAvisoASeguridad(["derrame"])).toBe(true);
    expect(requiereAvisoASeguridad(["incendio", "dano_ambiental"])).toBe(false);
    expect(requiereAvisoASeguridad(["incendio_o_derrame"])).toBe(false);
  });
});

describe("lectura del evento de sucesos con un esquema propio", () => {
  it("REQ-AMB-010: lee empresa, línea, ramal, km, hora y número del suceso, y tolera campos de más", () => {
    const leido = leerSucesoAmbiental(foto({ marcas: { ...sinMarcas, derrame: true } }));
    expect(leido).toEqual({
      sucesoId: "suc_1",
      numero: "BEL-2027-0001",
      empresaId: "concesionaria",
      linea: "belgrano",
      ramal: "c3",
      km: 12.345,
      horaSuceso: "2027-04-10T13:00:00.000Z",
      origenes: ["derrame"],
    });
  });

  it("un suceso sin nada ambiental no se lee, aunque le falten datos", () => {
    expect(leerSucesoAmbiental(foto())).toBeNull();
    expect(leerSucesoAmbiental({ sucesoId: "suc_2" })).toBeNull();
    expect(leerSucesoAmbiental(null)).toBeNull();
  });

  it("un suceso ambiental con la forma rota se rechaza con el campo que falla", () => {
    const roto = foto({ categoria: "incendio_derrame", ramal: "", km: -1, horaSuceso: "ayer" });
    expect(() => leerSucesoAmbiental(roto)).toThrow(/ramal.*km.*horaSuceso/);
  });
});

describe("evaluación del impacto, medidas de contención y aviso", () => {
  it("REQ-AMB-010: la evaluación pide magnitud, al menos un componente y su descripción", () => {
    expect(
      erroresDeEvaluacion({ magnitud: "media", componentes: ["suelo"], descripcion: "Suelo con gasoil en 20 m²" }),
    ).toEqual([]);
    expect(campos(erroresDeEvaluacion({ magnitud: "media", componentes: [], descripcion: "  " }))).toEqual([
      "componentes",
      "descripcion",
    ]);
    expect(
      campos(erroresDeEvaluacion({ magnitud: "media", componentes: ["suelo", "suelo"], descripcion: "x" })),
    ).toEqual(["componentes"]);
  });

  it("REQ-AMB-010: una medida de contención va con descripción, responsable, fecha posible y evidencia", () => {
    const contexto = { hoy: "2027-04-12", diaDelSuceso: "2027-04-10" };
    const medida = {
      descripcion: "Barrera absorbente",
      responsable: "Cuadrilla de vía",
      aplicadaEl: "2027-04-10",
      evidencias: [{ tipo: "image/jpeg" }],
    };
    expect(erroresDeMedida(medida, contexto)).toEqual([]);
    expect(campos(erroresDeMedida({ ...medida, aplicadaEl: "2027-04-13" }, contexto))).toEqual(["aplicadaEl"]);
    expect(campos(erroresDeMedida({ ...medida, aplicadaEl: "2027-04-09" }, contexto))).toEqual(["aplicadaEl"]);
    expect(campos(erroresDeMedida({ ...medida, descripcion: "", responsable: " ", evidencias: [] }, contexto))).toEqual(
      ["descripcion", "responsable", "evidencias"],
    );
  });

  it("REQ-AMB-010: el aviso a Seguridad del Trabajo lleva hora (no futura ni anterior al suceso), destinatario y constancia", () => {
    const contexto = { ahora: new Date("2027-04-10T14:00:00Z"), horaSuceso: "2027-04-10T13:00:00.000Z" };
    const aviso = {
      avisadoEn: "2027-04-10T10:20:00-03:00",
      destinatario: "Seguridad del Trabajo, guardia",
      medio: "telefono" as const,
      constancia: "Llamada registrada en la guardia, acta 12/2027",
    };
    expect(erroresDeAviso(aviso, contexto)).toEqual([]);
    expect(campos(erroresDeAviso({ ...aviso, avisadoEn: "2027-04-10T11:30:00-03:00" }, contexto))).toEqual([
      "avisadoEn",
    ]);
    expect(campos(erroresDeAviso({ ...aviso, avisadoEn: "2027-04-10T09:59:00-03:00" }, contexto))).toEqual([
      "avisadoEn",
    ]);
    expect(campos(erroresDeAviso({ ...aviso, avisadoEn: "10:20" }, contexto))).toEqual(["avisadoEn"]);
    expect(campos(erroresDeAviso({ ...aviso, destinatario: "", constancia: " " }, contexto))).toEqual([
      "destinatario",
      "constancia",
    ]);
  });
});

describe("cierre del incidente", () => {
  const base = {
    evaluado: true,
    medidas: 1,
    fundamento: null,
    origenes: ["incendio"] as const,
    avisado: false,
  };

  it("REQ-AMB-010: cierra con la evaluación y la evidencia de las medidas", () => {
    expect(erroresDeCierre(base)).toEqual([]);
  });

  it("REQ-AMB-010: sin medidas solo cierra con el fundamento de que no hacían falta", () => {
    expect(campos(erroresDeCierre({ ...base, medidas: 0 }))).toEqual(["fundamento"]);
    expect(
      erroresDeCierre({ ...base, medidas: 0, fundamento: "El fuego se extinguió solo, sin afectar suelo" }),
    ).toEqual([]);
  });

  it("REQ-AMB-010: sin evaluación del impacto no cierra, ni un derrame sin el aviso a Seguridad del Trabajo", () => {
    expect(campos(erroresDeCierre({ ...base, evaluado: false }))).toEqual(["evaluacion"]);
    expect(campos(erroresDeCierre({ ...base, origenes: ["derrame"] }))).toEqual(["avisoASeguridad"]);
    expect(erroresDeCierre({ ...base, origenes: ["derrame"], avisado: true })).toEqual([]);
  });
});
