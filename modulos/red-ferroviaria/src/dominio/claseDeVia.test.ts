import { ErrorDeDominio } from "@crm/nucleo";
import { describe, expect, it } from "vitest";
import type { ValorDeClase } from "./capas.ts";
import {
  brechaDeClasePorLinea,
  claseMeta,
  estadoDeLaClase,
  type ObraComprometida,
  plazoParaLaClaseExigida,
  validarCambioDeClase,
} from "./claseDeVia.ts";

function errorDe(fn: () => unknown) {
  try {
    fn();
  } catch (error) {
    if (error instanceof ErrorDeDominio) return error;
    throw error;
  }
  throw new Error("se esperaba un ErrorDeDominio");
}

const TDP = "2026-07-01";

const segmento = (
  valor: Partial<ValorDeClase>,
  cambios: Partial<{ ramal: string; kmDesde: number; kmHasta: number; linea: string }> = {},
) => ({
  segmentoId: "1",
  linea: "belgrano",
  ramal: "c",
  via: "unica" as const,
  kmDesde: 0,
  kmHasta: 10,
  valor: { recibida: "II", actual: "III", exigida: "IV", ...valor } as ValorDeClase,
  ...cambios,
});

const obra = (cambios: Partial<ObraComprometida> = {}): ObraComprometida => ({
  obra: "LGB 5",
  tipo: "OO",
  ramal: "c",
  kmDesde: 5,
  kmHasta: 50,
  comprometidaDesde: "2026-07-01",
  habilitadaEl: null,
  ...cambios,
});

describe("plazoParaLaClaseExigida", () => {
  it("REQ-RED-009: la clase exigida se alcanza a los 2 años de la TdP", () => {
    expect(plazoParaLaClaseExigida("2026-07-01")).toBe("2028-07-01");
    // Un 29 de febrero vence el 1 de marzo (el día siguiente al 28 de febrero de un año no bisiesto).
    expect(plazoParaLaClaseExigida("2028-02-29")).toBe("2030-03-01");
  });
});

describe("claseMeta", () => {
  it("REQ-RED-009: antes de la TdP + 2 años la meta es la clase recibida; desde ese día, la exigida", () => {
    expect(claseMeta(segmento({}), { fecha: "2028-06-30", tomaDePosesion: TDP })).toEqual({
      meta: "II",
      criterio: "recibida-hasta-el-plazo",
      obra: null,
    });
    expect(claseMeta(segmento({}), { fecha: "2028-07-01", tomaDePosesion: TDP })).toEqual({
      meta: "IV",
      criterio: "exigida",
      obra: null,
    });
  });

  it("REQ-RED-009: con una OO u OP comprometida sin habilitar en el segmento la meta sigue siendo la recibida", () => {
    const opciones = { fecha: "2029-01-01", tomaDePosesion: TDP, obras: [obra()] };
    expect(claseMeta(segmento({}), opciones)).toEqual({
      meta: "II",
      criterio: "recibida-por-obra-pendiente",
      obra: "LGB 5",
    });
    // Habilitada antes de la fecha: rige la exigida.
    expect(claseMeta(segmento({}), { ...opciones, obras: [obra({ habilitadaEl: "2028-12-01" })] }).criterio).toBe(
      "exigida",
    );
    // En otros km, en otro ramal o comprometida después: no cuenta.
    for (const otra of [
      obra({ kmDesde: 10, kmHasta: 20 }),
      obra({ ramal: "cc" }),
      obra({ comprometidaDesde: "2029-06-01" }),
    ]) {
      expect(claseMeta(segmento({}), { ...opciones, obras: [otra] }).criterio).toBe("exigida");
    }
  });

  it("REQ-RED-009: sin la clase que toca, la meta queda sin dato", () => {
    expect(claseMeta(segmento({ recibida: null }), { fecha: "2027-01-01", tomaDePosesion: TDP }).meta).toBeNull();
    expect(claseMeta(segmento({ exigida: null }), { fecha: "2029-01-01", tomaDePosesion: TDP }).meta).toBeNull();
  });
});

