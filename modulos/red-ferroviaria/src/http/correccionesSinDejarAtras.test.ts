// Ninguna corrección cambia o deja atrás otra versión sin avisar, y lo que se publica es lo que quedó guardado (T1-556;
// REQ-RED-010 y REQ-RED-033), por la ruta y con `crm_app`. Los días de las otras versiones son los que congela el acta
// (contrato 5.4.2 y 9.6.7; anexo IV 5.2). HOY es 2026-06-15.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { SegmentoPublico } from "../aplicacion/capasDelInventario.ts";
import type { DatoDeSegmentoCorregido } from "../dominio/correccionDeCapas.ts";
import { HOY } from "./entorno.test-utils.ts";
import {
  ACTO,
  type Capa,
  CORRIGE,
  crearEntornoDeNumeraciones,
  DESDE,
  type EntornoDeNumeraciones,
  motivo,
  PARTE,
  SEGMENTOS,
  VALORES,
} from "./entornoDeNumeraciones.test-utils.ts";

const VISPERA = "2026-04-30";
const MAYO = "2026-05-01";
const JUNIO = "2026-06-01";
const DIAS = [
  ...[DESDE, "2026-01-05", "2026-04-01", "2026-04-20", VISPERA, MAYO],
  ...["2026-05-05", "2026-05-10", "2026-05-15", JUNIO, "2026-06-05", HOY],
];
const mal = { caso: "mal-cargado" };
const DOS = [
  [10, 20],
  [20, 30],
] as const;

const SIETES = [
  [1, 7],
  [7, 14],
] as const;
const VECINOS = [
  [0, 10],
  [10, 20],
] as const;
const TRES = [
  [0, 10],
  [10, 20],
  [20, 30],
] as const;
const DOS_TRAMOS_DE_DIEZ = [
  [0, 10],
  [10, 20],
] as const;
const CINCO = [...TRES, [30, 40], [40, 50]] as const;
const CON_HUECO = [
  [0, 10],
  [12, 20],
] as const;

/** Lo que cambia el «cambio» de marzo en un segmento que después se parte en tres. */
const EN_TRES = [
  { r: "en-tres-velocidad", capa: "velocidad", valor: { kmPorHora: 40 } },
  { r: "en-tres-carga", capa: "carga-por-eje", valor: { toneladas: 22 } },
  { r: "en-tres-clase-mejor", capa: "clase", valor: { actual: "III" }, era: { actual: "II" } },
  { r: "en-tres-clase-peor", capa: "clase", valor: { actual: "I" }, era: { actual: "II" } },
  { r: "en-tres-exigida", capa: "clase", valor: { exigida: "IV" }, conActo: true },
] as const;

let e: EntornoDeNumeraciones;
beforeAll(async () => {
  e = await crearEntornoDeNumeraciones({
    "queda-atras": DOS,
    "queda-atras-al-reves": DOS,
    "cambia-de-mas": SIETES,
    "llega-por-otra-numeracion": [
      [3, 11],
      [11, 20],
      [20, 26],
    ],
    "se-juntan-1": [
      [1, 6],
      [6, 15],
      [15, 19],
    ],
    "se-juntan-2": [
      [1, 6],
      [6, 12],
    ],
    "se-juntan-3": [
      [1, 5],
      [5, 10],
    ],
    "se-juntan-en-dos-tramos": [
      [0, 9],
      [9, 14],
    ],
    "invertido-antes-de-las-dos": [
      [1, 9],
      [9, 13],
      [13, 20],
    ],
    "dada-vuelta": [
      [5, 14],
      [14, 18],
    ],
    "sin-suba-velocidad": VECINOS,
    "sin-suba-carga-por-eje": VECINOS,
    "invertidos-el-mismo-dia": DOS,
    "hueco-en-la-punta": CON_HUECO,
    "hueco-partido-en-el-borde": CON_HUECO,
    "la-otra-punta-1": [
      [4, 8],
      [10, 13],
    ],
    "la-otra-punta-2": [
      [1, 9],
      [9, 12],
    ],
    ...Object.fromEntries(EN_TRES.map(({ r }) => [r, TRES])),
    "en-tres-mas-largo": TRES,
    "en-tres-sin-suba": TRES,
    "en-tres-el-del-medio": TRES,
    "en-cinco": CINCO,
    "mismo-numero-otro-punto": DOS_TRAMOS_DE_DIEZ,
    "mismo-numero-mismo-punto": DOS_TRAMOS_DE_DIEZ,
    "va-donde-termina": [[0, 10]],
    "el-mismo-km-al-invertir": DOS_TRAMOS_DE_DIEZ,
    "pasos-de-la-que-sigue": [
      [6, 10],
      [10, 14],
    ],
    "otro-valor-ese-dia": VECINOS,
    "publicado-mal-cargado": [[10, 20]],
    "publicado-cambio": [[10, 20]],
    "orden-despues-de-invertir": [[9, 18]],
    "orden-con-los-mismos-km": VECINOS,
    "orden-si-el-pedido-da-vuelta": VECINOS,
    "orden-al-cruzar-la-inversion": [[10, 20]],
    "orden-si-le-llega-uno-solo": [
      [0, 5],
      [5, 40],
    ],
    "orden-si-la-que-llega-cruza": [
      [1, 8],
      [8, 15],
      [15, 22],
    ],
    "orden-al-seguir-los-pasos": [
      [5, 9],
      [9, 18],
    ],
    "orden-de-las-ya-juntadas": [
      [0, 10],
      [10, 20],
    ],
  });
});
afterAll(() => e?.cerrar());

type Fila = Pick<SegmentoPublico, "kmDesde" | "kmHasta">;
const filaDe = async (ramal: string, capa: Capa, dia: string, segmentoId: string): Promise<Fila | undefined> =>
  (await e.segmentos(ramal, dia, capa)).find((s) => s.segmentoId === segmentoId);
