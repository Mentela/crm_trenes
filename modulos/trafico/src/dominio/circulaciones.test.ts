// La máquina de estados y la pertenencia de un hecho, sin base (T2-05; REQ-TRA-004, REQ-TRA-001 y REQ-TRA-036).
import { ErrorDeDominio } from "@crm/nucleo";
import { describe, expect, it } from "vitest";
import {
  ESTADOS_DE_CIRCULACION,
  ESTADOS_INFORMADOS,
  exigirTransicion,
  instanteDe,
  pertenenciaDe,
  validarTransicion,
} from "./circulaciones.ts";

describe("la máquina de estados", () => {
  it("REQ-TRA-004: de todos los pares posibles, solo estos diez se permiten", () => {
    const permitidas = ESTADOS_DE_CIRCULACION.flatMap((desde) =>
      ESTADOS_INFORMADOS.filter((hacia) => {
        try {
          exigirTransicion(desde, hacia);
          return true;
        } catch (e) {
          expect((e as ErrorDeDominio).estado).toBe(409);
          return false;
        }
      }).map((hacia) => `${desde} > ${hacia}`),
    );
    expect(permitidas).toEqual([
      "programada > alistada",
      "programada > cancelada",
      "alistada > lista_para_partir",
      "alistada > cancelada",
      "lista_para_partir > con_auv",
      "lista_para_partir > cancelada",
      "con_auv > en_marcha",
      "con_auv > cancelada",
      "en_marcha > arribada",
      "arribada > cerrada",
    ]);
  });

  it("REQ-TRA-004: el STC puede cancelar sin motivo; una persona, no", () => {
    const cancelar = { estado: "cancelada", horaDelHecho: "2027-03-01T10:00:00Z" } as const;
    expect(validarTransicion("stc", cancelar).motivo).toBeNull();
    for (const canal of ["operador", "carga_manual"] as const) {
      expect(() => validarTransicion(canal, cancelar)).toThrow(ErrorDeDominio);
    }
    expect(() => validarTransicion("stc", { ...cancelar, motivo: "a\0b" })).toThrow(ErrorDeDominio);
  });
});

describe("de quién es un hecho", () => {
  const toma = new Date("2027-03-01T10:30:00-03:00");

  it("REQ-TRA-001: sin la hora fijada queda pendiente; con ella, anterior es de BCyL y el mismo instante ya es propio", () => {
    expect(pertenenciaDe(toma, null)).toBe("pendiente");
    expect(pertenenciaDe(new Date(toma.getTime() - 1), toma)).toBe("bcyl");
    expect(pertenenciaDe(toma, toma)).toBe("propia");
    expect(pertenenciaDe(new Date(toma.getTime() + 1), toma)).toBe("propia");
  });
});

describe("los instantes que llegan", () => {
  it("REQ-TRA-036: se leen con su huso; sin huso, o si no existen, no", () => {
    expect(instanteDe("2027-03-01T10:30:00-03:00")).toEqual(new Date("2027-03-01T13:30:00Z"));
    expect(instanteDe("2027-03-01T13:30Z")).toEqual(new Date("2027-03-01T13:30:00Z"));
    for (const mal of [
      "2027-03-01T10:30:00",
      "2027-02-30T10:30:00Z",
      "2027-13-01T10:30:00Z",
      "2027-03-01T24:00:00Z",
      "2027-03-01T10:30:00+99:99",
      "0001-01-01T00:00:00+03:00",
      "2027-03-01",
      "",
    ]) {
      expect(instanteDe(mal), mal).toBeNull();
    }
  });
});
