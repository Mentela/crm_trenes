import { ErrorDeDominio } from "@crm/nucleo";
import { describe, expect, it } from "vitest";
import {
  erroresDePresentacion,
  exigirPresentable,
  exigirPresentadaParaResolver,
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

  it("REQ-AMB-003: la zona horaria va de -12:00 a +14:00, mirando el signo (T1-122)", () => {
    // Mismo día de entrega en distintas zonas; ninguno futuro ni anterior al congelamiento.
    const contexto = { ahora: AHORA, desde: "2027-02-01T09:00:00-03:00" };
    const faltas = (presentadaEn: string) => campos(erroresDePresentacion(presentacion({ presentadaEn }), contexto));
    expect(faltas("2027-02-05T10:30:00-12:00")).toEqual([]);
    expect(faltas("2027-02-05T10:30:00+14:00")).toEqual([]);
    expect(faltas("2027-02-05T10:30:00-13:00")).toEqual(["presentadaEn"]);
    expect(faltas("2027-02-05T10:30:00-14:00")).toEqual(["presentadaEn"]);
    expect(faltas("2027-02-05T10:30:00-12:01")).toEqual(["presentadaEn"]);
    expect(faltas("2027-02-05T10:30:00+15:00")).toEqual(["presentadaEn"]);
    expect(faltas("2027-02-05T10:30:00+14:01")).toEqual(["presentadaEn"]);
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

  it("REQ-AMB-003: una fecha u hora que no existe en el calendario no es una presentación válida", () => {
    // `new Date` corre al día siguiente el 31 de noviembre y las 24:00: se valida cada parte de la fecha y la hora.
    const desde = "2026-01-01T00:00:00-03:00";
    for (const presentadaEn of [
      "2026-11-31T10:00:00-03:00",
      "2027-02-29T10:00:00-03:00",
      "2026-13-01T10:00:00-03:00",
      "2026-11-30T24:00:00-03:00",
      "2026-11-30T10:60:00-03:00",
      "2026-11-30T10:00:60-03:00",
      "2026-11-30T10:00:00-24:00",
      "2026-11-30T10:00:00+14:30",
    ]) {
      expect(
        campos(erroresDePresentacion(presentacion({ presentadaEn }), { ahora: AHORA, desde })),
        presentadaEn,
      ).toEqual(["presentadaEn"]);
    }
    expect(
      erroresDePresentacion(presentacion({ presentadaEn: "2026-11-30T23:59:59.999Z" }), { ahora: AHORA, desde }),
    ).toEqual([]);
  });

  it("REQ-AMB-003: sobre una versión ya resuelta por la AC responde que está resuelta aunque también esté presentada", () => {
    try {
      exigirPresentable({ presentada: true, estado: "aprobada", reemplazada: false });
      expect.unreachable();
    } catch (e) {
      expect(e).toMatchObject({ codigo: "version-ya-resuelta", estado: 409 });
    }
  });

  it("REQ-AMB-003: la AC no resuelve una versión que no se le presentó por el CRM", () => {
    expect(() => exigirPresentadaParaResolver({ presentada: true })).not.toThrow();
    try {
      exigirPresentadaParaResolver({ presentada: false });
      expect.unreachable();
    } catch (e) {
      expect(e).toBeInstanceOf(ErrorDeDominio);
      expect(e).toMatchObject({ codigo: "version-sin-presentar", estado: 409 });
    }
  });
});