/** Cómo está guardado cada día. */
const filas = async (ramal: string, capa: Capa, segmentoId: string) => {
  const todas: Record<string, Fila | undefined> = {};
  for (const dia of DIAS) todas[dia] = await filaDe(ramal, capa, dia, segmentoId);
  return todas;
};
const suyos = (f: Fila | undefined) => [f?.kmDesde, f?.kmHasta];
const km = async (ramal: string, capa: Capa, dia: string) =>
  (await e.dice(ramal, capa, dia)).map(([desde, hasta]) => [desde, hasta]);

/** Corrige la versión del día y km dados, y compara lo que dicen la respuesta, la auditoría y el evento con lo guardado. */
async function corregir(ramal: string, capa: Capa, [dia, enKm]: readonly [string, number], pedido: object) {
  const { versionId, segmentoId } = await e.en(ramal, capa, enKm, dia);
  const antes = await filas(ramal, capa, segmentoId);
  const respuesta = await e.escribir(CORRIGE, { versionId, motivo, ...ACTO, ...pedido });
  const despues = await filas(ramal, capa, segmentoId);
  const publicados = [
    respuesta,
    (await e.ultimoEvento())?.datos,
    (await e.auditoriaDe(`red-ferroviaria.segmento-de-capa/${segmentoId}`)).at(-1)?.despues,
  ] as { corregidos: DatoDeSegmentoCorregido[]; kmPorNumeracion?: DatoDeSegmentoCorregido[] }[];
  for (const { corregidos, kmPorNumeracion } of publicados) {
    const dicen = kmPorNumeracion ?? corregidos;
    for (const dia of DIAS) {
      for (const campo of ["kmDesde", "kmHasta"] as const) {
        const suyo = dicen.find(
          (c) => c.campo === campo && c.vigenteDesde <= dia && (c.vigenteHasta === null || dia < c.vigenteHasta),
        );
        const [era, queda] = [antes[dia]?.[campo], despues[dia]?.[campo]];
        expect(suyo ? [suyo.anterior, suyo.valor] : [era, era], `${ramal} ${dia} ${campo}`).toEqual([era, queda]);
      }
    }
  }
  return respuesta;
}

/** Que se rechaza (422) sin guardar nada, y qué dice. */
async function rechazar(ramal: string, capa: Capa, [dia, enKm]: readonly [string, number], pedido: object) {
  const { versionId, segmentoId } = await e.en(ramal, capa, enKm, dia);
  const [antes, asentados] = [await filas(ramal, capa, segmentoId), await e.asentados()];
  const { errores } = await e.rechazar(422, CORRIGE, { versionId, motivo, ...ACTO, ...pedido });
  expect(await e.asentados(), ramal).toEqual(asentados);
  expect(await filas(ramal, capa, segmentoId), ramal).toEqual(antes);
  return errores[0].mensaje as string;
}

