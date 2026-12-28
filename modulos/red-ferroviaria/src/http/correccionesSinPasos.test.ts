// Lo que indica el 422 de una corrección de km en un ramal corrido (T1-517; REQ-RED-003 y REQ-RED-008 a REQ-RED-010), por la
// ruta y con `crm_app`: los pasos pasan por los mismos controles que el guardado, y si uno no se puede no se indica ninguno.
// Y dos límites de a qué días llega: a una versión con días salteados en el medio no le llega, y a los días anteriores no les
// queda vía que ni tenían ni se pidió (contrato 5.4.2 y 9.6.7). HOY es 2026-06-15.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { HOY } from "./entorno.test-utils.ts";
import {
  ACTO,
  CORRIGE,
  crearEntornoDeNumeraciones,
  DESDE,
  type EntornoDeNumeraciones,
  motivo,
  SEGMENTOS,
} from "./entornoDeNumeraciones.test-utils.ts";

const FEBRERO = "2026-02-01";
const MARZO = "2026-03-01";
const ABRIL = "2026-04-01";
const MAYO = "2026-05-01";
const DIAS = [DESDE, FEBRERO, MARZO, ABRIL, MAYO, HOY];
const mal = { caso: "mal-cargado", motivo, ...ACTO };

type Km = readonly [number, number];
const RAMALES: Record<string, readonly Km[]> = {
  choca: [
    [0, 10],
    [10, 20],
  ],
  "en-el-hueco": [
    [4, 10],
    [11, 17],
  ],
  "todo-en-el-hueco": [
    [0, 7],
    [9, 18],
  ],
  salteada: [
    [0, 10],
    [10, 20],
  ],
  pegada: [
    [0, 10],
    [10, 20],
  ],
  "hueco-en-la-punta": [
    [5, 11],
    [11, 20],
    [20, 26],
  ],
  "sin-hueco-en-lo-pedido": [
    [5, 11],
    [11, 20],
    [20, 26],
  ],
};

let e: EntornoDeNumeraciones;
beforeAll(async () => {
  e = await crearEntornoDeNumeraciones(RAMALES);
});
afterAll(() => e?.cerrar());

const km = async (r: string, dia: string) => (await e.dice(r, "velocidad", dia)).map(([a, b]) => [a, b]);
const todos = async (r: string) => Object.fromEntries(await Promise.all(DIAS.map(async (d) => [d, await km(r, d)])));
const cargar = (r: string, suyos: Km) => e.escribir(SEGMENTOS, e.alta(r, "velocidad", suyos));
const cambio = async (r: string, dia: string, suyos: { kmDesde?: number; kmHasta?: number }) =>
  e.escribir(CORRIGE, {
    versionId: await e.versionDel(r, "velocidad", dia),
    ...{ caso: "cambio", vigenteDesde: dia, motivo, ...ACTO, ...suyos },
  });

/** El 422 no guarda nada, dice qué versión lo impide y no indica ningún paso ni probar de nuevo. */
async function rechazarSinPasos(r: string, versionId: string, pedido: object): Promise<string> {
  const [antes, asentados] = [await todos(r), await e.asentados()];
  const { errores } = await e.rechazar(422, CORRIGE, { versionId, ...mal, ...pedido });
  expect(await todos(r)).toEqual(antes);
  expect(await e.asentados()).toEqual(asentados);
  const mensaje: string = errores[0].mensaje;
  expect(mensaje).toContain("No se guardó nada");
  expect(mensaje).toContain("no encontró pasos seguros");
  expect(mensaje).not.toMatch(/ pasos?: |va como|«cambio»|«mal-cargado»|esta misma corrección|se corrigen después/);
  return mensaje;
}

