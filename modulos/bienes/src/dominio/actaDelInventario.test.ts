// Reglas puras del acta del inventario inicial firmada fuera del sistema (REQ-BIE-006; ADR 0017, A + D): la constancia
// de quién firmó según el acta, de las tres partes, y la comunicación fehaciente de la huella (contrato 34.3).
import { describe, expect, it } from "vitest";
import {
  DESTINATARIOS_DE_LA_HUELLA,
  faltaComunicarA,
  MEDIOS_FEHACIENTES,
  validarComunicacion,
  validarConstancias,
} from "./actaDelInventario.ts";

const HOY = "2027-06-01";
const ACTA = "2027-05-31";

const concesionario = { parte: "concesionario", representante: "Juan Gómez", cargo: "Apoderado", fecha: ACTA };
const concedente = { parte: "concedente", representante: "Laura Díaz", cargo: "Ministerio de Transporte", fecha: ACTA };
const bcyl = { parte: "bcyl", representante: "Pedro Ruiz", cargo: "Gerente de BCyL", fecha: ACTA };

describe("constancia de quién firmó según el acta (REQ-BIE-006; contrato 5.4.2)", () => {
  it("REQ-BIE-006: la constancia lleva, por cada una de las tres partes, el representante, el cargo y la fecha que figuran en el acta", () => {
    expect(
      validarConstancias(
        { constancias: [{ ...concesionario, representante: "  Juan Gómez  " }, concedente, bcyl] },
        ACTA,
        HOY,
      ),
    ).toEqual({ constancias: [concesionario, concedente, bcyl], errores: [] });
  });

  it("REQ-BIE-006: sin alguna de las tres partes, con una parte repetida o con una constancia incompleta, todas las faltas juntas", () => {
    const { errores } = validarConstancias(
      {
        constancias: [
          concesionario,
          { ...concesionario, representante: "" },
          { parte: "otra", representante: "X", fecha: "2027-07-01" },
        ],
      },
      ACTA,
      HOY,
    );
    expect(errores.map((e) => e.campo)).toEqual([
      "constancias/1/parte",
      "constancias/1/representante",
      "constancias/2/parte",
      "constancias/2/cargo",
      "constancias/2/fecha",
      "constancias/concedente",
      "constancias/bcyl",
    ]);
    expect(validarConstancias({}, ACTA, HOY).errores.map((e) => e.campo)).toEqual([
      "constancias/concesionario",
      "constancias/concedente",
      "constancias/bcyl",
    ]);
  });

  it("REQ-BIE-006: la fecha que figura en el acta no es futura ni anterior al acta", () => {
    const futura = validarConstancias(
      { constancias: [{ ...concesionario, fecha: "2027-06-02" }, concedente, bcyl] },
      ACTA,
      HOY,
    );
    expect(futura.errores).toEqual([{ campo: "constancias/0/fecha", mensaje: expect.stringContaining("no futura") }]);
    const antes = validarConstancias(
      { constancias: [{ ...concesionario, fecha: "2027-05-30" }, concedente, bcyl] },
      ACTA,
      HOY,
    );
    expect(antes.errores).toEqual([
      { campo: "constancias/0/fecha", mensaje: expect.stringContaining("no puede ser anterior al acta") },
    ]);
  });

  it("REQ-BIE-006: ningún campo de la constancia se llama firma", () => {
    const { constancias } = validarConstancias({ constancias: [concesionario, concedente, bcyl] }, ACTA, HOY);
    for (const constancia of constancias) {
      expect(Object.keys(constancia).some((clave) => /firma/i.test(clave))).toBe(false);
    }
  });
});

describe("comunicación fehaciente de la huella (REQ-BIE-006; contrato 34.3; ADR 0017, D)", () => {
  it("REQ-BIE-006: la comunicación lleva un medio fehaciente del 34.3, los destinatarios y la fecha de envío", () => {
    expect(MEDIOS_FEHACIENTES).toEqual(["carta_documento", "nota_con_cargo", "correo_electronico"]);
    expect(DESTINATARIOS_DE_LA_HUELLA).toEqual(["cnrt", "concedente", "bcyl"]);
    expect(
      validarComunicacion(
        { medio: "carta_documento", destinatarios: ["cnrt", "concedente", "bcyl"], fechaDeEnvio: HOY },
        ACTA,
        HOY,
      ),
    ).toEqual({
      datos: { medio: "carta_documento", destinatarios: ["cnrt", "concedente", "bcyl"], fechaDeEnvio: HOY },
      errores: [],
    });
  });

  it("REQ-BIE-006: un medio que no es del 34.3, un destinatario ajeno o repetido y una fecha futura o anterior al acta son faltas", () => {
    const { datos, errores } = validarComunicacion(
      { medio: "whatsapp", destinatarios: ["cnrt", "cnrt", "prensa"], fechaDeEnvio: "2027-06-02" },
      ACTA,
      HOY,
    );
    expect(datos).toBeNull();
    expect(errores.map((e) => e.campo)).toEqual(["medio", "destinatarios/1", "destinatarios/2", "fechaDeEnvio"]);
    expect(
      validarComunicacion({ medio: "nota_con_cargo", destinatarios: [], fechaDeEnvio: "2027-05-30" }, ACTA, HOY)
        .errores,
    ).toEqual([
      { campo: "destinatarios", mensaje: expect.any(String) },
      { campo: "fechaDeEnvio", mensaje: expect.stringContaining("después del acta") },
    ]);
  });

  it("REQ-BIE-006: dice a quién falta comunicarle la huella", () => {
    expect(faltaComunicarA([])).toEqual(["cnrt", "concedente", "bcyl"]);
    expect(faltaComunicarA([{ destinatarios: ["cnrt"] }, { destinatarios: ["bcyl", "cnrt"] }])).toEqual(["concedente"]);
  });
});

describe("el documento de quien firmó (T1-499; Ley 25.326)", () => {
  it("REQ-BIE-006: el documento va en su campo, opcional, y no se acepta dentro del nombre ni del cargo", () => {
    const con = (cambios: object) =>
      validarConstancias({ constancias: [{ ...concesionario, ...cambios }, concedente, bcyl] }, ACTA, HOY);
    expect(con({ documento: " DNI 20111222 " })).toEqual({
      constancias: [{ ...concesionario, documento: "DNI 20111222" }, concedente, bcyl],
      errores: [],
    });
    expect(con({ documento: "  " }).constancias[0]).toEqual(concesionario);
    const campos = (cambios: object) => con(cambios).errores.map((e) => e.campo);
    expect(campos({ representante: "Juan Gómez, DNI 20111222" })).toEqual(["constancias/0/representante"]);
    expect(campos({ cargo: "Apoderado, DNI 20111222" })).toEqual(["constancias/0/cargo"]);
    expect(campos({ documento: "1".repeat(101) })).toEqual(["constancias/0/documento"]);
    expect(campos({ documento: "DNI \u0000" })).toEqual(["constancias/0/documento"]);
  });
});
