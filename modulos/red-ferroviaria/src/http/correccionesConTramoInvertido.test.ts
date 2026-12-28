// Corregir los km de un segmento cuando se invirtió un tramo (T1-517; REQ-RED-003, REQ-RED-008 a REQ-RED-010 y REQ-RED-033),
// por la ruta y con `crm_app`. A otra versión no le llega: se rechaza (422) sin guardar nada, y siguiendo los pasos que dice el
// mensaje cambian solo los días que se corrigen, porque los otros los congela el acta (contrato 5.4.2 y 9.6.7). Los días que
// separó un corrimiento de una misma carga no son otra versión. Interpretación: validar con el asesor. HOY es 2026-06-15.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { HOY } from "./entorno.test-utils.ts";
import {
  ACTO,
  type Capa,
  CORRIGE,
  crearEntornoDeNumeraciones,
  DESDE,
  type EntornoDeNumeraciones,
  motivo,
  SEGMENTOS,
} from "./entornoDeNumeraciones.test-utils.ts";

const FEBRERO = "2026-02-15";
const MARZO = "2026-03-01";
const ABRIL = "2026-04-01";
const VISPERA = "2026-04-30";
const DIA = "2026-05-01";
const JUNIO = "2026-06-01";
const DIAS = [DESDE, FEBRERO, MARZO, ABRIL, VISPERA, DIA, JUNIO, HOY];
const mal = { caso: "mal-cargado", motivo };

type Km = readonly [number, number];
const RAMALES: Record<string, readonly Km[]> = {
  "cruza-tres": [
    [0, 10],
    [10, 20],
    [20, 30],
  ],
  "cruza-al-invertido": [
    [1, 10],
    [10, 20],
  ],
  "mudado-e-invertido": [
    [3, 12],
    [12, 22],
  ],
  "pasos-enteros": [[1, 10]],
  "con-valor": [[10, 20]],
  "entero-hasta": [[10, 20]],
  "entero-desde": [[10, 20]],
  "entero-con-cambio": [[10, 20]],
  "entero-con-valor": [[10, 20]],
  "dos-inversiones": [[10, 20]],
  "no-alcanza-a-ninguna": [[10, 20]],
  "carga-despues-de-invertir": [[10, 20]],
  "una-sola-version": [
    [1, 8],
    [8, 18],
  ],
};

let e: EntornoDeNumeraciones;
beforeAll(async () => {
  e = await crearEntornoDeNumeraciones(RAMALES);
});
afterAll(() => e?.cerrar());

const km = async (ramal: string, dia: string, capa: Capa = "velocidad") =>
  (await e.dice(ramal, capa, dia)).map(([a, b]) => [a, b]);
/** Los km de cada día, de menor a mayor. */
const todos = async (ramal: string, capa: Capa = "velocidad") =>
  Object.fromEntries(await Promise.all(DIAS.map(async (d) => [d, await km(ramal, d, capa)])));
/** Lo que tiene que quedar: `van` desde ese día hasta el otro, y los demás días como estaban. */
const soloCambian = (antes: Record<string, unknown>, cambian: Record<string, Km>) => ({
  ...antes,
  ...Object.fromEntries(Object.entries(cambian).map(([dia, van]) => [dia, [van]])),
});

/** Un segmento desde enero, y un «cambio» de sus km desde `dia`. */
async function cargar(ramal: string, enero: Km, dia: string, despues: Km, capa: Capa = "velocidad") {
  const s = await e.escribir(SEGMENTOS, e.alta(ramal, capa, enero));
  const [kmDesde, kmHasta] = despues;
  const cambio = { caso: "cambio", vigenteDesde: dia, kmDesde, kmHasta, motivo, ...ACTO };
  await e.escribir(CORRIGE, { versionId: s.versionId, ...cambio });
}
const corregir = async (ramal: string, dia: string, pedido: object) =>
  e.escribir(CORRIGE, { versionId: await e.versionDel(ramal, "velocidad", dia), ...mal, ...pedido, ...ACTO });
