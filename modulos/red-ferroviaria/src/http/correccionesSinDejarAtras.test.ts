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
const CON_HUECO = [
  [0, 10],
  [12, 20],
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
    "publicado-mal-cargado": [[10, 20]],
    "publicado-cambio": [[10, 20]],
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
    { r: "hueco-en-la-punta", corte: 112, hoy: [107, 112] },
    { r: "hueco-partido-en-el-borde", corte: 110, hoy: [107, 110] },
  ])(
    "REQ-RED-010: si el segmento abarca km sin tramo, partido en el $corte, llega a los dos lados",
    async ({ r, corte, hoy }) => {
      await e.correr(r, 0, [100, 110], MAYO);
      await e.correr(r, 12, [112, 120], MAYO);
      await e.escribir(SEGMENTOS, e.alta(r, "clase", [5, 20]));
      await e.escribir(PARTE, { versionId: (await e.en(r, "clase", 105)).versionId, km: corte, motivo });
      await corregir(r, "clase", [HOY, 115], { ...mal, kmHasta: 116 });
      await corregir(r, "clase", [HOY, 106], { ...mal, kmDesde: 107 });
      const [deEnero, otraDeEnero] = await km(r, "clase", VISPERA);
      expect(deEnero?.[0]).toBe(7);
      expect(otraDeEnero).toEqual([12, 16]);
      expect(await km(r, "clase", HOY)).toEqual([hoy, [corte, 116]]);
    },
  );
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
