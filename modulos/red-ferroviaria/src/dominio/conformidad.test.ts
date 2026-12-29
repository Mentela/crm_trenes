// Reglas puras de la conformidad de BCyL o de la CNRT a las correcciones del informe inicial (T1-210; contrato 6.1.1 y
// 34.3; ADR 0017, A + D): qué figura en el acta y cómo se comunica la huella.
import { ErrorDeDominio } from "@crm/nucleo";
import { describe, expect, it } from "vitest";
import { huellaDeContenido } from "./huella.ts";
import { contenidoDeLaConformidad, correccionYaConforme, validarConformidad } from "./inventarioDeInicio.ts";

const HOY = "2027-03-20";
const HUELLA = "a".repeat(64);

const entrada = (cambios: Record<string, unknown> = {}) => ({
  linea: "belgrano",
  discrepancias: ["12", 3],
  huellaDelContenido: HUELLA.toUpperCase(),
  constancia: { parte: "bcyl", representante: "Pedro Ruiz", cargo: "Gerente de BCyL", fecha: "2027-03-18" },
  comunicacion: { medio: "carta-documento", destinatarios: ["cnrt", "bcyl", "concedente"], fechaDeEnvio: "2027-03-19" },
  ...cambios,
});

function campos(fn: () => unknown): string[] {
  try {
    fn();
  } catch (error) {
    if (error instanceof ErrorDeDominio) {
      expect(error).toMatchObject({ estado: 422, codigo: "conformidad-invalida" });
      return (error.errores ?? []).map((e) => e.campo);
    }
    throw error;
  }
  throw new Error("se esperaba un ErrorDeDominio");
}

