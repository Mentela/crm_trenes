import { ErrorDeDominio } from "@crm/nucleo";
import { evaluarReloj } from "@crm/plazos";
import { describe, expect, it } from "vitest";
import {
  estadoDelInformeConjunto,
  exigirBienTransferido,
  relojDelInformeConjunto,
  validarRelevamiento,
} from "./relevamiento.ts";

const HOY = "2027-03-01";

function faltas(accion: () => unknown): string[] {
  try {
    accion();
  } catch (error) {
    expect(error).toBeInstanceOf(ErrorDeDominio);
    const e = error as ErrorDeDominio;
    expect(e.estado).toBe(422);
    return (e.errores ?? []).map((f) => f.campo);
  }
  throw new Error("no lanzó");
}

describe("validación del relevamiento", () => {
  it("REQ-BIE-003: un bien verificado lleva estado físico y jurídico, contratos y gravámenes, fecha y responsable", () => {
    expect(
      validarRelevamiento(
        {
          existencia: "verificada",
          estadoFisico: " Bueno, con pintura deteriorada ",
          estadoJuridico: "Dominio del Estado nacional",
          contratosYGravamenes: [
            { tipo: "contrato", descripcion: "Alquiler a un comercio", referencia: "Expte. 123/2020" },
            { tipo: "gravamen", descripcion: "Servidumbre de paso" },
          ],
          fecha: "2027-02-20",
          responsable: "Ana Pérez (CNRT)",
        },
        HOY,
      ),
    ).toEqual({
      existencia: "verificada",
      estadoFisico: "Bueno, con pintura deteriorada",
      estadoJuridico: "Dominio del Estado nacional",
      contratosYGravamenes: [
        { tipo: "contrato", descripcion: "Alquiler a un comercio", referencia: "Expte. 123/2020" },
        { tipo: "gravamen", descripcion: "Servidumbre de paso", referencia: null },
      ],
      fecha: "2027-02-20",
      responsable: "Ana Pérez (CNRT)",
    });
  });

  it("REQ-BIE-003: sin existencia, o verificado sin estados, fecha ni responsable, informa todas las faltas juntas", () => {
    expect(faltas(() => validarRelevamiento({}, HOY))).toEqual(["existencia"]);
    expect(faltas(() => validarRelevamiento({ existencia: "verificada" }, HOY))).toEqual([
      "estadoFisico",
      "estadoJuridico",
      "fecha",
      "responsable",
    ]);
    expect(faltas(() => validarRelevamiento({ existencia: "faltante" }, HOY))).toEqual(["fecha", "responsable"]);
  });

  it("REQ-BIE-003: un bien no relevado no exige fecha ni responsable", () => {
    expect(validarRelevamiento({ existencia: "no_relevada" }, HOY)).toMatchObject({
      existencia: "no_relevada",
      fecha: null,
      responsable: null,
      contratosYGravamenes: [],
    });
  });

  it("REQ-BIE-003: rechaza una fecha futura o inválida y un contrato o gravamen sin tipo ni descripción", () => {
    const base = { existencia: "faltante", responsable: "Juan" };
    expect(faltas(() => validarRelevamiento({ ...base, fecha: "2027-03-02" }, HOY))).toEqual(["fecha"]);
    expect(faltas(() => validarRelevamiento({ ...base, fecha: "2027-02-30" }, HOY))).toEqual(["fecha"]);
    expect(
      faltas(() =>
        validarRelevamiento(
          { ...base, fecha: HOY, contratosYGravamenes: [{ tipo: "hipoteca", descripcion: " " }] },
          HOY,
        ),
      ),
    ).toEqual(["contratosYGravamenes/0/tipo", "contratosYGravamenes/0/descripcion"]);
  });

  it("REQ-BIE-003: solo se relevan los bienes transferidos (contrato 6.1.1)", () => {
    expect(() => exigirBienTransferido("transferido", "bie_1")).not.toThrow();
    expect(() => exigirBienTransferido("incorporado", "bie_1")).toThrow(
      expect.objectContaining({ codigo: "bien-no-transferido", estado: 422 }),
    );
  });
});

describe("reloj del informe conjunto", () => {
  // Firma el 15 de enero de 2027: el día 120 es el 15 de mayo.
  const FIRMA = "2027-01-15";

  it("REQ-BIE-003: vence al final del día 120 desde la firma del contrato, en hora argentina", () => {
    const reloj = relojDelInformeConjunto(FIRMA);
    expect(reloj.vencimiento.toISOString()).toBe("2027-05-16T02:59:59.999Z");
  });

  it("REQ-BIE-003: avisa desde 30 días antes del vencimiento y después vence", () => {
    const estado = (instante: string) => estadoDelInformeConjunto(FIRMA, new Date(instante)).estado;
    expect(estado("2027-01-16T10:00:00-03:00")).toBe("en_curso");
    expect(estado("2027-04-15T23:00:00-03:00")).toBe("en_curso");
    expect(estado("2027-04-16T00:00:00-03:00")).toBe("por_vencer");
    expect(estado("2027-05-15T23:59:00-03:00")).toBe("por_vencer");
    expect(estado("2027-05-16T00:00:00-03:00")).toBe("vencido");
    expect(estadoDelInformeConjunto(FIRMA, new Date()).avisoDesde.toISOString()).toBe("2027-04-16T02:59:59.999Z");
  });

  it("REQ-BIE-003: hasta que T1-76 cierre el informe, el reloj nunca está cumplido", () => {
    expect(evaluarReloj(relojDelInformeConjunto(FIRMA), new Date("2030-01-01T00:00:00Z")).estado).toBe("vencido");
  });
});
