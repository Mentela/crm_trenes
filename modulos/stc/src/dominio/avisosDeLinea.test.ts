// Reglas de los avisos de una línea que no puede operar con su sistema conectado (REQ-STC-002, T1-387): la licencia
// vencida, uno por día hábil, y la línea con el simulador, sin sistema o sin licencia vigente, antes y después de la
// TdP.
import { calendarioAdministrativo } from "@crm/plazos";
import { describe, expect, it } from "vitest";
import { problemaDeLinea, type SistemaParaArranque } from "./arranque.ts";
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
    // No venció, pero la línea responde 503 igual: la avisa la otra regla.
    expect(avisosSinSistema([sinEmpezar], "belgrano", "2027-03-01", el("2028-03-20"))).toEqual([
      expect.objectContaining({ motivo: "instrumento-no-vigente", sistema: sinEmpezar, umbralDias: null }),
    ]);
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

describe("línea con un sistema real sin un instrumento vigente", () => {
  const TDP = "2027-03-01";
  const avisos = (fecha: string, sistemas: SistemaParaArranque[]) =>
    avisosSinSistema(sistemas, "belgrano", TDP, el(fecha));
  // La licencia empieza el miércoles 10 de marzo de 2027, nueve días después de la TdP.
  const sinEmpezar = { ...real, instrumento: licencia("LIC-9", "2027-03-10", "2030-01-01"), rigeDesde: "2027-01-01" };

  it("REQ-STC-002: la licencia que no va a haber empezado el día de la TdP avisa a 30 y 7 días, y cada día hábil hasta que empieza", () => {
    expect(avisos("2027-01-28", [sinEmpezar])).toEqual([]);
    expect(avisos("2027-01-29", [sinEmpezar])).toEqual([
      {
        motivo: "instrumento-no-vigente",
        sistema: sinEmpezar,
        venceEl: "2027-02-28",
        umbralDias: 30,
        restanteDias: 30,
      },
    ]);
    expect(avisos("2027-02-21", [sinEmpezar]).map((a) => a.umbralDias)).toEqual([30, 7]);
    expect(["01", "05", "06", "07", "08", "09", "10"].map((d) => avisos(`2027-03-${d}`, [sinEmpezar]).length)).toEqual([
      1, 1, 0, 0, 1, 1, 0,
    ]);
    // Si va a haber empezado para la TdP, la línea llega cubierta.
    const aTiempo = { ...sinEmpezar, instrumento: licencia("LIC-9", TDP, "2030-01-01") };
    expect(avisos("2027-02-25", [aTiempo])).toEqual([]);
  });

  it("REQ-STC-002: una licencia que vence antes de la TdP ya tiene su aviso, y no suma el de la TdP", () => {
    const vence = (venceEl: string) => ({ ...real, instrumento: licencia("LIC-1", "2026-01-01", venceEl) });
    const rigeAntes = { ...vence("2027-02-10"), rigeDesde: "2026-01-01" };
    expect(avisos("2027-01-29", [rigeAntes])).toEqual([]);
    expect(avisos("2027-02-22", [rigeAntes])).toEqual([]);
    // Tampoco si después sigue una licencia que empieza pasada la TdP: es el mismo vencimiento.
    const nueva = { ...sinEmpezar, rigeDesde: TDP };
    expect(avisos("2027-01-29", [rigeAntes, nueva])).toEqual([]);
    // Ni si la que vence antes de la TdP es una renovación que todavía no empezó: avisa ella, al acercarse.
    const conRenovacion = { ...rigeAntes, renovaciones: [licencia("LIC-2", "2027-02-11", "2027-02-20")] };
    expect(avisos("2027-01-29", [conRenovacion])).toEqual([]);
    // La que vence antes de que su configuración empiece a regir no tiene otro aviso antes de la TdP: sale este.
    expect(avisos("2027-01-29", [vence("2027-02-10")])).toEqual([
      expect.objectContaining({ motivo: "instrumento-no-vigente", umbralDias: 30 }),
    ]);
  });

  it("REQ-STC-002: toda línea que no puede operar desde la TdP tiene exactamente un aviso cada día hábil, sea cual sea el problema", () => {
    const renovacion = licencia("LIC-R", "2027-02-01", "2027-03-12");
    const configuraciones: SistemaParaArranque[] = [
      simulador("2027-01-01"),
      simulador("2027-03-09"),
      sinEmpezar,
      { ...sinEmpezar, rigeDesde: "2027-03-04" },
      { ...real, instrumento: licencia("LIC-V", "2026-01-01", "2027-02-10"), rigeDesde: "2026-01-01" },
      { ...real, instrumento: licencia("LIC-W", "2026-01-01", "2027-03-05"), rigeDesde: "2026-06-01" },
      {
        ...real,
        instrumento: licencia("LIC-X", "2028-01-01", "2029-01-01"),
        renovaciones: [renovacion],
        rigeDesde: "2026-02-01",
      },
      { ...real, instrumento: licencia("LIC-Y", "2028-01-01", "2029-01-01"), rigeDesde: "2027-02-15" },
    ];
    // Todas las líneas con hasta tres de esas configuraciones.
    let lineas: SistemaParaArranque[][] = [[]];
    for (const c of configuraciones) lineas = [...lineas, ...lineas.filter((l) => l.length < 3).map((l) => [...l, c])];
    const dias = Array.from({ length: 24 }, (_, i) => `2027-03-${String(i + 1).padStart(2, "0")}`);
    const calendario = calendarioAdministrativo();
    const vistos = new Set<string>();
    for (const sistemas of lineas) {
      for (const dia of dias) {
        const problema = problemaDeLinea(sistemas, "belgrano", dia);
        if (problema) vistos.add(problema.motivo);
        const emitidos = [
          ...avisos(dia, sistemas),
          ...[avisoDeLicenciaVencida(sistemas, "belgrano", el(dia))].filter((a) => a !== null),
        ];
        const esperados = problema && calendario.esHabil(dia) ? 1 : 0;
        expect(emitidos, `${dia} ${problema?.motivo} ${JSON.stringify(sistemas)}`).toHaveLength(esperados);
      }
    }
    expect([...vistos].sort()).toEqual([
      "instrumento-no-vigente",
      "instrumento-vencido",
      "renovacion-en-otra-configuracion",
      "simulador",
      "sin-sistema",
    ]);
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

  it("REQ-STC-002: cargar un sistema real cuya licencia no empezó no corta la racha; la corta el día que empieza", () => {
    const sinEmpezar = { ...real, instrumento: licencia("LIC-9", "2027-03-10", "2027-05-31"), rigeDesde: "2027-03-04" };
    expect(sinSistemaDesde([sinEmpezar], "belgrano", "2027-03-09")).toBe("0001-01-01");
    expect(sinSistemaDesde([sinEmpezar], "belgrano", "2027-03-10")).toBeNull();
    expect(sinSistemaDesde([sinEmpezar, simulador("2027-04-01")], "belgrano", "2027-04-05")).toBe("2027-04-01");
  });

  it("REQ-STC-002: un contrato cargado sin plazo (9999-12-31) que todavía no empezó no rompe la cuenta", () => {
    const sinPlazo = {
      ...real,
      instrumento: licencia("LIC-9", "2027-03-10", "9999-12-31"),
      rigeDesde: "2027-03-04",
    };
    expect(sinSistemaDesde([sinPlazo], "belgrano", "2027-03-09")).toBe("0001-01-01");
    expect(sinSistemaDesde([sinPlazo], "belgrano", "2027-03-10")).toBeNull();
  });
});
