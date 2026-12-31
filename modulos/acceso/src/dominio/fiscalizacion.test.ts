import { describe, expect, it } from "vitest";
import {
  type AptitudRegistrada,
  CONDICIONES_DEL_OPERADOR,
  type EvidenciaEvaluada,
  estaPorVencer,
  evaluarOperador,
  loQueVencio,
  motivoDe,
  siguienteAptitud,
  situacionDe,
} from "./fiscalizacion.ts";
import {
  errorDeDiametro,
  errorDeTara,
  evaluarUnidad,
  formacionApta,
  leerCompatibilidadDeStc,
} from "./materialRodante.ts";

const HOY = "2027-06-10";
const evidencia = (cambios: Partial<EvidenciaEvaluada> = {}): EvidenciaEvaluada => ({
  id: "evi_1",
  condicion: "inscripcion-rnof",
  estado: "aceptada",
  venceEl: "2027-12-31",
  presentadaEn: new Date("2027-01-10T12:00:00Z"),
  revocadaEn: null,
  ...cambios,
});
const revocada = (en: string) => evidencia({ id: "evi_r", estado: "revocada", revocadaEn: new Date(en) });
const todas = () => Object.keys(CONDICIONES_DEL_OPERADOR).map((condicion) => evidencia({ condicion }));

describe("situación de una condición", () => {
  it.each([
    ["sin nada", [], "sin-evidencia"],
    ["vigente", [evidencia()], null],
    ["el último día", [evidencia({ venceEl: HOY })], null],
    ["vencida ayer", [evidencia({ venceEl: "2027-06-09" })], "vencida"],
    ["que no vence", [evidencia({ venceEl: null })], null],
    ["vencida y otra vigente", [evidencia({ venceEl: "2027-06-09" }), evidencia({ id: "evi_2" })], null],
    ["revocada", [revocada("2027-02-01T00:00:00Z")], "revocada"],
    ["otra anterior a la revocación", [evidencia(), revocada("2027-02-01T00:00:00Z")], "revocada"],
    ["presentada en el mismo instante", [evidencia(), revocada("2027-01-10T12:00:00Z")], "revocada"],
    ["presentada después de la revocación", [evidencia(), revocada("2027-01-10T11:59:59Z")], null],
  ] as const)("REQ-ACC-020: %s", (_que, evidencias, causa) => {
    expect(situacionDe(evidencias, HOY).causa).toBe(causa);
  });

  it("REQ-ACC-020: avisa desde 30 días antes y hasta el último día", () => {
    expect(["2027-06-09", HOY, "2027-07-10", "2027-07-11", null].map((dia) => estaPorVencer(dia, HOY))).toEqual([
      false,
      true,
      true,
      false,
      false,
    ]);
  });
});

describe("aptitud del operador", () => {
  it("REQ-ACC-020: hacen falta las seis condiciones, y con que falte una no es apto", () => {
    expect(evaluarOperador({ altaConfirmada: true, evidencias: todas() }, [], HOY)).toMatchObject({
      apto: true,
      faltas: [],
    });
    for (const condicion of Object.keys(CONDICIONES_DEL_OPERADOR)) {
      const evidencias = todas().filter((e) => e.condicion !== condicion);
      const evaluada = evaluarOperador({ altaConfirmada: true, evidencias }, [], HOY);
      expect(evaluada).toMatchObject({ apto: false, faltas: [{ condicion, causa: "sin-evidencia" }] });
      expect(motivoDe(evaluada.faltas)).toBe(`${condicion}: sin-evidencia`);
    }
  });

  it("REQ-ACC-020: una acreditación agregada cuenta desde su fecha", () => {
    const con = (exigibleDesde: string) =>
      evaluarOperador(
        { altaConfirmada: true, evidencias: todas() },
        [{ codigo: "otra", descripcion: "O", exigibleDesde }],
        HOY,
      );
    expect(con("2027-06-11").apto).toBe(true);
    expect(con(HOY).faltas).toEqual([{ condicion: "otra", causa: "sin-evidencia" }]);
  });
});