describe("con una inversión en el medio, ninguna otra versión cambia ni queda atrás", () => {
  async function conLaDeMayo(r: string) {
    await e.escribir(SEGMENTOS, e.alta(r, "velocidad", [20, 30]));
    await e.correr(r, 20, [30, 20], "2026-01-05");
    await corregir(r, "velocidad", [HOY, 25], { caso: "cambio", vigenteDesde: "2026-05-10", kmDesde: 10 });
    expect(await km(r, "velocidad", "2026-05-05")).toEqual([[20, 30]]);
    expect(await km(r, "velocidad", HOY)).toEqual([[10, 30]]);
  }

  it("REQ-RED-010: si la que sigue termina en el punto que se corrige y quedaría como estaba, 422, y dice cuál es", async () => {
    const r = "queda-atras";
    await conLaDeMayo(r);
    const mensaje = await rechazar(r, "velocidad", ["2026-05-05", 25], { ...mal, kmHasta: 28 });
    expect(mensaje).toContain("otra versión del segmento: la que rige desde el 2026-05-10, del km 10 al 30");
  });

  it("REQ-RED-010: al revés, corregir la que sigue tampoco deja atrás a la primera: 422", async () => {
    const r = "queda-atras-al-reves";
    await conLaDeMayo(r);
    const mensaje = await rechazar(r, "velocidad", [HOY, 25], { ...mal, kmHasta: 28 });
    expect(mensaje).toContain("otra versión del segmento: la que rige desde el 2026-01-01");
  });

  it("REQ-RED-010: si a la que sigue le cambiaría vía que no termina en el punto que se corrige, 422", async () => {
    const r = "cambia-de-mas";
    await e.escribir(SEGMENTOS, e.alta(r, "clase", [5, 7]));
    await e.correr(r, 1, [7, 1], "2026-05-10");
    await corregir(r, "clase", [HOY, 2], { caso: "cambio", vigenteDesde: JUNIO, kmDesde: 14, kmHasta: 7 });
    expect(await km(r, "clase", "2026-05-15")).toEqual([[1, 3]]);
    const pedido = { caso: "cambio", vigenteDesde: "2026-05-15", kmHasta: 7 };
    const mensaje = await rechazar(r, "clase", ["2026-05-15", 2], pedido);
    expect(mensaje).toContain("otra versión del segmento: la que rige desde el 2026-06-01, del km 14 al 7");
  });

  it("REQ-RED-010: si solo le llegaría por cómo se lee en la numeración de antes, 422", async () => {
    const r = "llega-por-otra-numeracion";
    await e.escribir(SEGMENTOS, e.alta(r, "velocidad", [26, 11]));
    await e.correr(r, 20, [26, 20], "2026-05-05");
    const cambio = { caso: "cambio", kmDesde: 20, kmHasta: 7 };
    await corregir(r, "velocidad", [HOY, 15], { ...cambio, vigenteDesde: "2026-06-10" });
    await corregir(r, "velocidad", [JUNIO, 15], { caso: "cambio", vigenteDesde: JUNIO, kmHasta: 20 });
    const { kmHasta } = await e.en(r, "velocidad", 22, JUNIO);
    expect(kmHasta).toBe(20);
    const mensaje = await rechazar(r, "velocidad", [JUNIO, 22], { ...mal, kmHasta: 11 });
    expect(mensaje).toContain("la que rige desde el 2026-06-10, del km 20 al 7");
  });

  // El pedido cambia los dos extremos, y en la numeración de antes parece cambiar uno solo: el que comparten se ve en los km
  // del día en que las dos se juntan.
  it.each([
    {
      r: "se-juntan-1",
      alta: [8, 6],
      cambioAntes: null,
      invertido: { desde: 6, kms: [15, 6], el: "2026-01-17" },
      cambio: { vigenteDesde: "2026-04-12", kmDesde: 9 },
      pedido: { kmDesde: 6, kmHasta: 18 },
      suya: { "2026-04-01": [13, 15] },
      dice: "la que rige desde el 2026-01-01 hasta el 2026-04-12, del km 8 al 6. Entre sus días y los que se corrigen",
    },
    {
      r: "se-juntan-2",
      alta: [2, 5],
      cambioAntes: { vigenteDesde: "2026-06-04", kmHasta: 12 },
      invertido: { desde: 6, kms: [12, 6], el: "2026-01-13" },
      cambio: { vigenteDesde: "2026-06-11", kmDesde: 11, kmHasta: 12 },
      pedido: { kmDesde: 3, kmHasta: 4 },
      suya: { "2026-06-05": [2, 12] },
      dice: "la que rige desde el 2026-06-04 hasta el 2026-06-11, del km 2 al 12. Terminan en el mismo km",
    },
    {
      r: "se-juntan-3",
      alta: [1, 7],
      cambioAntes: { vigenteDesde: "2026-04-19", kmHasta: 2 },
      invertido: { desde: 1, kms: [5, 1], el: "2026-02-21" },
      cambio: { vigenteDesde: "2026-04-28", kmHasta: 9 },
      pedido: { kmDesde: 7, kmHasta: 1 },
      suya: { "2026-04-20": [4, 5] },
      dice: "la que rige desde el 2026-04-19 hasta el 2026-04-28, del km 5 al 4. Terminan en el mismo km",
    },
    {
      // Las dos abarcan el tramo que se invirtió, y siguen diciendo que empiezan en el 0.
      r: "se-juntan-en-dos-tramos",
      alta: [0, 11],
      cambioAntes: null,
      invertido: { desde: 0, kms: [9, 0], el: MAYO },
      cambio: { vigenteDesde: "2026-06-10", kmHasta: 13 },
      pedido: { kmDesde: 5, kmHasta: 9 },
      suya: { "2026-06-05": [0, 11] },
      dice: "la que rige desde el 2026-01-01 hasta el 2026-06-10, del km 0 al 11. Entre sus días y los que se corrigen",
    },
  ])(
    "REQ-RED-010: si comparten un extremo el día en que se juntan y se corrigen los dos, 422 ($r)",
    async ({ r, alta, cambioAntes, invertido, cambio, pedido, suya, dice }) => {
      const laUltima = async () => (await e.segmentos(r, HOY, "velocidad"))[0] as SegmentoPublico;
      const cambiar = async (que: object) => {
        const { versionId } = await laUltima();
        await e.escribir(CORRIGE, { versionId, caso: "cambio", motivo, ...ACTO, ...que });
      };
      await e.escribir(SEGMENTOS, e.alta(r, "velocidad", alta as [number, number]));
      if (cambioAntes) await cambiar(cambioAntes);
      await e.correr(r, invertido.desde, invertido.kms as [number, number], invertido.el);
      await cambiar(cambio);
      for (const [dia, kms] of Object.entries(suya)) expect(await km(r, "velocidad", dia)).toEqual([kms]);
      const { kmDesde, kmHasta } = await laUltima();
      const mensaje = await rechazar(r, "velocidad", [HOY, Math.min(kmDesde, kmHasta)], { ...mal, ...pedido });
      expect(mensaje).toContain(`otra versión del segmento: ${dice}`);
      // Con los pasos que dice, queda lo pedido y los días de la otra no cambian.
      await e.rechazarYSeguir(r, "velocidad", HOY, { ...mal, ...pedido });
      expect(await km(r, "velocidad", HOY)).toEqual([[pedido.kmDesde, pedido.kmHasta].sort((a, b) => a - b)]);
      for (const [dia, kms] of Object.entries(suya)) expect(await km(r, "velocidad", dia)).toEqual([kms]);
    },
  );
});