/** El extremo que ese día está en `era`, a otro km: después de invertir, `kmDesde` puede ser el mayor. */
async function elExtremo(ramal: string, dia: string, era: number, va: number) {
  const [s] = await e.segmentos(ramal, dia, "velocidad");
  if (s?.kmDesde !== era && s?.kmHasta !== era) throw new Error(`En ${ramal} nada termina en el ${era} el ${dia}`);
  return { [s.kmDesde === era ? "kmDesde" : "kmHasta"]: va };
}

describe("si le llegaría a otra versión y se invirtió un tramo en el medio", () => {
  it.each([["velocidad"], ["clase"]] as const)(
    "REQ-RED-009 y REQ-RED-010: con tres tramos y el del medio invertido (%s), 422, y siguiendo los pasos cambia solo la versión que se corrige",
    async (capa) => {
      const r = "cruza-tres";
      await cargar(r, [2, 30], MARZO, [4, 30], capa);
      // El segundo segmento encuentra el tramo ya corrido.
      if (capa === "velocidad") await e.correr(r, 10, [20, 10], DIA);
      const antes = await todos(r, capa);
      const { mensaje } = await e.rechazarYSeguir(r, capa, HOY, { ...mal, kmDesde: 12, kmHasta: 18 });
      expect(mensaje).toContain(`la que rige desde el ${DESDE} hasta el ${MARZO}, del km 2 al 30`);
      const van = { [MARZO]: [12, 18], [ABRIL]: [12, 18], [VISPERA]: [12, 18], [DIA]: [12, 18] } as const;
      expect(await todos(r, capa)).toEqual(soloCambian(antes, { ...van, [JUNIO]: [12, 18], [HOY]: [12, 18] }));
      await e.sinNadaSuelto(r);
    },
  );

  it("REQ-RED-009 y REQ-RED-010: si la que se corrige llega al tramo invertido y la otra es ese tramo, 422, y siguiendo los pasos la otra no cambia", async () => {
    const r = "cruza-al-invertido";
    await cargar(r, [10, 20], ABRIL, [3, 10]);
    await e.correr(r, 10, [20, 10], MARZO);
    const antes = await todos(r);
    await e.rechazarYSeguir(r, "velocidad", HOY, { ...mal, kmHasta: 13 });
    const van = { [ABRIL]: [3, 13], [VISPERA]: [3, 13], [DIA]: [3, 13], [JUNIO]: [3, 13], [HOY]: [3, 13] } as const;
    expect(await todos(r)).toEqual(soloCambian(antes, van));
    await e.sinNadaSuelto(r);
  });

  it("REQ-RED-003 y REQ-RED-010: si el tramo se mudó y además se invirtió, tampoco le llega", async () => {
    const r = "mudado-e-invertido";
    await cargar(r, [3, 12], ABRIL, [15, 22]);
    await e.correr(r, 3, [31, 22], ABRIL);
    const antes = await todos(r);
    await e.rechazarYSeguir(r, "velocidad", HOY, { ...mal, kmHasta: 25 });
    const van = { [ABRIL]: [15, 25], [VISPERA]: [15, 25], [DIA]: [15, 25], [JUNIO]: [15, 25] } as const;
    expect(await todos(r)).toEqual(soloCambian(antes, { ...van, [HOY]: [15, 25] }));
    await e.sinNadaSuelto(r);
  });

  it("REQ-RED-008 y REQ-RED-033: los pasos que dice se siguen enteros y ninguno cambia los días que promete cuidar", async () => {
    const r = "pasos-enteros";
    await cargar(r, [4, 10], JUNIO, [4, 1]);
    await e.correr(r, 1, [10, 1], ABRIL);
    const antes = await todos(r);
    expect(antes[HOY]).toEqual([[7, 10]]);
    const { mensaje } = await e.rechazarYSeguir(r, "velocidad", HOY, { ...mal, kmDesde: 1, kmHasta: 4 });
    expect(mensaje).toContain("«cambio»");
    expect(await todos(r)).toEqual(soloCambian(antes, { [JUNIO]: [1, 4], [HOY]: [1, 4] }));
    await e.sinNadaSuelto(r);
  });
});

