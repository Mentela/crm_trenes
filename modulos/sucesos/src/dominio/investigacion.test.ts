import { ErrorDeDominio } from "@crm/nucleo";
import { describe, expect, it } from "vitest";
import {
  medidaVencida,
  responsableParaEventos,
  validarCierre,
  validarCumplimiento,
  validarFirmaDelInforme,
  validarNuevaMedida,
  validarVerificacion,
} from "./investigacion.ts";

const ar = (local: string) => new Date(`${local}-03:00`);
const horaSuceso = ar("2027-07-06T10:00:00");
const ahora = ar("2027-07-08T12:00:00");

const errorDe = (fn: () => unknown) => {
  try {
    fn();
  } catch (error) {
    if (error instanceof ErrorDeDominio) return error;
    throw error;
  }
  throw new Error("No lanzó");
};

const campos = (error: ErrorDeDominio) => (error.errores ?? []).map((e) => e.campo);

describe("informe de investigación", () => {
  it("REQ-SUC-009: se firma con al menos una causa y una medida, o con el fundamento de por qué no hacen falta", () => {
    expect(() =>
      validarFirmaDelInforme({ causas: ["Riel fisurado"], fundamentoSinMedidas: null, medidas: 1 }),
    ).not.toThrow();
    expect(() =>
      validarFirmaDelInforme({
        causas: ["Imprudencia de un tercero"],
        fundamentoSinMedidas: "Causa ajena",
        medidas: 0,
      }),
    ).not.toThrow();

    const sinNada = errorDe(() => validarFirmaDelInforme({ causas: [], fundamentoSinMedidas: null, medidas: 0 }));
    expect(sinNada.estado).toBe(422);
    expect(sinNada.codigo).toBe("informe-incompleto");
    expect(campos(sinNada)).toEqual(["causas", "medidas"]);

    const fundamentoVacio = errorDe(() =>
      validarFirmaDelInforme({ causas: ["Riel fisurado"], fundamentoSinMedidas: "  ", medidas: 0 }),
    );
    expect(campos(fundamentoVacio)).toEqual(["medidas"]);

    const losDos = errorDe(() =>
      validarFirmaDelInforme({ causas: ["Riel fisurado"], fundamentoSinMedidas: "No hacen falta", medidas: 2 }),
    );
    expect(campos(losDos)).toEqual(["fundamentoSinMedidas"]);
  });
});

describe("medidas correctivas", () => {
  const medida = {
    origen: "investigacion" as const,
    autoridad: null,
    descripcion: "Reemplazar el riel fisurado del km 210",
    responsable: "Jefe de Vía y Obras",
    vence: "2027-08-31",
  };

  it("REQ-SUC-013: cada medida tiene origen, responsable y vencimiento; la de otra autoridad la nombra", () => {
    expect(validarNuevaMedida(medida, { horaSuceso })).toEqual(medida);
    expect(validarNuevaMedida({ ...medida, origen: "jst", autoridad: "JST" }, { horaSuceso })).toMatchObject({
      origen: "jst",
      autoridad: null,
    });

    const sinResponsable = errorDe(() =>
      validarNuevaMedida({ ...medida, responsable: " ", descripcion: "" }, { horaSuceso }),
    );
    expect(sinResponsable.estado).toBe(422);
    expect(campos(sinResponsable)).toEqual(["descripcion", "responsable"]);

    const otra = errorDe(() =>
      validarNuevaMedida({ ...medida, origen: "otra_autoridad", autoridad: null }, { horaSuceso }),
    );
    expect(campos(otra)).toEqual(["autoridad"]);
    expect(
      validarNuevaMedida({ ...medida, origen: "otra_autoridad", autoridad: " Vialidad " }, { horaSuceso }).autoridad,
    ).toBe("Vialidad");

    const vencida = errorDe(() => validarNuevaMedida({ ...medida, vence: "2027-07-05" }, { horaSuceso }));
    expect(campos(vencida)).toEqual(["vence"]);
    const invalida = errorDe(() => validarNuevaMedida({ ...medida, vence: "2027-02-31" }, { horaSuceso }));
    expect(campos(invalida)).toEqual(["vence"]);
  });

  it("REQ-SUC-013: no pasa a «cumplida» sin evidencia adjunta, ni con una hora a futuro o anterior al suceso", () => {
    const base = { estado: "pendiente" as const, evidencias: 1, horaSuceso, ahora };
    const cumplidaEn = ar("2027-07-07T09:00:00");
    expect(validarCumplimiento({ ...base, cumplidaEn })).toEqual(cumplidaEn);

    const sinEvidencia = errorDe(() => validarCumplimiento({ ...base, evidencias: 0, cumplidaEn }));
    expect(sinEvidencia.estado).toBe(422);
    expect(sinEvidencia.codigo).toBe("medida-sin-evidencia");

    expect(campos(errorDe(() => validarCumplimiento({ ...base, cumplidaEn: ar("2027-07-09T00:00:00") })))).toEqual([
      "cumplidaEn",
    ]);
    expect(campos(errorDe(() => validarCumplimiento({ ...base, cumplidaEn: ar("2027-07-06T09:00:00") })))).toEqual([
      "cumplidaEn",
    ]);
    expect(errorDe(() => validarCumplimiento({ ...base, estado: "cumplida", cumplidaEn })).estado).toBe(409);
  });

  it("REQ-SUC-013: no pasa a «verificada» sin la evaluación de eficacia, ni antes de estar cumplida", () => {
    const cumplidaEn = ar("2027-07-07T09:00:00");
    const base = { estado: "cumplida" as const, cumplidaEn, ahora };
    const verificadaEn = ar("2027-07-08T10:00:00");
    expect(
      validarVerificacion({ ...base, evaluacionDeEficacia: "Sin nuevas fisuras en 30 días", verificadaEn }),
    ).toEqual({ verificadaEn, evaluacionDeEficacia: "Sin nuevas fisuras en 30 días" });

    const sinEvaluacion = errorDe(() => validarVerificacion({ ...base, evaluacionDeEficacia: "  ", verificadaEn }));
    expect(sinEvaluacion.estado).toBe(422);
    expect(campos(sinEvaluacion)).toEqual(["evaluacionDeEficacia"]);

    const antes = errorDe(() =>
      validarVerificacion({ ...base, evaluacionDeEficacia: "Eficaz", verificadaEn: ar("2027-07-07T08:00:00") }),
    );
    expect(campos(antes)).toEqual(["verificadaEn"]);

    const pendiente = errorDe(() =>
      validarVerificacion({
        ...base,
        estado: "pendiente",
        cumplidaEn: null,
        evaluacionDeEficacia: "Eficaz",
        verificadaEn,
      }),
    );
    expect(pendiente.estado).toBe(409);
  });

  it("REQ-SUC-013: una medida pendiente vence al terminar el día de su vencimiento; la cumplida ya no", () => {
    expect(medidaVencida({ estado: "pendiente", vence: "2027-07-07" }, "2027-07-08")).toBe(true);
    expect(medidaVencida({ estado: "pendiente", vence: "2027-07-08" }, "2027-07-08")).toBe(false);
    expect(medidaVencida({ estado: "cumplida", vence: "2027-07-01" }, "2027-07-08")).toBe(false);
    expect(medidaVencida({ estado: "verificada", vence: "2027-07-01" }, "2027-07-08")).toBe(false);
  });
});