describe("sin una inversión entre las dos", () => {
  it("REQ-RED-010: si a la otra le quedarían km que nadie pidió con los números en que se leen las dos, 422", async () => {
    const r = "invertido-antes-de-las-dos";
    await e.escribir(SEGMENTOS, e.alta(r, "velocidad", [15, 8]));
    await e.correr(r, 9, [13, 9], "2026-02-01");
    await corregir(r, "velocidad", [HOY, 14], { caso: "cambio", vigenteDesde: "2026-04-01", kmDesde: 6, kmHasta: 19 });
    await corregir(r, "velocidad", [HOY, 14], { caso: "cambio", vigenteDesde: MAYO, kmHasta: 4 });
    expect(await km(r, "velocidad", "2026-04-20")).toEqual([[6, 19]]);
    expect(await km(r, "velocidad", HOY)).toEqual([[4, 6]]);
    // La de abril empieza en el mismo 6: con la regla de siempre quedaría del 13 al 19, y quedaba del 9 al 19.
    const mensaje = await rechazar(r, "velocidad", [HOY, 5], { ...mal, kmDesde: 13, kmHasta: 10 });
    expect(mensaje).toContain("otra versión del segmento: la que rige desde el 2026-04-01 hasta el 2026-05-01");
  });

  it("REQ-RED-010: si la otra dice el mismo km en el extremo que se corrige y quedaría como estaba, 422", async () => {
    const r = "dada-vuelta";
    await e.escribir(SEGMENTOS, e.alta(r, "velocidad", [10, 18]));
    await e.correr(r, 14, [18, 14], "2026-02-01");
    await corregir(r, "velocidad", [HOY, 15], { caso: "cambio", vigenteDesde: "2026-04-01", kmDesde: 11 });
    await corregir(r, "velocidad", [HOY, 16], { caso: "cambio", vigenteDesde: MAYO, kmDesde: 15 });
    // Las dos llegan al 18: sin correr nada, la de abril iría del 11 al 8.
    const mensaje = await rechazar(r, "velocidad", [HOY, 16], { ...mal, kmDesde: 18, kmHasta: 8 });
    expect(mensaje).toContain("otra versión del segmento: la que rige desde el 2026-04-01 hasta el 2026-05-01");
  });

  // Anexo IV 5.2: se compara con lo que de verdad regía la víspera.
  it.each([
    { capa: "velocidad", mas: { kmPorHora: 31 } },
    { capa: "carga-por-eje", mas: { toneladas: 21 } },
  ] as const)(
    "REQ-RED-010: con un tramo invertido, un «cambio» pide el acto solo si hay una suba ($capa)",
    async ({ capa, mas }) => {
      const r = `sin-suba-${capa}`;
      await e.escribir(SEGMENTOS, e.alta(r, capa, [2, 8]));
      await e.correr(r, 10, [20, 10], "2026-03-10");
      const cambio = async (que: object) => ({
        ...{ versionId: (await e.en(r, capa, 3)).versionId, motivo },
        ...{ caso: "cambio", vigenteDesde: JUNIO, ...que },
      });
      await e.escribir(CORRIGE, await cambio({ kmHasta: 5 }));
      // Del 8 al 9 nunca hubo nada, o dice más que la víspera.
      for (const suba of [{ kmDesde: 9 }, { kmDesde: 8, valor: mas }]) {
        const asentados = await e.asentados();
        const { errores } = await e.rechazar(422, CORRIGE, await cambio(suba));
        expect(errores[0].campo).toBe("acto");
        expect(await e.asentados()).toEqual(asentados);
      }
      // La víspera ya decía lo mismo del 2 al 8.
      await e.escribir(CORRIGE, await cambio({ kmDesde: 8 }));
      expect(await km(r, capa, HOY)).toEqual([[5, 8]]);
      expect(await km(r, capa, MAYO)).toEqual([[2, 8]]);
    },
  );
});

describe("un «cambio» desde el primer día de una versión, con un tramo invertido", () => {
  it("REQ-RED-010: el mismo km que la víspera no alcanza para cambiar un valor que nunca rigió: 422, es «mal-cargado»", async () => {
    const r = "otro-valor-ese-dia";
    await e.escribir(SEGMENTOS, e.alta(r, "velocidad", [2, 8]));
    await e.correr(r, 10, [20, 10], "2026-03-10");
    const desdeJunio = { caso: "cambio", vigenteDesde: JUNIO };
    await corregir(r, "velocidad", [HOY, 3], { ...desdeJunio, kmHasta: 5, valor: { kmPorHora: 25 } });
    const { versionId } = await e.en(r, "velocidad", 3);
    const pedido = { versionId, ...desdeJunio, kmDesde: 8, valor: { kmPorHora: 20 }, motivo, ...ACTO };
    const { errores } = await e.rechazar(422, CORRIGE, pedido);
    expect(errores[0].campo).toBe("vigenteDesde");
    expect(await e.dice(r, "velocidad", HOY)).toEqual([[2, 5, { kmPorHora: 25 }]]);
  });
});

describe("los días que separó un corrimiento son la misma carga", () => {
  it("REQ-RED-010: con dos tramos vecinos invertidos el mismo día y una corrección en el medio, llega a los dos lados", async () => {
    const r = "invertidos-el-mismo-dia";
    await e.escribir(SEGMENTOS, e.alta(r, "velocidad", [12, 28]));
    await e.correr(r, 10, [20, 10], MAYO);
    // El 12 a 20 de antes es ahora el 10 a 18: el segmento quedó cortado, y se corrige la parte del otro tramo.
    await corregir(r, "velocidad", [HOY, 22], { ...mal, kmHasta: 27 });
    await e.correr(r, 20, [30, 20], MAYO);
    expect(await km(r, "velocidad", VISPERA)).toEqual([
      [12, 20],
      [20, 27],
    ]);
    // El 27 de antes es el 23 de hoy.
    const { kmDesde } = await e.en(r, "velocidad", 25);
    await corregir(r, "velocidad", [HOY, 25], { ...mal, [kmDesde === 23 ? "kmDesde" : "kmHasta"]: 24 });
    expect(await km(r, "velocidad", VISPERA)).toEqual([
      [12, 20],
      [20, 26],
    ]);
    expect(await km(r, "velocidad", HOY)).toEqual([
      [10, 18],
      [24, 30],
    ]);
    await e.sinNadaSuelto(r);
  });

  it.each([
    { r: "hueco-en-la-punta", corte: 112, hoy: [107, 112], enero: [7, 12] },
    { r: "hueco-partido-en-el-borde", corte: 110, hoy: [107, 110], enero: [7, 10] },
  ])(
    "REQ-RED-010: si el segmento abarca km sin tramo, partido en el $corte, llega a los dos lados",
    async ({ r, corte, hoy, enero }) => {
      await e.correr(r, 0, [100, 110], MAYO);
      await e.correr(r, 12, [112, 120], MAYO);
      await e.escribir(SEGMENTOS, e.alta(r, "clase", [5, 20]));
      await e.escribir(PARTE, { versionId: (await e.en(r, "clase", 105)).versionId, km: corte, motivo });
      await corregir(r, "clase", [HOY, 115], { ...mal, kmHasta: 116 });
      await corregir(r, "clase", [HOY, 106], { ...mal, kmDesde: 107 });
      const [deEnero, otraDeEnero] = await km(r, "clase", VISPERA);
      expect(deEnero).toEqual(enero);
      expect(otraDeEnero).toEqual([12, 16]);
      expect(await km(r, "clase", HOY)).toEqual([hoy, [corte, 116]]);
    },
  );
});

