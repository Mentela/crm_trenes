import { ErrorDeDominio } from "@crm/nucleo";
import { describe, expect, it } from "vitest";
import {
  diferenciaConLaConfiguracion,
  enHoraOficial,
  esLaMismaPersona,
  instanteDeLaToma,
  respectoDeLaToma,
  validarHoraDeLaToma,
} from "./tomaDePosesion.ts";

const toma = instanteDeLaToma({ fechaDelActa: "2027-03-01", hora: "10:30" });

describe("la hora de la toma de posesión", () => {
  it("REQ-TRA-001: el instante es el del día del acta en la hora oficial argentina, también cerca de la medianoche", () => {
    expect(toma.toISOString()).toBe("2027-03-01T13:30:00.000Z");
    const tarde = instanteDeLaToma({ fechaDelActa: "2027-03-01", hora: "23:59" });
    expect(tarde.toISOString()).toBe("2027-03-02T02:59:00.000Z");
    expect(enHoraOficial(tarde)).toBe("2027-03-01T23:59:00-03:00");
  });

  it.each([
    ["un milisegundo antes", "2027-03-01T10:29:59.999-03:00", "anterior"],
    ["el mismo instante", "2027-03-01T10:30:00-03:00", "posterior"],
    ["después, el mismo día", "2027-03-01T10:31:00-03:00", "posterior"],
    ["antes, escrito en otra zona", "2027-03-01T13:00:00Z", "anterior"],
  ])("REQ-TRA-001: un hecho de %s es, por su propia hora, %3$s a la toma de posesión", (_, hecho, esperado) => {
    expect(respectoDeLaToma(new Date(hecho), toma)).toBe(esperado);
  });

  it("REQ-TRA-001: la diferencia con la configuración se dice en segundos, y sin diferencia no hay nada que informar", () => {
    expect(diferenciaConLaConfiguracion(toma, new Date("2027-03-01T00:00:00-03:00"))).toEqual({
      configurada: "2027-03-01T00:00:00-03:00",
      segundos: 37_800,
    });
    expect(diferenciaConLaConfiguracion(toma, new Date("2027-03-02T10:30:00-03:00"))?.segundos).toBe(-86_400);
    expect(diferenciaConLaConfiguracion(toma, new Date("2027-03-01T13:30:00Z"))).toBeNull();
  });

  it("REQ-TRA-001: las faltas salen todas juntas y ninguna hora se completa", () => {
    const mal = { linea: "belgrano", fechaDelActa: "2027-02-30", hora: "24:00", respaldo: " ", motivo: "a\0b" };
    let error: unknown;
    try {
      validarHoraDeLaToma(mal);
    } catch (e) {
      error = e;
    }
    expect(error).toBeInstanceOf(ErrorDeDominio);
    expect((error as ErrorDeDominio).estado).toBe(422);
    expect((error as ErrorDeDominio).errores?.map((e) => e.campo)).toEqual([
      "fechaDelActa",
      "hora",
      "respaldo",
      "motivo",
    ]);
    for (const hora of ["", "0:00", "10", "10:60", "10:30:00", "10:30\n"]) {
      expect(
        () => validarHoraDeLaToma({ ...mal, fechaDelActa: "2027-03-01", respaldo: "Nota", motivo: null, hora }),
        hora,
      ).toThrow();
    }
  });

  it("REQ-TRA-001: el mismo usuario con otras mayúsculas u otros espacios no es otra persona", () => {
    expect(esLaMismaPersona("usuario:Ana", "usuario: ana\u00a0")).toBe(true);
    expect(esLaMismaPersona("usuario:ana", "usuario:eva")).toBe(false);
  });
});