describe("cierre del suceso", () => {
  const completo = {
    estado: "normalizado" as const,
    informe: { firmado: true },
    expediente: { presentado: true, faltantes: [] },
  };

  it("REQ-SUC-009: un suceso normalizado con el informe firmado y el expediente presentado y completo se cierra", () => {
    expect(() => validarCierre(completo)).not.toThrow();
  });

  it("REQ-SUC-009: no se cierra sin el informe de investigación firmado ni con el expediente sin presentar o incompleto", () => {
    const sinInforme = errorDe(() => validarCierre({ ...completo, informe: null }));
    expect(sinInforme.estado).toBe(422);
    expect(sinInforme.codigo).toBe("suceso-no-se-cierra");
    expect(campos(sinInforme)).toEqual(["investigacion"]);

    expect(campos(errorDe(() => validarCierre({ ...completo, informe: { firmado: false } })))).toEqual([
      "investigacion",
    ]);
    expect(campos(errorDe(() => validarCierre({ ...completo, expediente: null })))).toEqual(["expediente"]);
    const incompleto = errorDe(() =>
      validarCierre({
        ...completo,
        informe: null,
        expediente: {
          presentado: true,
          faltantes: [{ tipo: "informe_conjunto_final", detalle: "Falta el informe conjunto final" }],
        },
      }),
    );
    expect(campos(incompleto)).toEqual(["investigacion", "informe_conjunto_final"]);
    expect(
      campos(errorDe(() => validarCierre({ ...completo, expediente: { presentado: false, faltantes: [] } }))),
    ).toEqual(["expediente"]);
  });

  it("REQ-SUC-009: solo se cierra un suceso normalizado, y una sola vez", () => {
    expect(errorDe(() => validarCierre({ ...completo, estado: "informado" })).estado).toBe(409);
    expect(errorDe(() => validarCierre({ ...completo, estado: "cerrado" })).estado).toBe(409);
  });
});

describe("responsable en los eventos de medidas", () => {
  it("REQ-SUC-013: el responsable sale en los eventos solo si es un cargo del catálogo, por código o por su nombre", () => {
    expect(responsableParaEventos("jefe_via_y_obras")).toBe("jefe_via_y_obras");
    expect(responsableParaEventos("Jefe de Vía y Obras")).toBe("Jefe de Vía y Obras");
    expect(responsableParaEventos("  referente_so ")).toBe("referente_so");
    // Un nombre de persona, un área libre o un texto parecido no salen: el evento no lleva datos personales.
    for (const libre of ["Juan Pérez", "Ing. Marta Sosa (Vía y Obras)", "jefe de vía y obras", "toString", ""]) {
      expect(responsableParaEventos(libre)).toBeUndefined();
    }
  });
});