// Correr el tramo del medio parte el segmento en tres: dos cortes en la misma operación, y el tercer pedazo sale del segundo.
describe("si el corrimiento parte el segmento en tres, el «cambio» de antes sigue siendo otra versión", () => {
  const MARZO = "2026-03-01";
  const FEBRERO = "2026-02-15";
  const PRIMERO = [5, 10];
  const ULTIMO = [20, 24];
  const HOY_EN_TRES = [PRIMERO, ULTIMO, [110, 120]];
  const ANTES_EN_TRES = [PRIMERO, [10, 20], ULTIMO];
  const sinActo = { acto: undefined, actoFecha: undefined };
  /** Una carga de enero, un «cambio» de valor en marzo y el tramo 10-20 corrido en mayo. Devuelve los dos valores. */
  async function enTres(
    r: string,
    capa: Capa,
    valor: object,
    kms: [number, number] = [5, 25],
    era: object = VALORES[capa],
  ) {
    await e.escribir(SEGMENTOS, e.alta(r, capa, kms, { valor: era }));
    const { versionId } = await e.en(r, capa, 15);
    await e.escribir(CORRIGE, { versionId, caso: "cambio", vigenteDesde: MARZO, valor, motivo, ...ACTO });
    await e.correr(r, 10, [110, 120], MAYO);
    const [enero, marzo] = [await e.dice(r, capa, DESDE), await e.dice(r, capa, MARZO)].map(([d]) => d?.[2]);
    expect(marzo).toEqual({ ...(enero as object), ...valor });
    return { enero, marzo };
  }
  /** Los km y el valor de cada pedazo, en un día de cada versión y a los dos lados del corrimiento. */
  async function queda(
    r: string,
    capa: Capa,
    { enero, marzo }: { enero: unknown; marzo: unknown },
    hoy: number[][],
    antes = hoy,
  ) {
    for (const dia of [DESDE, FEBRERO])
      expect(await e.dice(r, capa, dia), dia).toEqual(antes.map((k) => [...k, enero]));
    for (const dia of [MARZO, VISPERA])
      expect(await e.dice(r, capa, dia), dia).toEqual(antes.map((k) => [...k, marzo]));
    for (const dia of [MAYO, HOY]) expect(await e.dice(r, capa, dia), dia).toEqual(hoy.map((k) => [...k, marzo]));
    await e.sinNadaSuelto(r);
  }

  it.each(EN_TRES)(
    "REQ-RED-010: corregir un km del tercer pedazo no cambia lo que dice desde marzo ($r)",
    async ({ r, capa, valor, ...mas }) => {
      const dicen = await enTres(r, capa, valor, [5, 25], "era" in mas ? mas.era : undefined);
      const { versionId } = await e.en(r, capa, 22);
      // Sin acto, salvo donde lo pide la clase exigida: nadie pidió cambiar un valor.
      const acto = "conActo" in mas ? ACTO : {};
      const { corregidos } = await e.escribir(CORRIGE, { versionId, ...mal, kmHasta: 24, motivo, ...acto });
      expect(corregidos.map((c: DatoDeSegmentoCorregido) => c.campo)).toEqual(["kmHasta"]);
      // La de enero llegaba al mismo km, así que también pasa al 24.
      await queda(r, capa, dicen, HOY_EN_TRES, ANTES_EN_TRES);
    },
  );

  it("REQ-RED-010: si el km pedido suma vía con una velocidad más alta, pide el acto, y con el acto guarda la de marzo", async () => {
    const r = "en-tres-mas-largo";
    const dicen = await enTres(r, "velocidad", { kmPorHora: 40 });
    const { versionId } = await e.en(r, "velocidad", 22);
    const asentados = await e.asentados();
    const { errores } = await e.rechazar(422, CORRIGE, { versionId, ...mal, kmHasta: 27, motivo });
    expect(errores[0].campo).toBe("acto");
    expect(await e.asentados()).toEqual(asentados);
    await corregir(r, "velocidad", [HOY, 22], { ...mal, kmHasta: 27 });
    await queda(r, "velocidad", dicen, [PRIMERO, [20, 27], [110, 120]], [PRIMERO, [10, 20], [20, 27]]);
  });

  it("REQ-RED-010: si en marzo bajó la velocidad, corregir un km no pide el acto de una suba que nadie pidió", async () => {
    const r = "en-tres-sin-suba";
    const dicen = await enTres(r, "velocidad", { kmPorHora: 20 });
    await corregir(r, "velocidad", [HOY, 22], { ...mal, ...sinActo, kmHasta: 24 });
    await queda(r, "velocidad", dicen, HOY_EN_TRES, ANTES_EN_TRES);
  });

  it("REQ-RED-010: corregir el pedazo del medio tampoco cambia lo que dice cada versión", async () => {
    const r = "en-tres-el-del-medio";
    const dicen = await enTres(r, "velocidad", { kmPorHora: 40 });
    await corregir(r, "velocidad", [HOY, 115], { ...mal, ...sinActo, kmHasta: 118 });
    await queda(r, "velocidad", dicen, [PRIMERO, [20, 25], [110, 118]], [PRIMERO, [10, 18], [20, 25]]);
  });

  it("REQ-RED-010: con dos corrimientos que lo dejan en cinco pedazos, corregir cualquiera no cambia lo que dice cada versión", async () => {
    const r = "en-cinco";
    const dicen = await enTres(r, "velocidad", { kmPorHora: 40 }, [5, 45]);
    await e.correr(r, 30, [130, 140], MAYO);
    for (const [enKm, kmHasta] of [
      [42, 44],
      [132, 138],
      [25, 28],
      [112, 118],
      [7, 9],
    ] as const) {
      await corregir(r, "velocidad", [HOY, enKm], { ...mal, ...sinActo, kmHasta });
    }
    const hoy = [
      [5, 9],
      [20, 28],
      [40, 44],
      [110, 118],
      [130, 138],
    ];
    const antes = [
      [5, 9],
      [10, 18],
      [20, 28],
      [30, 38],
      [40, 44],
    ];
    await queda(r, "velocidad", dicen, hoy, antes);
  });
});

