// Reglas de los avisos de una línea que no puede operar con su sistema conectado (REQ-STC-002, T1-387): la licencia
// vencida, uno por día hábil, y la línea con el simulador o sin sistema, antes y después de la TdP.
import { calendarioAdministrativo } from "@crm/plazos";
import { describe, expect, it } from "vitest";
import type { SistemaParaArranque } from "./arranque.ts";
import { avisoDeLicenciaVencida, avisosSinSistema, instrumentoSinCubrir, sinSistemaDesde } from "./avisosDeLinea.ts";

/** Mediodía argentino de una fecha. */
const el = (fecha: string) => new Date(`${fecha}T12:00:00-03:00`);

const licencia = (referencia: string, vigenteDesde: string, venceEl: string) => ({
  tipo: "licencia" as const,
  referencia,
  vigenteDesde,
  venceEl,
});

// Vence el jueves 16 de marzo de 2028. El viernes 24 es feriado inamovible (Día de la Memoria).
const real: SistemaParaArranque = {
  linea: "belgrano",
  tipo: "stc_bcyl",
  instrumento: licencia("LIC-1", "2027-01-01", "2028-03-16"),
  rigeDesde: "2027-03-01",
};
const simulador = (rigeDesde: string): SistemaParaArranque => ({
  linea: "belgrano",
  tipo: "simulador",
  instrumento: null,
  rigeDesde,
});

describe("licencia vencida", () => {
  const vencida = (fecha: string, sistemas: SistemaParaArranque[] = [real]) =>
    avisoDeLicenciaVencida(sistemas, "belgrano", el(fecha));

  it("REQ-STC-002: el último día de vigencia todavía no es vencida; desde el siguiente avisa con los días que pasaron", () => {
    expect(vencida("2028-03-16")).toBeNull();
    expect(vencida("2028-03-17")).toEqual({
      motivo: "instrumento-vencido",
      sistema: real,
      instrumento: real.instrumento,
      venceEl: "2028-03-16",
      umbralDias: null,
      restanteDias: -1,
    });
  });

  it("REQ-STC-002: avisa cada día hábil: no el fin de semana, ni un feriado, ni un asueto cargado", () => {
    const dias = ["17", "18", "19", "20", "21", "22", "23", "24", "25", "26", "27"].map((d) => `2028-03-${d}`);
    expect(dias.filter((d) => vencida(d))).toEqual(["17", "20", "21", "22", "23", "27"].map((d) => `2028-03-${d}`));
    const conAsueto = calendarioAdministrativo([
      { anio: 2028, inhabilesAdministrativos: [{ fecha: "2028-03-20", nombre: "Asueto administrativo" }] },
    ]);
    expect(avisoDeLicenciaVencida([real], "belgrano", el("2028-03-20"), conAsueto)).toBeNull();
  });

  it("REQ-STC-002: el día es el argentino: a las 22 del viernes todavía es viernes, aunque en UTC ya sea sábado", () => {
    expect(avisoDeLicenciaVencida([real], "belgrano", new Date("2028-03-18T01:00:00Z"))).not.toBeNull();
    expect(avisoDeLicenciaVencida([real], "belgrano", new Date("2028-03-18T03:00:00Z"))).toBeNull();
  });

  it("REQ-STC-002: deja de avisar cuando rige la renovación o un sistema nuevo, no cuando se cargan", () => {
    const renovada = { ...real, renovaciones: [licencia("LIC-2", "2028-03-21", "2030-03-20")] };
    expect(vencida("2028-03-20", [renovada])?.instrumento.referencia).toBe("LIC-1");
    expect(vencida("2028-03-21", [renovada])).toBeNull();
    const nuevo: SistemaParaArranque = {
      linea: "belgrano",
      tipo: "alternativo",
      instrumento: licencia("C-1", "2028-03-22", "2033-03-21"),
      rigeDesde: "2028-03-22",
    };
    expect(vencida("2028-03-21", [real, nuevo])?.instrumento.referencia).toBe("LIC-1");
    expect(vencida("2028-03-22", [real, nuevo])).toBeNull();
  });

  it("REQ-STC-002: una renovación cargada en otra configuración, o una configuración nueva sin cubrir, no la callan", () => {
    // T1-121: las renovaciones no pasan a otra configuración, y la línea responde 503 igual.
    const conRenovacion = { ...real, renovaciones: [licencia("LIC-2", "2028-03-17", "2030-03-20")] };
    const otra = { ...real, rigeDesde: "2028-01-01" };
    expect(vencida("2028-03-20", [conRenovacion, otra])?.sistema).toBe(otra);
    // La configuración nueva rige el 17 pero su licencia empieza el 27: la que venció es la de la anterior.
    const nueva = { ...real, instrumento: licencia("LIC-3", "2028-03-27", "2030-03-26"), rigeDesde: "2028-03-17" };
    expect(vencida("2028-03-20", [real, nueva])?.instrumento.referencia).toBe("LIC-1");
    expect(vencida("2028-03-27", [real, nueva])).toBeNull();
  });

  it("REQ-STC-002: sin sistema, con el simulador o con una licencia que todavía no empezó, no hay nada vencido", () => {
    expect(vencida("2028-03-20", [])).toBeNull();
    expect(vencida("2028-03-20", [real, simulador("2028-03-17")])).toBeNull();
    expect(vencida("2028-03-20", [{ ...real, linea: "urquiza" }])).toBeNull();
    const sinEmpezar = { ...real, instrumento: licencia("LIC-9", "2028-04-01", "2030-01-01") };
    expect(vencida("2028-03-20", [sinEmpezar])).toBeNull();
  });
});