it("REQ-RED-009: si el pedido trae también el valor, los pasos son solo de los km y lo dicen", async () => {
  const r = "con-valor";
  await cargar(r, [10, 20], ABRIL, [12, 20]);
  await e.correr(r, 10, [20, 10], DIA);
  const antes = await todos(r);
  // El 10 de hoy es el 20 de antes, donde terminaba también la de enero.
  const pedido = { ...mal, ...(await elExtremo(r, HOY, 10, 11)), valor: { kmPorHora: 20 } };
  const { mensaje } = await e.rechazarYSeguir(r, "velocidad", HOY, pedido);
  expect(mensaje).toContain("Los pasos son solo de los km: la vía y el valor se corrigen aparte");
  const van = { [ABRIL]: [12, 19], [VISPERA]: [12, 19], [DIA]: [11, 18], [JUNIO]: [11, 18], [HOY]: [11, 18] } as const;
  expect(await todos(r)).toEqual(soloCambian(antes, van));
  await corregir(r, HOY, { valor: { kmPorHora: 20 } });
  expect((await e.dice(r, "velocidad", HOY, "kmPorHora")).map(([, , v]) => v)).toEqual([20]);
});

describe("los días que separó un corrimiento de una misma carga", () => {
  it.each([
    // El 20 de hoy es el 10 de antes.
    ["entero-hasta", { kmHasta: 18 }, [12, 20], [10, 18], [18, 17], [13, 20], [10, 17]],
    ["entero-desde", { kmDesde: 12 }, [10, 18], [12, 20], [12, 13], [10, 17], [13, 20]],
  ] as const)(
    "REQ-RED-003 y REQ-RED-010: %s, un segmento de tramo entero se corrige en sus dos registros, y una segunda corrección también",
    async (r, primera, antes, despues, segunda, antes2, despues2) => {
      await e.escribir(SEGMENTOS, e.alta(r, "velocidad", [10, 20]));
      await e.correr(r, 10, [20, 10], DIA);
      await corregir(r, HOY, primera);
      for (const dia of [DESDE, VISPERA]) expect(await km(r, dia), dia).toEqual([antes]);
      for (const dia of [DIA, HOY]) expect(await km(r, dia), dia).toEqual([despues]);
      const corregido = await corregir(r, HOY, await elExtremo(r, HOY, segunda[0], segunda[1]));
      for (const dia of [DESDE, VISPERA]) expect(await km(r, dia), dia).toEqual([antes2]);
      for (const dia of [DIA, HOY]) expect(await km(r, dia), dia).toEqual([despues2]);
      expect(corregido.kmPorNumeracion).toMatchObject([
        { vigenteDesde: DESDE, vigenteHasta: DIA },
        { vigenteDesde: DIA, vigenteHasta: null },
      ]);
      await e.sinNadaSuelto(r);
    },
  );

  it.each([
    ["entero-con-cambio", [10, 11], [11, 18]],
    ["entero-con-valor", null, [10, 18]],
  ] as const)(
    "REQ-RED-003 y REQ-RED-010: %s, si después se cambió uno solo ya son dos versiones, y 422 sin cambiar ningún día",
    async (r, cambio, desdeJunio) => {
      await e.escribir(SEGMENTOS, e.alta(r, "velocidad", [10, 20]));
      await e.correr(r, 10, [20, 10], DIA);
      await corregir(r, HOY, { kmHasta: 18 });
      const suyo = cambio ? await elExtremo(r, HOY, cambio[0], cambio[1]) : { valor: { kmPorHora: 25 } };
      await corregir(r, HOY, { caso: "cambio", vigenteDesde: DIA, ...suyo });
      const pedido = await elExtremo(r, HOY, 18, 17);
      const antes = await todos(r);
      expect(antes[HOY]).toEqual([desdeJunio]);
      expect(antes[VISPERA]).toEqual([[12, 20]]);
      const asentados = await e.asentados();
      const versionId = await e.versionDel(r, "velocidad", HOY);
      const { errores } = await e.rechazar(422, CORRIGE, { versionId, ...mal, ...pedido, ...ACTO });
      expect(errores[0].mensaje).toContain(`la que rige desde el ${DESDE} hasta el ${DIA}, del km 12 al 20`);
      expect(await todos(r)).toEqual(antes);
      expect(await e.asentados()).toEqual(asentados);
      // Y se puede seguir hasta guardar, sin cambiar los días de antes.
      await e.rechazarYSeguir(r, "velocidad", HOY, { ...mal, ...pedido });
      const van = [desdeJunio[0], 17] as const;
      expect(await todos(r)).toEqual(soloCambian(antes, { [DIA]: van, [JUNIO]: van, [HOY]: van }));
    },
  );

  it("REQ-RED-003: con dos inversiones seguidas, es la misma mientras nadie corrija uno solo de los tres registros", async () => {
    const r = "dos-inversiones";
    await e.escribir(SEGMENTOS, e.alta(r, "velocidad", [10, 20]));
    await e.correr(r, 10, [20, 10], MARZO);
    await e.correr(r, 10, [10, 20], DIA);
    await corregir(r, HOY, { kmHasta: 18 });
    expect([await km(r, FEBRERO), await km(r, VISPERA), await km(r, HOY)]).toEqual([
      [[10, 18]],
      [[12, 20]],
      [[10, 18]],
    ]);
    await corregir(r, HOY, { caso: "cambio", vigenteDesde: DIA, kmHasta: 17 });
    const antes = await todos(r);
    const { mensaje } = await e.rechazarYSeguir(r, "velocidad", FEBRERO, { ...mal, kmDesde: 11 });
    expect(mensaje).toContain(`la que rige desde el ${DIA}, del km 10 al 17`);
    // Los dos primeros siguen siendo la misma: del 11 al 18, y del 12 al 19 con el tramo invertido.
    const van = { [DESDE]: [11, 18], [FEBRERO]: [11, 18], [MARZO]: [12, 19], [ABRIL]: [12, 19] } as const;
    expect(await todos(r)).toEqual(soloCambian(antes, { ...van, [VISPERA]: [12, 19] }));
    await e.sinNadaSuelto(r);
  });

  it("REQ-RED-003: si se cargó después de invertir el tramo, pero desde antes, también es una sola", async () => {
    const r = "carga-despues-de-invertir";
    await e.correr(r, 10, [20, 10], DIA);
    await e.escribir(SEGMENTOS, e.alta(r, "velocidad", [10, 15]));
    expect([await km(r, VISPERA), await km(r, HOY)]).toEqual([[[10, 15]], [[15, 20]]]);
    await corregir(r, HOY, await elExtremo(r, HOY, 15, 16));
    expect([await km(r, VISPERA), await km(r, HOY)]).toEqual([[[10, 14]], [[16, 20]]]);
  });
});