describe("lo que venció desde lo último registrado", () => {
  const registrada = (cambios: Partial<AptitudRegistrada> = {}): AptitudRegistrada => ({
    numero: 4,
    apto: true,
    desde: new Date("2027-01-10T12:00:00Z"),
    detectadaEn: new Date("2027-01-10T12:00:00Z"),
    faltas: [],
    ...cambios,
  });
  const con = (vencimientos: Record<string, string>) => ({
    altaConfirmada: true,
    evidencias: todas().map((e) => ({ ...e, venceEl: vencimientos[e.condicion] ?? "2028-12-31" })),
  });
  const ahora = new Date("2027-06-10T12:00:00Z");

  it("REQ-ACC-020: recorre los días en orden: `desde` queda en el primero, y da lo mismo detectarlos juntos o por separado", () => {
    const operador = con({ "material-rodante": "2027-03-05", "inscripcion-rnof": "2027-02-01" });
    const juntos = loQueVencio(registrada(), operador, [], ahora);
    const desde = new Date("2027-02-02T03:00:00Z");
    expect(juntos.map((a) => [a.numero, a.apto, a.desde, a.faltas.length])).toEqual([
      [5, false, desde, 1],
      [6, false, desde, 2],
    ]);
    const [primera] = loQueVencio(registrada(), operador, [], new Date("2027-02-02T03:05:00Z"));
    if (!primera) throw new Error("sin cambios");
    const [segunda, ...mas] = loQueVencio(primera, operador, [], ahora);
    expect(mas).toEqual([]);
    expect(segunda).toEqual(juntos[1]);
    expect(loQueVencio(segunda ?? null, operador, [], ahora)).toEqual([]);
  });

  it("REQ-ACC-020: sin nada vencido, con una que la reemplaza o sin nada registrado no hay cambios", () => {
    expect(loQueVencio(registrada(), con({}), [], ahora)).toEqual([]);
    const operador = con({ "material-rodante": "2027-03-05" });
    const reemplazo = evidencia({ id: "evi_2", condicion: "material-rodante" });
    const renovado = { ...operador, evidencias: [...operador.evidencias, reemplazo] };
    expect(loQueVencio(registrada(), renovado, [], ahora)).toEqual([]);
    expect(loQueVencio(null, operador, [], ahora)).toEqual([]);
  });

  it("REQ-ACC-020: con el reloj atrasado, `desde` no retrocede y la detección no queda antes", () => {
    const noApto = { apto: false, faltas: [{ condicion: "otra", causa: "vencida" as const }], condiciones: [] };
    const antes = new Date("2027-01-10T11:59:58Z");
    expect(siguienteAptitud(registrada(), noApto, antes, antes)).toMatchObject({
      desde: registrada().desde,
      detectadaEn: registrada().desde,
    });
  });
});

describe("material rodante", () => {
  const enRegla = {
    evidencias: ["habilitacion", "certificacion-tecnica", "equipo-compatible"].map((condicion) =>
      evidencia({ condicion }),
    ),
    stc: null,
    diametroMm: 850,
    minimoMm: 850,
  };

  it("REQ-ACC-021: lo que informa STC manda sobre lo cargado a mano, en los dos sentidos", () => {
    const en = new Date("2027-05-01T12:00:00Z");
    const sinEquipo = { ...enRegla, evidencias: enRegla.evidencias.slice(0, 2) };
    expect(evaluarUnidad(enRegla, HOY).faltas).toEqual([]);
    expect(evaluarUnidad(sinEquipo, HOY).faltas).toEqual([{ condicion: "equipo-compatible", causa: "sin-evidencia" }]);
    expect(evaluarUnidad({ ...sinEquipo, stc: { compatible: true, en } }, HOY).faltas).toEqual([]);
    expect(evaluarUnidad({ ...enRegla, stc: { compatible: false, en } }, HOY).faltas).toEqual([
      { condicion: "equipo-compatible", causa: "incompatible" },
    ]);
  });

  it("REQ-ACC-021: una formación vacía no es apta, y una unidad con una falta alcanza para que no lo sea", () => {
    expect(formacionApta([])).toBe(false);
    expect(formacionApta([{ faltas: [] }, { faltas: [{ condicion: "rueda", causa: "bajo-el-minimo" }] }])).toBe(false);
    expect(formacionApta([{ faltas: [] }])).toBe(true);
  });

  it("REQ-ACC-021: los límites de cada número son los de su columna", () => {
    expect([1, 2_147_483_647].flatMap(errorDeTara)).toEqual([]);
    expect([0.1, 850.5, 1000.1, 9999.9].flatMap((mm) => errorDeDiametro(mm, "x"))).toEqual([]);
    expect([Number.NaN, 0.01, 9999.95].map((mm) => errorDeDiametro(mm, "x").length)).toEqual([1, 1, 1]);
    expect([Number.NaN, 0.5].map((kg) => errorDeTara(kg).length)).toEqual([1, 1]);
  });

  it("REQ-ACC-021: una verificación sin zona horaria no se puede leer", () => {
    const datos = { operador: "a", locomotora: "l", identificador: "i", version: "1", compatible: true };
    expect(leerCompatibilidadDeStc({ ...datos, ultimaVerificacion: "2027-01-01T10:00:00" })).toEqual({
      invalidos: ["ultimaVerificacion"],
    });
  });
});