describe("estadoDeLaClase", () => {
  it("REQ-RED-009: cumple si la clase actual alcanza la meta (IV es la más exigente); sin actual o sin meta, sin dato", () => {
    const despues = { fecha: "2029-01-01", tomaDePosesion: TDP };
    expect(estadoDeLaClase(segmento({ actual: "IV" }), despues).estado).toBe("cumple");
    expect(estadoDeLaClase(segmento({ actual: "III" }), despues).estado).toBe("no-cumple");
    // La exigida menor que la actual se cumple: llegar a la exigida no es una degradación (9.2.3).
    expect(estadoDeLaClase(segmento({ actual: "III", exigida: "II" }), despues).estado).toBe("cumple");
    // Circunvalar Santa Fe: vía renovada en obra, sin velocidad ni clase actual.
    expect(estadoDeLaClase(segmento({ actual: null }), despues).estado).toBe("sin-dato");
    expect(estadoDeLaClase(segmento({ exigida: null }), despues).estado).toBe("sin-dato");
  });
});

describe("brechaDeClasePorLinea", () => {
  it("REQ-RED-009: la brecha en km por línea; un segmento sin dato no cuenta como cumplido", () => {
    const segmentos = [
      segmento({ actual: "IV" }, { kmDesde: 0, kmHasta: 10 }),
      segmento({ actual: "III" }, { kmDesde: 10, kmHasta: 25.5 }),
      segmento({ actual: null }, { kmDesde: 25.5, kmHasta: 26 }),
      segmento({ actual: "II", exigida: "III" }, { linea: "urquiza", ramal: "uc", kmDesde: 100, kmHasta: 90 }),
    ];
    const brecha = brechaDeClasePorLinea(segmentos, { fecha: "2029-01-01", tomaDePosesion: TDP });
    expect(brecha.map(({ segmentos: _s, ...resto }) => resto)).toEqual([
      { linea: "belgrano", kmCumplidos: 10, kmConBrecha: 15.5, kmSinDato: 0.5 },
      { linea: "urquiza", kmCumplidos: 0, kmConBrecha: 10, kmSinDato: 0 },
    ]);
    expect(brecha[0]?.segmentos.map((s) => s.estado)).toEqual(["cumple", "no-cumple", "sin-dato"]);
    expect(brecha[0]?.segmentos[1]).toMatchObject({ meta: "IV", actual: "III", criterio: "exigida", longitud: 15.5 });
  });
});

describe("validarCambioDeClase", () => {
  const anterior: ValorDeClase = { recibida: null, actual: "III", exigida: "IV" };
  const opciones = { autor: "usuario:vyo-1", hoy: "2027-03-10" };

  it("REQ-RED-009: la clase exigida no se edita sin un acto de la AC", () => {
    const error = errorDe(() =>
      validarCambioDeClase(
        anterior,
        { exigida: "III", fundamento: "Corrección", vigenteDesde: "2027-03-10" },
        opciones,
      ),
    );
    expect(error.codigo).toBe("cambio-invalido");
    expect(error.errores?.map((e) => e.campo)).toEqual(["acto", "actoFecha"]);
    expect(
      validarCambioDeClase(
        anterior,
        { exigida: "III", acto: "Resolución AC 12/2027", actoFecha: "2027-03-10" },
        opciones,
      ),
    ).toMatchObject({
      valor: { recibida: null, actual: "III", exigida: "III" },
      cambio: { acto: "Resolución AC 12/2027" },
    });
  });

  it("REQ-RED-009: la recibida y la actual se cambian con acto o fundamento; un cambio que no cambia nada se rechaza", () => {
    expect(
      validarCambioDeClase(
        anterior,
        { recibida: "II", fundamento: "Inventario inicial, acta de TdP", vigenteDesde: "2027-03-10" },
        opciones,
      ),
    ).toMatchObject({ valor: { recibida: "II", actual: "III", exigida: "IV" }, cambio: { acto: null } });
    const nada = errorDe(() =>
      validarCambioDeClase(anterior, { actual: "III", fundamento: "x", vigenteDesde: "2027-03-10" }, opciones),
    );
    expect(nada.errores?.map((e) => e.campo)).toEqual(["clase"]);
    const mala = errorDe(() =>
      validarCambioDeClase(anterior, { actual: "V" as never, fundamento: "x", vigenteDesde: "2027-03-10" }, opciones),
    );
    expect(mala.errores?.map((e) => e.campo)).toEqual(["actual"]);
  });
});