// Después de invertir el 10-20, el punto que era el 10 se lee 20, y el que era el 20 se lee 10.
describe("otra versión queda atrás si termina en el mismo punto de la vía, no si termina en el mismo número", () => {
  const FEBRERO = "2026-02-01";
  const MARZO = "2026-03-01";
  const v = VALORES.velocidad;

  it("REQ-RED-010: si la otra termina en ese número, pero es otro punto, se guarda y la otra no cambia", async () => {
    const r = "mismo-numero-otro-punto";
    await e.escribir(SEGMENTOS, e.alta(r, "velocidad", [20, 10]));
    await corregir(r, "velocidad", [FEBRERO, 15], { caso: "cambio", vigenteDesde: MARZO, kmDesde: 0, kmHasta: 20 });
    await e.correr(r, 10, [20, 10], MAYO);
    await corregir(r, "velocidad", [FEBRERO, 15], { ...mal, kmHasta: 18 });
    for (const dia of [DESDE, FEBRERO]) expect(await e.dice(r, "velocidad", dia), dia).toEqual([[18, 20, v]]);
    for (const dia of [MARZO, VISPERA, MAYO, HOY]) expect(await e.dice(r, "velocidad", dia), dia).toEqual([[0, 20, v]]);
    await e.sinNadaSuelto(r);
  });

  it("REQ-RED-010: si termina en ese mismo punto, se rechaza y nombra a la otra", async () => {
    const r = "mismo-numero-mismo-punto";
    // La de marzo cubre lo mismo, cargada para el otro lado: las dos terminan en el punto que era el km 10.
    await e.escribir(SEGMENTOS, e.alta(r, "velocidad", [20, 10]));
    await corregir(r, "velocidad", [FEBRERO, 15], { caso: "cambio", vigenteDesde: MARZO, kmDesde: 10, kmHasta: 20 });
    await e.correr(r, 10, [20, 10], MAYO);
    const mensaje = await rechazar(r, "velocidad", [FEBRERO, 15], { ...mal, kmHasta: 18 });
    expect(mensaje).toContain(`la que rige desde el ${MARZO}`);
    await e.sinNadaSuelto(r);
  });

  it("REQ-RED-010: también si terminan en el mismo km recién desde que se invierte un tramo", async () => {
    const r = "el-mismo-km-al-invertir";
    await e.escribir(SEGMENTOS, e.alta(r, "velocidad", [10, 15]));
    await corregir(r, "velocidad", [FEBRERO, 12], { caso: "cambio", vigenteDesde: MARZO, kmDesde: 0, kmHasta: 7 });
    await e.correr(r, 0, [10, 0], MAYO);
    // La de marzo pasa a ir del 10 al 3: ese día las dos terminan en el km 10. Es más de lo necesario, hacia el lado seguro.
    expect(await km(r, "velocidad", HOY)).toEqual([[3, 10]]);
    const mensaje = await rechazar(r, "velocidad", [FEBRERO, 12], { ...mal, kmDesde: 11 });
    expect(mensaje).toContain(`la que rige desde el ${MARZO}`);
  });

  it("REQ-RED-010: si la que lo impide es la que sigue, el 422 da los pasos para separarla, y con ellos queda como se pidió", async () => {
    const r = "pasos-de-la-que-sigue";
    await e.escribir(SEGMENTOS, e.alta(r, "velocidad", [6, 11]));
    await corregir(r, "velocidad", [HOY, 7], {
      ...{ caso: "cambio", vigenteDesde: MAYO, kmHasta: 14 },
      valor: { kmPorHora: 25 },
    });
    await e.correr(r, 6, [10, 6], MAYO);
    expect(await km(r, "velocidad", HOY)).toEqual([[6, 14]]);
    await e.rechazarYSeguir(r, "velocidad", FEBRERO, { ...mal, kmHasta: 7 });
    expect(await km(r, "velocidad", FEBRERO)).toEqual([[6, 7]]);
    expect(await e.dice(r, "velocidad", HOY)).toEqual([[6, 14, { kmPorHora: 25 }]]);
  });

  it("REQ-RED-010: un «cambio» que pasa al km en que terminaba la otra punta se guarda, también si las dos se corrigen", async () => {
    const r = "va-donde-termina";
    await e.escribir(SEGMENTOS, e.alta(r, "velocidad", [2, 6]));
    await e.correr(r, 0, [10, 0], FEBRERO);
    await corregir(r, "velocidad", [HOY, 6], { caso: "cambio", vigenteDesde: MARZO, kmDesde: 9 });
    await corregir(r, "velocidad", ["2026-02-15", 6], {
      caso: "cambio",
      vigenteDesde: "2026-02-10",
      kmDesde: 4,
      kmHasta: 2,
    });
    expect(await e.dice(r, "velocidad", "2026-02-15")).toEqual([[2, 4, v]]);
    expect(await e.dice(r, "velocidad", HOY)).toEqual([[2, 9, v]]);
    await e.sinNadaSuelto(r);
  });
});