describe("validarConformidad", () => {
  it("REQ-RED-023: lo que figura en el acta de conformidad, con las correcciones ordenadas y la huella en minúsculas", () => {
    expect(validarConformidad(entrada(), HOY)).toEqual({
      linea: "belgrano",
      discrepancias: ["3", "12"],
      huellaDelContenido: HUELLA,
      constancia: {
        parte: "bcyl",
        representante: "Pedro Ruiz",
        cargo: "Gerente de BCyL",
        fecha: "2027-03-18",
        documento: null,
      },
      comunicacion: {
        medio: "carta-documento",
        destinatarios: ["cnrt", "bcyl", "concedente"],
        fechaDeEnvio: "2027-03-19",
      },
    });
  });

  it("REQ-RED-023: rechaza con todas las faltas: sin correcciones, sin huella, otra parte, sin representante ni cargo, fechas futuras", () => {
    expect(
      campos(() =>
        validarConformidad(
          entrada({
            linea: "Belgrano!",
            discrepancias: [],
            huellaDelContenido: "x",
            constancia: { parte: "concesionario", fecha: "2027-03-21" },
            comunicacion: { medio: "telegrama", destinatarios: "cnrt", fechaDeEnvio: "2027-03-21" },
          }),
          HOY,
        ),
      ),
    ).toEqual([
      "linea",
      "discrepancias",
      "huellaDelContenido",
      "constancia/parte",
      "constancia/representante",
      "constancia/cargo",
      "constancia/fecha",
      "comunicacion/medio",
      "comunicacion/destinatarios",
      "comunicacion/fechaDeEnvio",
    ]);
  });

  it("REQ-RED-023: ids inválidos o repetidos, demasiadas correcciones y un texto que la base no admite", () => {
    expect(campos(() => validarConformidad(entrada({ discrepancias: ["1", "01", "x", 1.5] }), HOY))).toEqual([
      "discrepancias/1",
      "discrepancias/2",
      "discrepancias/3",
    ]);
    expect(
      campos(() => validarConformidad(entrada({ discrepancias: Array.from({ length: 501 }, (_, i) => i + 1) }), HOY)),
    ).toEqual(["discrepancias"]);
    expect(campos(() => validarConformidad(entrada({ discrepancias: "1" }), HOY))).toEqual(["discrepancias"]);
    expect(
      campos(() =>
        validarConformidad(entrada({ constancia: { ...entrada().constancia, representante: "Pedro\u0000Ruiz" } }), HOY),
      ),
    ).toEqual(["constancia/representante"]);
  });

  it("REQ-RED-023: el documento del representante va en su campo; en el nombre o en el cargo se rechaza (Ley 25.326)", () => {
    const con = (cambios: Record<string, unknown>) => entrada({ constancia: { ...entrada().constancia, ...cambios } });
    expect(validarConformidad(con({ documento: " DNI 20.333.444 " }), HOY).constancia).toMatchObject({
      representante: "Pedro Ruiz",
      documento: "DNI 20.333.444",
    });
    expect(validarConformidad(con({ documento: null }), HOY).constancia.documento).toBeNull();
    for (const documento of ["", "  ", 20333444, "20\u0000333"]) {
      expect(campos(() => validarConformidad(con({ documento }), HOY))).toEqual(["constancia/documento"]);
    }
    for (const dato of ["DNI 20333444", "20.333.444", "tel. 4444-5555", "pedro@ejemplo.com"]) {
      expect(campos(() => validarConformidad(con({ representante: `Pedro Ruiz, ${dato}` }), HOY))).toEqual([
        "constancia/representante",
      ]);
    }
    expect(campos(() => validarConformidad(con({ cargo: "Gerente, DNI 20333444" }), HOY))).toEqual([
      "constancia/cargo",
    ]);
  });

  it("REQ-RED-023: un cargo que cita un papel como «documento» se rechaza, y el mensaje dice cómo escribirlo", () => {
    const con = (cargo: string) => entrada({ constancia: { ...entrada().constancia, cargo } });
    let mensaje = "";
    try {
      validarConformidad(con("Firmante según documento N.º 2027-12345"), HOY);
    } catch (error) {
      mensaje = (error as ErrorDeDominio).errores?.[0]?.mensaje ?? "";
    }
    const comoEscribirlo = mensaje.match(/«(.+)»/)?.[1];
    expect(comoEscribirlo).toBe("instrumento 2027/12345");
    for (const cargo of [`Firmante según ${comoEscribirlo}`, "Firmante según documento 2027/12345"]) {
      expect(validarConformidad(con(cargo), HOY).constancia.cargo).toBe(cargo);
    }
  });

  it("REQ-RED-023: la huella se comunica a la CNRT y a BCyL (contrato 34.3), sin repetir, y después de la conformidad", () => {
    expect(
      campos(() =>
        validarConformidad(
          entrada({
            comunicacion: {
              medio: "nota-con-cargo",
              destinatarios: ["cnrt", "cnrt", "afip"],
              fechaDeEnvio: "2027-03-17",
            },
          }),
          HOY,
        ),
      ),
    ).toEqual([
      "comunicacion/destinatarios/1",
      "comunicacion/destinatarios/2",
      "comunicacion/destinatarios",
      "comunicacion/fechaDeEnvio",
    ]);
  });
});

describe("contenidoDeLaConformidad", () => {
  const correccion = (discrepanciaId: string) => ({
    discrepanciaId,
    clave: `paso-a-nivel/${discrepanciaId}`,
    ramal: "c",
    kmDesde: 974.5,
    kmHasta: 974.5,
    atributo: "proteccion",
    valorOriginal: "barrera-automatica",
    valorNuevo: "barrera-manual",
    relevadoEl: "2027-03-10",
    acta: "Acta 3/2027",
  });

  it("REQ-RED-023: el mismo conjunto de correcciones da la misma huella, en cualquier orden", () => {
    const a = contenidoDeLaConformidad("belgrano", [correccion("10"), correccion("9")]);
    const b = contenidoDeLaConformidad("belgrano", [correccion("9"), correccion("10")]);
    expect(a.correcciones.map((c) => c.discrepanciaId)).toEqual(["9", "10"]);
    expect(huellaDeContenido(a)).toBe(huellaDeContenido(b));
    expect(huellaDeContenido(contenidoDeLaConformidad("urquiza", [correccion("9")]))).not.toBe(
      huellaDeContenido(contenidoDeLaConformidad("belgrano", [correccion("9")])),
    );
  });

  it("REQ-RED-023: una corrección con su conformidad no lleva otra (409)", () => {
    expect(correccionYaConforme("ya está")).toMatchObject({ estado: 409, codigo: "correccion-ya-conforme" });
  });
});