it("REQ-RED-010: con el tramo invertido, corregir un extremo que ninguna otra comparte se guarda de una vez", async () => {
  const r = "no-alcanza-a-ninguna";
  await cargar(r, [12, 18], ABRIL, [12, 16]);
  await e.correr(r, 10, [20, 10], DIA);
  const antes = await todos(r);
  // El 14 de hoy es el 16 de antes: la de enero terminaba en el 18.
  await corregir(r, HOY, await elExtremo(r, HOY, 14, 15));
  const van = { [ABRIL]: [12, 15], [VISPERA]: [12, 15], [DIA]: [15, 18], [JUNIO]: [15, 18], [HOY]: [15, 18] } as const;
  expect(await todos(r)).toEqual(soloCambian(antes, van));
  await e.sinNadaSuelto(r);
});

it("REQ-RED-008: si con una sola versión los km no se pueden leer, dice desde qué día y no habla de otras versiones", async () => {
  const r = "una-sola-version";
  await e.escribir(SEGMENTOS, e.alta(r, "velocidad", [1, 12]));
  await e.correr(r, 1, [8, 1], ABRIL);
  const antes = await e.asentados();
  const pedido = { versionId: await e.versionDel(r, "velocidad", HOY), caso: "cambio", vigenteDesde: DIA, kmDesde: 2 };
  const { errores } = await e.rechazar(422, CORRIGE, { ...pedido, motivo, ...ACTO });
  expect(errores[0].mensaje).toContain(ABRIL);
  expect(errores[0].mensaje).not.toMatch(/versiones|de antes y de después/);
  expect(await e.asentados()).toEqual(antes);
});