describe("otra versión a la que le llega la corrección conserva el orden de sus puntas", () => {
  const FEBRERO = "2026-02-01";
  const MARZO = "2026-03-01";
  const guardado = async (r: string, dia: string) => {
    const [suyo] = await e.segmentos(r, dia, "velocidad");
    return [suyo?.kmDesde, suyo?.kmHasta];
  };
  const cambio = (vigenteDesde: string, km: object) => ({ caso: "cambio", vigenteDesde, ...km });

  it("REQ-RED-010: una que empieza después de la inversión no queda dada vuelta porque se decida en los km de antes", async () => {
    const r = "orden-despues-de-invertir";
    await e.escribir(SEGMENTOS, e.alta(r, "velocidad", [11, 17]));
    await e.correr(r, 9, [18, 9], FEBRERO);
    await corregir(r, "velocidad", [HOY, 11], cambio(FEBRERO, { kmDesde: 12 }));
    await corregir(r, "velocidad", [HOY, 11], cambio(JUNIO, { kmHasta: 9 }));
    expect([await guardado(r, MAYO), await guardado(r, HOY)]).toEqual([
      [12, 10],
      [12, 9],
    ]);
    await corregir(r, "velocidad", [MAYO, 11], cambio("2026-04-20", { kmDesde: 18 }));
    expect([await guardado(r, "2026-04-01"), await guardado(r, MAYO), await guardado(r, HOY)]).toEqual([
      [12, 10],
      [18, 10],
      [18, 9],
    ]);
  });

  it("REQ-RED-010: si tenía los mismos km que la que se corrige, las dos quedan como se pidió, y la próxima corrección les llega a las dos", async () => {
    const r = "orden-con-los-mismos-km";
    await e.escribir(SEGMENTOS, e.alta(r, "velocidad", [7, 20]));
    await e.correr(r, 10, [20, 10], FEBRERO);
    await corregir(r, "velocidad", [HOY, 15], cambio(MARZO, { kmDesde: 10 }));
    await corregir(r, "velocidad", [HOY, 15], cambio(JUNIO, { valor: { kmPorHora: 25 } }));
    for (const dia of [VISPERA, HOY]) expect(await guardado(r, dia), dia).toEqual([10, 20]);
    await corregir(r, "velocidad", [HOY, 15], { ...mal, kmDesde: 8 });
    for (const dia of [VISPERA, HOY]) expect(await guardado(r, dia), dia).toEqual([8, 20]);
    await corregir(r, "velocidad", [HOY, 15], { ...mal, kmDesde: 9 });
    for (const dia of [VISPERA, HOY]) expect(await guardado(r, dia), dia).toEqual([9, 20]);
    expect(await km(r, "velocidad", FEBRERO)).toEqual([[7, 20]]);
  });

  it("REQ-RED-010: si el pedido da vuelta las puntas, la que tenía las mismas dos también se da vuelta", async () => {
    const r = "orden-si-el-pedido-da-vuelta";
    await e.escribir(SEGMENTOS, e.alta(r, "velocidad", [0, 10]));
    await e.correr(r, 10, [20, 10], FEBRERO);
    await corregir(r, "velocidad", [HOY, 5], cambio(JUNIO, { valor: { kmPorHora: 25 } }));
    await corregir(r, "velocidad", [HOY, 5], { ...mal, kmDesde: 10, kmHasta: 0 });
    for (const dia of [DESDE, VISPERA, HOY]) expect(await guardado(r, dia), dia).toEqual([10, 0]);
  });

  it("REQ-RED-010: si tenía las mismas dos puntas pero le llega una sola, no se da vuelta aunque el pedido las dé vuelta", async () => {
    const r = "orden-si-le-llega-uno-solo";
    await e.escribir(SEGMENTOS, e.alta(r, "velocidad", [10, 20]));
    await e.correr(r, 0, [100, 105], FEBRERO);
    await corregir(r, "velocidad", [HOY, 17], cambio(MARZO, { kmDesde: 15 }));
    await corregir(r, "velocidad", [HOY, 17], cambio(MAYO, { kmDesde: 10 }));
    await corregir(r, "velocidad", [HOY, 17], { ...mal, kmDesde: 25, kmHasta: 18 });
    expect([await guardado(r, FEBRERO), await guardado(r, VISPERA), await guardado(r, HOY)]).toEqual([
      [10, 18],
      [15, 18],
      [25, 18],
    ]);
    await corregir(r, "velocidad", [HOY, 20], { ...mal, kmHasta: 19 });
    expect([await guardado(r, FEBRERO), await guardado(r, VISPERA), await guardado(r, HOY)]).toEqual([
      [10, 19],
      [15, 19],
      [25, 19],
    ]);
  });

  it("REQ-RED-010: si la única que le llega pasa del otro lado de la que no cambia, queda dada vuelta, como en un ramal sin correr", async () => {
    const r = "orden-si-la-que-llega-cruza";
    await e.escribir(SEGMENTOS, e.alta(r, "velocidad", [15, 22]));
    await corregir(r, "velocidad", [HOY, 17], cambio(FEBRERO, { kmDesde: 9 }));
    await corregir(r, "velocidad", [HOY, 17], cambio(MARZO, { kmDesde: 15 }));
    await e.correr(r, 1, [22, 29], "2026-05-15");
    const enero = "2026-01-15";
    await corregir(r, "velocidad", [enero, 17], { ...mal, kmDesde: 21, kmHasta: 13 });
    expect([await guardado(r, enero), await guardado(r, FEBRERO), await guardado(r, HOY)]).toEqual([
      [21, 13],
      [9, 13],
      [15, 13],
    ]);
  });

  it("REQ-RED-010: tampoco si era igual a la que se corrige y empieza el día de otro corrimiento", async () => {
    const r = "orden-de-las-ya-juntadas";
    const QUINCE = "2026-05-15";
    await e.escribir(SEGMENTOS, e.alta(r, "velocidad", [0, 3]));
    await e.correr(r, 0, [10, 0], FEBRERO);
    await e.correr(r, 10, [50, 60], QUINCE);
    await corregir(r, "velocidad", [HOY, 8], cambio(MAYO, { valor: { kmPorHora: 25 } }));
    await corregir(r, "velocidad", [HOY, 8], cambio(QUINCE, { valor: { kmPorHora: 20 } }));
    await corregir(r, "velocidad", [HOY, 8], { ...mal, valor: { kmPorHora: 25 } });
    await corregir(r, "velocidad", [MAYO, 8], cambio(MAYO, { kmHasta: 0 }));
    expect([await guardado(r, VISPERA), await guardado(r, MAYO), await guardado(r, HOY)]).toEqual([
      [10, 7],
      [10, 0],
      [10, 0],
    ]);
  });

  it("REQ-RED-010: los pasos que da el 422 la devuelven a sus km y también a su orden", async () => {
    const r = "orden-al-seguir-los-pasos";
    await e.escribir(SEGMENTOS, e.alta(r, "velocidad", [5, 9]));
    await e.correr(r, 9, [18, 9], FEBRERO);
    await corregir(r, "velocidad", [HOY, 7], cambio(JUNIO, { kmDesde: 18, kmHasta: 9 }));
    expect(await guardado(r, HOY)).toEqual([18, 9]);
    await e.rechazarYSeguir(r, "velocidad", MAYO, cambio("2026-04-01", { kmDesde: 8, kmHasta: 17 }));
    expect([await guardado(r, MARZO), await guardado(r, MAYO), await guardado(r, HOY)]).toEqual([
      [5, 9],
      [8, 17],
      [18, 9],
    ]);
  });

  it("REQ-RED-010: una que cruza la inversión se sigue leyendo dada vuelta en los días en que el tramo está invertido", async () => {
    const r = "orden-al-cruzar-la-inversion";
    await e.escribir(SEGMENTOS, e.alta(r, "velocidad", [12, 18]));
    await corregir(r, "velocidad", [HOY, 15], cambio(MARZO, { kmHasta: 16 }));
    await e.correr(r, 10, [20, 10], MAYO);
    expect([await guardado(r, VISPERA), await guardado(r, HOY)]).toEqual([
      [12, 16],
      [18, 14],
    ]);
    // A ella no le llega la corrección de otra: 422, y queda como estaba.
    const mensaje = await rechazar(r, "velocidad", [FEBRERO, 15], { ...mal, kmDesde: 11 });
    expect(mensaje).toContain(`otra versión del segmento: la que rige desde el ${MARZO}, del km 12 al 16`);
    // Al corregirla a ella, cada lado conserva el orden que tenía.
    await corregir(r, "velocidad", [HOY, 15], { ...mal, kmHasta: 13 });
    expect([await guardado(r, FEBRERO), await guardado(r, VISPERA), await guardado(r, HOY)]).toEqual([
      [12, 18],
      [12, 17],
      [18, 13],
    ]);
  });
});

