import { ErrorDeDominio } from "@crm/nucleo";
import { describe, expect, it } from "vitest";
import { type DatosDeSistema, erroresDeSistema, exigirSinErrores } from "./sistemaConectado.ts";

const stcDeBcyl: DatosDeSistema = {
  linea: "belgrano",
  tipo: "stc_bcyl",
  nombre: "STC de Belgrano Cargas y Logística",
  instrumento: { tipo: "licencia", referencia: "LIC-2027-001", vigenteDesde: "2027-03-01", venceEl: "2028-02-29" },
  rigeDesde: "2027-03-01",
};

const simulador: DatosDeSistema = {
  linea: "urquiza",
  tipo: "simulador",
  nombre: "Simulador del STC",
  instrumento: null,
  rigeDesde: "2027-01-01",
};

const campos = (datos: DatosDeSistema) => erroresDeSistema(datos).map((e) => e.campo);

describe("datos del sistema conectado de una línea", () => {
  it("REQ-STC-002: un STC de BCyL con su licencia, su vigencia y la fecha desde la que rige es válido", () => {
    expect(erroresDeSistema(stcDeBcyl)).toEqual([]);
  });

  it("REQ-STC-002: un sistema alternativo puede respaldarse con un contrato (contrato 7.7.2)", () => {
    expect(
      erroresDeSistema({
        ...stcDeBcyl,
        tipo: "alternativo",
        instrumento: { ...(stcDeBcyl.instrumento as NonNullable<DatosDeSistema["instrumento"]>), tipo: "contrato" },
      }),
    ).toEqual([]);
  });

  it("REQ-STC-002: el simulador no tiene instrumento que lo respalde", () => {
    expect(erroresDeSistema(simulador)).toEqual([]);
    expect(campos({ ...simulador, instrumento: stcDeBcyl.instrumento })).toEqual(["instrumento"]);
  });

  it("REQ-STC-002: un sistema real sin licencia ni contrato no entra", () => {
    expect(campos({ ...stcDeBcyl, instrumento: null })).toEqual(["instrumento"]);
    expect(campos({ ...stcDeBcyl, tipo: "alternativo", instrumento: null })).toEqual(["instrumento"]);
  });

  it("REQ-STC-002: la línea es una de las tres de la concesión y el tipo, uno del catálogo", () => {
    expect(campos({ ...stcDeBcyl, linea: "roca" })).toEqual(["linea"]);
    expect(campos({ ...stcDeBcyl, tipo: "belsat" as DatosDeSistema["tipo"] })).toEqual(["tipo"]);
  });

  it("junta todas las faltas: nombre vacío, fechas inválidas y vencimiento no posterior al inicio", () => {
    expect(
      campos({
        ...stcDeBcyl,
        nombre: "  ",
        rigeDesde: "2027-02-30",
        instrumento: {
          tipo: "permiso" as "licencia",
          referencia: "",
          vigenteDesde: "2027-03-01",
          venceEl: "2027-03-01",
        },
      }),
    ).toEqual(["nombre", "rigeDesde", "instrumento.tipo", "instrumento.referencia", "instrumento.venceEl"]);
    expect(
      campos({
        ...stcDeBcyl,
        nombre: "x".repeat(201),
        instrumento: { tipo: "licencia", referencia: "r".repeat(201), vigenteDesde: "ayer", venceEl: "mañana" },
      }),
    ).toEqual(["nombre", "instrumento.referencia", "instrumento.vigenteDesde", "instrumento.venceEl"]);
  });

  it("exigirSinErrores lanza un 422 con todas las faltas juntas y no hace nada si no hay", () => {
    expect(() => exigirSinErrores([])).not.toThrow();
    try {
      exigirSinErrores(erroresDeSistema({ ...stcDeBcyl, linea: "roca", nombre: "" }));
      expect.unreachable();
    } catch (error) {
      expect(error).toBeInstanceOf(ErrorDeDominio);
      expect(error).toMatchObject({ codigo: "sistema-conectado-invalido", estado: 422 });
      expect((error as ErrorDeDominio).errores?.map((e) => e.campo)).toEqual(["linea", "nombre"]);
    }
  });
});
