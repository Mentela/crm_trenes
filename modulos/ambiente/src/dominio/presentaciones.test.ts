import { ErrorDeDominio } from "@crm/nucleo";
import { describe, expect, it } from "vitest";
import {
  erroresDePresentacion,
  exigirPresentable,
  MEDIOS_DE_PRESENTACION,
  presentadaATiempo,
} from "./presentaciones.ts";

const AHORA = new Date("2027-02-10T12:00:00-03:00");
const TDP = new Date("2027-03-01T00:00:00-03:00");

const presentacion = (cambios: Record<string, string> = {}) => ({
  presentadaEn: "2027-02-05T10:30:00-03:00",
  medio: "mesa_de_entradas",
  referencia: "EX-2027-00012345-APN-CNRT",
  ...cambios,
});

const campos = (errores: { campo: string }[]) => errores.map((e) => e.campo);

describe("presentación a la AC", () => {
  it("REQ-AMB-003: una presentación con fecha y hora, medio y constancia no tiene faltas", () => {
    expect(erroresDePresentacion(presentacion(), { ahora: AHORA, desde: "2027-02-01T09:00:00-03:00" })).toEqual([]);
    expect(MEDIOS_DE_PRESENTACION).toContain("expediente_electronico");
  });

  it("REQ-AMB-003: la fecha va con zona horaria, no es futura ni anterior al congelamiento de la versión", () => {
    const desde = "2027-02-01T09:00:00-03:00";
    expect(
      campos(erroresDePresentacion(presentacion({ presentadaEn: "2027-02-05" }), { ahora: AHORA, desde })),
    ).toEqual(["presentadaEn"]);
    expect(
      campos(
        erroresDePresentacion(presentacion({ presentadaEn: "2027-02-11T10:00:00-03:00" }), { ahora: AHORA, desde }),
      ),
    ).toEqual(["presentadaEn"]);
    expect(
      campos(
        erroresDePresentacion(presentacion({ presentadaEn: "2027-02-01T08:59:00-03:00" }), { ahora: AHORA, desde }),
      ),
    ).toEqual(["presentadaEn"]);
  });

  it("REQ-AMB-004: sin el medio del catálogo ni la constancia (número de nota o expediente) no se registra", () => {
    const errores = erroresDePresentacion(presentacion({ medio: "paloma", referencia: "  " }), {
      ahora: AHORA,
      desde: null,
    });
    expect(campos(errores)).toEqual(["medio", "referencia"]);
    expect(
      campos(erroresDePresentacion(presentacion({ referencia: "x".repeat(201) }), { ahora: AHORA, desde: null })),
    ).toEqual(["referencia"]);
  });

  it("REQ-AMB-003: se presenta una versión congelada y vigente, una sola vez", () => {
    expect(() => exigirPresentable({ presentada: false, estado: "congelada", reemplazada: false })).not.toThrow();
    const error = (datos: Parameters<typeof exigirPresentable>[0]) => {
      try {
        exigirPresentable(datos);
      } catch (e) {
        return e instanceof ErrorDeDominio ? { codigo: e.codigo, estado: e.estado } : e;
      }
      return null;
    };
    expect(error({ presentada: true, estado: "presentada", reemplazada: false })).toEqual({
      codigo: "version-ya-presentada",
      estado: 409,
    });
    expect(error({ presentada: false, estado: "aprobada", reemplazada: false })).toEqual({
      codigo: "version-ya-resuelta",
      estado: 409,
    });
    expect(error({ presentada: false, estado: "congelada", reemplazada: true })).toEqual({
      codigo: "version-reemplazada",
      estado: 409,
    });
  });

  it("REQ-AMB-004: la presentación cumple el reloj a tiempo solo antes de la TdP", () => {
    expect(presentadaATiempo(new Date("2027-02-28T23:59:59-03:00"), TDP)).toBe(true);
    expect(presentadaATiempo(TDP, TDP)).toBe(false);
  });
});