describe("la punta que nadie pidió corregir no se recorta porque los km pedidos terminen en un hueco", () => {
  it("REQ-RED-010: si el segmento no terminaba en un hueco, con «cambio», 422 y sin guardar nada", async () => {
    const r = "la-otra-punta-1";
    await e.escribir(SEGMENTOS, e.alta(r, "clase", [13, 10]));
    await e.correr(r, 4, [60, 56], MAYO);
    const pedido = { caso: "cambio", vigenteDesde: "2026-04-01", kmDesde: 7 };
    await rechazar(r, "clase", ["2026-04-01", 11], pedido);
  });

  it("REQ-RED-010: con «mal-cargado», también", async () => {
    const r = "la-otra-punta-2";
    await e.escribir(SEGMENTOS, e.alta(r, "clase", [9, 1]));
    await e.correr(r, 9, [52, 49], MAYO);
    await rechazar(r, "clase", [HOY, 5], { ...mal, kmHasta: 52 });
  });
});

describe("lo que se publica es lo que quedó guardado", () => {
  it("REQ-RED-033: con «mal-cargado» y el tramo invertido, cada día dice el extremo que cambió", async () => {
    const r = "publicado-mal-cargado";
    const { segmentoId } = await e.escribir(SEGMENTOS, e.alta(r, "velocidad", [10, 20]));
    await e.correr(r, 10, [20, 10], MAYO);
    const respuesta = await corregir(r, "velocidad", [HOY, 15], { ...mal, kmHasta: 18 });
    // Hoy el 20 es el 10 de antes, que en enero está guardado como `kmDesde`.
    expect(suyos(await filaDe(r, "velocidad", DESDE, segmentoId))).toEqual([12, 20]);
    expect(respuesta.corregidos).toMatchObject([{ campo: "kmHasta", anterior: 20, valor: 18 }]);
    expect(respuesta.kmPorNumeracion).toContainEqual({
      ...{ campo: "kmDesde", anterior: 10, valor: 12, vigenteDesde: DESDE, vigenteHasta: MAYO },
    });
  });

  it("REQ-RED-033: con «cambio», también", async () => {
    const r = "publicado-cambio";
    await e.escribir(SEGMENTOS, e.alta(r, "velocidad", [10, 20]));
    await e.correr(r, 10, [20, 10], MAYO);
    await corregir(r, "velocidad", [HOY, 15], { caso: "cambio", vigenteDesde: JUNIO, kmHasta: 18 });
    expect(await km(r, "velocidad", MAYO)).toEqual([[10, 20]]);
    expect(await km(r, "velocidad", HOY)).toEqual([[10, 18]]);
  });
});