describe("línea con el simulador o sin sistema", () => {
  // La misma TdP del test de tráfico (modulos/trafico, REQ-TRA-002): los umbrales caen los mismos días.
  const TDP = "2027-03-01";
  const avisos = (fecha: string, sistemas: SistemaParaArranque[] = []) =>
    avisosSinSistema(sistemas, "belgrano", TDP, el(fecha));

  it("REQ-STC-002: avisa desde 30 y desde 7 días antes de la TdP, contados hasta el último día anterior", () => {
    expect(avisos("2027-01-28")).toEqual([]);
    expect(avisos("2027-01-29")).toEqual([
      { motivo: "sin-sistema", sistema: null, venceEl: "2027-02-28", umbralDias: 30, restanteDias: 30 },
    ]);
    expect(avisos("2027-02-20").map((a) => a.umbralDias)).toEqual([30]);
    // Al llegar al de 7 siguen debidos los dos: quien los emite no repite el de 30.
    expect(avisos("2027-02-21").map((a) => [a.umbralDias, a.restanteDias])).toEqual([
      [30, 7],
      [7, 7],
    ]);
    expect(avisos("2027-02-28").map((a) => a.restanteDias)).toEqual([0, 0]);
  });

  it("REQ-STC-002: el simulador no cuenta como sistema, y lo que importa es qué va a regir el día de la TdP", () => {
    const deSimulador = simulador("2026-12-01");
    expect(avisos("2027-01-29", [deSimulador])).toEqual([
      expect.objectContaining({ motivo: "simulador", sistema: deSimulador, umbralDias: 30 }),
    ]);
    // El STC ya está cargado y rige desde la TdP: la línea llega con sistema.
    expect(avisos("2027-01-29", [deSimulador, real])).toEqual([]);
    // Uno que empieza un día después de la TdP, no.
    expect(avisos("2027-01-29", [{ ...real, rigeDesde: "2027-03-02" }])).toHaveLength(1);
  });

  it("REQ-STC-002: desde la TdP avisa una vez por día hábil mientras siga así, y deja cuando rige un sistema real", () => {
    // Lunes 1 de marzo de 2027; el miércoles 24 es feriado.
    expect(avisos("2027-03-01")).toEqual([
      { motivo: "sin-sistema", sistema: null, venceEl: "2027-02-28", umbralDias: null, restanteDias: -1 },
    ]);
    expect(["05", "06", "07", "08", "23", "24"].map((d) => avisos(`2027-03-${d}`).length)).toEqual([1, 0, 0, 1, 1, 0]);
    expect(avisos("2027-03-10", [simulador(TDP), { ...real, rigeDesde: "2027-03-10" }])).toEqual([]);
    expect(avisos("2027-03-09", [simulador(TDP), { ...real, rigeDesde: "2027-03-10" }])).toHaveLength(1);
  });
});

describe("qué sigue sin resolver", () => {
  it("REQ-STC-002: el instrumento que hay que renovar es el vigente sin continuidad o el último que venció", () => {
    expect(instrumentoSinCubrir([real], "belgrano", "2028-01-10")).toMatchObject({ vencido: false });
    expect(instrumentoSinCubrir([real], "belgrano", "2028-03-17")).toMatchObject({ vencido: true });
    const contigua = { ...real, renovaciones: [licencia("LIC-2", "2028-03-17", "2030-03-20")] };
    expect(instrumentoSinCubrir([contigua], "belgrano", "2028-01-10")).toBeNull();
    // Al vencer la segunda, la pendiente es ella y no la primera.
    expect(instrumentoSinCubrir([contigua], "belgrano", "2030-04-01")?.instrumento.referencia).toBe("LIC-2");
  });

  it("REQ-STC-002: la racha sin sistema empieza con el primer simulador después del último sistema real", () => {
    expect(sinSistemaDesde([], "belgrano", "2027-03-01")).toBe("0001-01-01");
    expect(sinSistemaDesde([simulador("2027-01-01")], "belgrano", "2027-03-01")).toBe("0001-01-01");
    expect(sinSistemaDesde([real], "belgrano", "2027-03-01")).toBeNull();
    const vuelta = [real, simulador("2028-05-01"), simulador("2028-06-01")];
    expect(sinSistemaDesde(vuelta, "belgrano", "2028-07-01")).toBe("2028-05-01");
    expect(sinSistemaDesde(vuelta, "belgrano", "2028-04-30")).toBeNull();
  });
});