describe("los pasos que indica el 422 pasan por los controles del guardado", () => {
  it("REQ-RED-008: si el segmento quedaría encima de otro de la capa, no indica pasos y dice cuál es", async () => {
    const r = "choca";
    await cargar(r, [5, 15]);
    // Al correr el segundo tramo el segmento se parte: queda otro en la otra mitad.
    await e.correr(r, 10, [20, 10], MAYO);
    const primero = await e.en(r, "velocidad", 7, MARZO);
    await e.escribir(CORRIGE, {
      versionId: primero.versionId,
      ...{ caso: "cambio", vigenteDesde: MARZO, kmDesde: 6, motivo, ...ACTO },
    });
    await e.correr(r, 0, [10, 0], ABRIL);
    const enero = await e.en(r, "velocidad", 7, DESDE);
    const otro = await e.en(r, "velocidad", 12, DESDE);
    const mensaje = await rechazarSinPasos(r, enero.versionId, { kmHasta: 12 });
    expect(mensaje).toContain(`la que rige desde el ${MARZO}, del km 6 al 10`);
    expect(mensaje).toContain(`ya tienen el segmento ${otro.segmentoId} `);
  });

  it("REQ-RED-003 y REQ-RED-008: ningún km de paso cae en un hueco entre tramos", async () => {
    const r = "en-el-hueco";
    await cargar(r, [4, 10]);
    await cambio(r, FEBRERO, { kmDesde: 17 });
    await e.correr(r, 11, [17, 11], ABRIL);
    const antes = await todos(r);
    expect(antes[FEBRERO]).toEqual([[10, 17]]);
    await e.rechazarYSeguir(r, "velocidad", DESDE, { ...mal, kmHasta: 8 });
    expect(await todos(r)).toEqual({ ...antes, [DESDE]: [[4, 8]] });
  });

  it("REQ-RED-003 y REQ-RED-008: si por el hueco no hay ningún km de paso, no indica pasos", async () => {
    const r = "todo-en-el-hueco";
    await cargar(r, [0, 7]);
    await cambio(r, MARZO, { kmDesde: 9 });
    await e.correr(r, 9, [18, 9], MAYO);
    // La de marzo va del 7 al 9, que es el hueco: más corta no tiene ningún km en un tramo.
    const enero = await e.versionDel(r, "velocidad", DESDE);
    const mensaje = await rechazarSinPasos(r, enero, { kmDesde: 13, kmHasta: 0 });
    expect(mensaje).toContain(`la que rige desde el ${MARZO}, del km 9 al 7`);
  });
});

describe("a qué versiones les llega", () => {
  it("REQ-RED-008 y REQ-RED-010: si entre las dos hay días sin el segmento, no le llega y se guarda", async () => {
    const r = "salteada";
    await cargar(r, [2, 10]);
    await cambio(r, FEBRERO, { kmDesde: 13, kmHasta: 15 });
    await cambio(r, ABRIL, { kmDesde: 4, kmHasta: 12 });
    // Se parte en el km 10, y la primera parte no rige en febrero ni en marzo.
    await e.correr(r, 0, [10, 0], MAYO);
    const antes = await todos(r);
    expect([antes[DESDE], antes[MARZO]]).toEqual([[[2, 10]], [[13, 15]]]);
    const enero = await e.versionDel(r, "velocidad", DESDE);
    await e.escribir(CORRIGE, { versionId: enero, ...mal, kmHasta: 8 });
    expect(await todos(r)).toEqual({ ...antes, [DESDE]: [[2, 8]] });
    await e.sinNadaSuelto(r);
  });

  it("REQ-RED-008 y REQ-RED-010: si están pegadas, sigue rechazando", async () => {
    const r = "pegada";
    await cargar(r, [2, 10]);
    await cambio(r, ABRIL, { kmDesde: 4 });
    await e.correr(r, 0, [10, 0], MAYO);
    const antes = await todos(r);
    const { mensaje } = await e.rechazarYSeguir(r, "velocidad", DESDE, { ...mal, kmHasta: 8 });
    expect(mensaje).toContain(`la que rige desde el ${ABRIL}, del km 4 al 10`);
    const van = { [DESDE]: [[2, 8]], [FEBRERO]: [[2, 8]], [MARZO]: [[2, 8]] };
    expect(await todos(r)).toEqual({ ...antes, ...van });
    await e.sinNadaSuelto(r);
  });
});

describe("con un hueco en la punta de lo que se pide", () => {
  it("REQ-RED-003 y REQ-RED-010: si los días anteriores quedarían con vía que ni tenían ni se pidió, 422", async () => {
    const r = "hueco-en-la-punta";
    await cargar(r, [20, 23]);
    await e.correr(r, 20, [26, 32], ABRIL);
    expect(await km(r, HOY)).toEqual([[26, 29]]);
    // Hoy, del 20 al 26 no hay vía; hasta marzo era el tramo que se corrió, y el pedido no lo nombra.
    const mensaje = await rechazarSinPasos(r, await e.versionDel(r, "velocidad", HOY), { kmHasta: 11 });
    expect(mensaje).toContain(`los días desde el ${DESDE}`);
    expect(mensaje).toContain("del 23 al 26");
  });

  it("REQ-RED-003 y REQ-RED-010: si lo pedido empieza donde hay vía, se guarda en los dos lados", async () => {
    const r = "sin-hueco-en-lo-pedido";
    await cargar(r, [20, 23]);
    await e.correr(r, 20, [26, 32], ABRIL);
    const versionId = await e.versionDel(r, "velocidad", HOY);
    await e.escribir(CORRIGE, { versionId, ...mal, kmDesde: 20, kmHasta: 11 });
    for (const dia of DIAS) expect(await km(r, dia), dia).toEqual([[11, 20]]);
    await e.sinNadaSuelto(r);
  });
});
