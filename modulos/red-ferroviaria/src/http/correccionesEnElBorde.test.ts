// Corregir un segmento donde se juntan dos tramos, después de correr uno (T1-517; REQ-RED-003, REQ-RED-008 a REQ-RED-010 y
// REQ-RED-033), por la ruta y con `crm_app`: ninguna versión queda con un km que nadie pidió, y cuando se rechaza (422) lo
// que dice el mensaje se puede hacer. Los días de antes son los que congela el acta (contrato 5.4.2 y 9.6.7).
// HOY es 2026-06-15.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { HOY, importacion } from "./entorno.test-utils.ts";
import {
  ACTO,
  ANEXO_III,
  type Capa,
  CORRIGE,
  crearEntornoDeNumeraciones,
  DESDE,
  type EntornoDeNumeraciones,
  INICIO,
  motivo,
  PARTE,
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
  "borde-invertido": [
    [5, 15],
    [15, 21],
    [21, 31],
  ],
  "cambian-los-dos": [
    [4, 9],
    [9, 18],
  ],
  "tres-pasos": [
    [5, 15],
    [15, 21],
  ],
  "segundo-422": [
    [4, 9],
    [9, 14],
    [14, 22],
  ],
  "se-separan-despues": [
    [0, 10],
    [10, 16],
  ],
  "inicio-para-atras": [[10, 20]],
  "inicio-en-el-mismo-km": [[10, 20]],
  "inicio-importado": [[10, 20]],
  "partido-en-el-medio": [[0, 10]],
  opuestas: [[10, 20]],
  "misma-carga-publicada": [[10, 20]],
  "dias-de-la-que-sigue": [
    [1, 7],
    [7, 14],
  ],
  "el-que-sigue-invertido": [
    [5, 13],
    [13, 23],
  ],
  "vecinas-iguales": [[10, 20]],
  "vecinas-con-una-menor": [[10, 20]],
};

let e: EntornoDeNumeraciones;
beforeAll(async () => {
  e = await crearEntornoDeNumeraciones(RAMALES);
});
afterAll(() => e?.cerrar());

const km = async (ramal: string, dia: string, capa: Capa = "velocidad") =>
  (await e.dice(ramal, capa, dia)).map(([a, b]) => [a, b]).sort(([a], [b]) => (a as number) - (b as number));
/** Los km de cada día, para comparar antes y después. */
const todos = async (ramal: string) =>
  Object.fromEntries(await Promise.all(DIAS.map(async (d) => [d, await km(ramal, d)])));
const versionDel = async (ramal: string, dia: string) => {
  const [s] = await e.segmentos(ramal, dia, "velocidad");
  if (!s) throw new Error(`Sin velocidad el ${dia} en ${ramal}`);
  return s;
};

/** Una velocidad desde enero y otra desde `dia`. */
async function cargar(ramal: string, enero: Km, dia: string, despues: Km, mas: object = {}) {
  const s = await e.escribir(SEGMENTOS, e.alta(ramal, "velocidad", enero));
  const [kmDesde, kmHasta] = despues;
  const cambio = { caso: "cambio", vigenteDesde: dia, kmDesde, kmHasta, motivo, ...ACTO, ...mas };
  await e.escribir(CORRIGE, { versionId: s.versionId, ...cambio });
}
/** Rechaza sin guardar nada, y devuelve el mensaje. */
async function rechazo(pedido: object): Promise<string> {
  const antes = await e.asentados();
  const { errores } = await e.rechazar(422, CORRIGE, { ...pedido, ...ACTO });
  expect(await e.asentados()).toEqual(antes);
  return errores[0].mensaje;
}
/** Los pasos que dice el mensaje: el caso, desde qué día y del km a al b. */
const pasosDe = (mensaje: string) =>
  [...mensaje.matchAll(/«(cambio|mal-cargado)»(?:,? desde el (\d{4}-\d\d-\d\d))?.*?del ([\d.]+) al ([\d.]+)/g)].map(
    ([, caso, desde, a, b]) => ({ caso, desde, kmDesde: Number(a), kmHasta: Number(b) }),
  );
async function seguir(ramal: string, dia: string, { caso, desde, ...suyos }: ReturnType<typeof pasosDe>[number]) {
  const { versionId } = await versionDel(ramal, dia);
  const cambio = caso === "cambio" ? { vigenteDesde: desde } : {};
  await e.escribir(CORRIGE, { versionId, caso, motivo, ...cambio, ...suyos, ...ACTO });
}

describe("ninguna versión queda con km que nadie pidió", () => {
  it("REQ-RED-003 y REQ-RED-010: pasar al otro lado de un tramo invertido no le agrega sus km a la versión que sigue", async () => {
    const r = "borde-invertido";
    await cargar(r, [21, 26], JUNIO, [21, 27]);
    await e.correr(r, 15, [21, 15], DIA);
    const { versionId } = await versionDel(r, VISPERA);
    const corregido = await e.escribir(CORRIGE, { versionId, ...mal, kmHasta: 15, ...ACTO });
    for (const dia of [DESDE, VISPERA, DIA]) expect(await km(r, dia), dia).toEqual([[15, 21]]);
    for (const dia of [JUNIO, HOY]) expect(await km(r, dia), dia).toEqual([[21, 27]]);
    const unSoloExtremo = { campo: "kmHasta", anterior: 26, valor: 15, vigenteDesde: DESDE, vigenteHasta: JUNIO };
    expect(corregido.corregidos).toEqual([unSoloExtremo]);
    expect(corregido.kmPorNumeracion).toEqual([unSoloExtremo]);
    await e.sinNadaSuelto(r);
  });

  it("REQ-RED-003 y REQ-RED-010: si con las progresivas de antes cambian los dos extremos y a otra versión le llegarían km de más, 422", async () => {
    const r = "cambian-los-dos";
    await cargar(r, [6, 9], MARZO, [4, 9]);
    await e.correr(r, 9, [18, 9], DIA);
    const antes = await todos(r);
    // Del 9 al 11 de hoy es del 16 al 18 de antes: cambian los dos, y a la de enero le llegarían del 9 al 16.
    const { mensaje } = await e.rechazarYSeguir(r, "velocidad", HOY, { ...mal, kmDesde: 11 });
    expect(mensaje).toContain(`la que rige desde el ${DESDE} hasta el ${MARZO}, del km 6 al 9`);
    expect(pasosDe(mensaje)).toHaveLength(2);
    expect(await km(r, FEBRERO)).toEqual(antes[FEBRERO]);
    expect(await km(r, VISPERA)).toEqual([[16, 18]]);
    expect(await km(r, HOY)).toEqual([[9, 11]]);
    await e.sinNadaSuelto(r);
  });
});

describe("lo que dice el 422 se puede seguir hasta que se guarda", () => {
  it("REQ-RED-008 y REQ-RED-033: si los días de después terminan en el mismo punto, dice los tres pasos", async () => {
    const r = "tres-pasos";
    await cargar(r, [11, 15], ABRIL, [5, 15]);
    await e.correr(r, 5, [21, 31], DIA);
    const antes = await todos(r);
    const pedido = { versionId: (await versionDel(r, DESDE)).versionId, ...mal, kmHasta: 17 };
    const mensaje = await rechazo(pedido);
    expect(mensaje).toContain(
      `desde el ${DIA}. Con las progresivas de ese día, el segmento quedaría en pedazos separados`,
    );
    expect(mensaje).toContain("del 21 al 31 y del 15 al 17");
    expect(mensaje).toContain(`Si los días desde el ${ABRIL} estaban bien, va en tres pasos`);
    const [primero, ultimo] = pasosDe(mensaje);
    if (!primero || !ultimo) throw new Error(mensaje);
    await seguir(r, ABRIL, primero);
    await e.escribir(CORRIGE, { ...pedido, versionId: (await versionDel(r, DESDE)).versionId, ...ACTO });
    await seguir(r, ABRIL, ultimo);
    for (const dia of [DESDE, MARZO]) expect(await km(r, dia), dia).toEqual([[11, 17]]);
    for (const dia of [ABRIL, VISPERA, DIA, HOY]) expect(await km(r, dia), dia).toEqual(antes[dia]);
    await e.sinNadaSuelto(r);
  });

  it("REQ-RED-008 y REQ-RED-033: si los km pedidos no van seguidos algún día, dice en qué km cortar, y cortado ahí se guarda", async () => {
    const r = "segundo-422";
    await cargar(r, [9, 10], MARZO, [6, 10]);
    await e.correr(r, 14, [22, 14], DIA);
    const pedido = { versionId: (await versionDel(r, HOY)).versionId, ...mal, kmDesde: 15, kmHasta: 9 };
    // No indica pasos que no se pueden seguir hasta el final: dice dónde cortar.
    const mensaje = await rechazo(pedido);
    expect(pasosDe(mensaje)).toEqual([]);
    expect(mensaje).toContain(`por las progresivas que rigen desde el ${MARZO}, se separan en el km 14,000`);
    expect(mensaje).toContain("se le corrige el extremo y el resto se carga aparte");
    // La de enero termina donde esta: primero el extremo que comparten, como «cambio».
    const cambio = { caso: "cambio", vigenteDesde: MARZO, kmHasta: 14, motivo, ...ACTO };
    await e.escribir(CORRIGE, { versionId: pedido.versionId, ...cambio });
    await e.escribir(CORRIGE, { versionId: (await versionDel(r, HOY)).versionId, ...mal, kmDesde: 9, ...ACTO });
    // El 15 de hoy es el 21 de antes.
    await e.escribir(SEGMENTOS, e.alta(r, "velocidad", [21, 22], { vigenteDesde: MARZO, ...ACTO }));
    expect(await km(r, FEBRERO)).toEqual([[9, 10]]);
    for (const dia of [MARZO, VISPERA]) {
      expect(await km(r, dia), dia).toEqual([
        [9, 14],
        [21, 22],
      ]);
    }
    expect(await km(r, HOY)).toEqual([
      [9, 14],
      [14, 15],
    ]);
    await e.sinNadaSuelto(r);
  });

  it("REQ-RED-003 y REQ-RED-008: si los km se separan recién al correr el tramo, dice ese día y cada pedazo", async () => {
    const r = "se-separan-despues";
    const { versionId } = await e.escribir(SEGMENTOS, e.alta(r, "velocidad", [2, 8]));
    await e.correr(r, 10, [16, 22], DIA);
    const mensaje = await rechazo({ versionId, ...mal, kmHasta: 22 });
    expect(mensaje).toContain(`desde el ${DIA}`);
    expect(mensaje).toContain("en pedazos separados: del 2 al 10 y del 16 al 22");
    expect(mensaje).not.toContain(DESDE);
    await e.escribir(CORRIGE, { versionId, ...mal, kmHasta: 10 });
    await e.escribir(SEGMENTOS, e.alta(r, "velocidad", [10, 16]));
    expect(await km(r, HOY)).toEqual([
      [2, 10],
      [16, 22],
    ]);
    await e.sinNadaSuelto(r);
  });
});

describe("lo que se publica dice los km de todos los días", () => {
  const evento = async () => (await e.ultimoEvento())?.datos;

  it("REQ-RED-033: el inicio corregido para atrás dice desde qué día va en otros km, en la respuesta, la auditoría y el evento", async () => {
    const r = "inicio-para-atras";
    await e.correr(r, 10, [100, 110], DIA);
    const s = await e.escribir(SEGMENTOS, e.alta(r, "velocidad", [100, 105], { vigenteDesde: JUNIO }));
    const corregido = await e.escribir(CORRIGE, { versionId: s.versionId, ...mal, inicio: "2026-02-01" });
    const datos = {
      corregidos: [
        { campo: "inicio", anterior: JUNIO, valor: "2026-02-01", vigenteDesde: "2026-02-01", vigenteHasta: null },
      ],
      corrimientos: [
        {
          vigenteDesde: DIA,
          vigenteHasta: null,
          antes: { kmDesde: 10, kmHasta: 15 },
          despues: { kmDesde: 100, kmHasta: 105 },
        },
      ],
    };
    expect(corregido).toMatchObject(datos);
    expect(await evento()).toMatchObject(datos);
    const asentado = (await e.auditoriaDe(`red-ferroviaria.segmento-de-capa/${s.segmentoId}`)).at(-1);
    expect(asentado?.despues).toMatchObject(datos);
  });

  it("REQ-RED-033: sin pasar el día en que se corrió el tramo, no hay nada que agregar", async () => {
    const r = "inicio-en-el-mismo-km";
    await e.correr(r, 10, [100, 110], DIA);
    const s = await e.escribir(SEGMENTOS, e.alta(r, "velocidad", [100, 105], { vigenteDesde: JUNIO }));
    const corregido = await e.escribir(CORRIGE, { versionId: s.versionId, ...mal, inicio: "2026-05-10" });
    expect(corregido).not.toHaveProperty("corrimientos");
    expect(await evento()).not.toHaveProperty("corrimientos");
  });

  it("REQ-RED-033: el inicio de una importación entera dice lo mismo de cada segmento", async () => {
    const r = "inicio-importado";
    await e.correr(r, 10, [100, 110], DIA);
    const columnas =
      "pagina;fila;ramal;sector;via;km_desde;km_hasta;longitud;toneladas_por_eje;velocidad;clase_actual;intervencion;clase_minima";
    const fila = `528;1;${r};A – B;;100,000;105,000;5,000;20;30;II;ML;III`;
    const { importacionId } = await e.escribir(ANEXO_III, {
      ...importacion("urquiza", "urquiza-anexo3-1.csv", [columnas, fila, ""].join("\n")),
      vigenteDesde: JUNIO,
    });
    const corregido = await e.escribir(INICIO, {
      importacionId,
      inicioAnterior: JUNIO,
      inicio: DESDE,
      motivo,
      ...ACTO,
    });
    const datos = (await evento()) as { segmentoIds: string[]; corridos: { segmentoId: string }[] };
    const corrimientos = [
      {
        vigenteDesde: DIA,
        vigenteHasta: null,
        antes: { kmDesde: 10, kmHasta: 15 },
        despues: { kmDesde: 100, kmHasta: 105 },
      },
    ];
    expect(datos.segmentoIds.length).toBeGreaterThan(0);
    expect(datos.corridos).toEqual(datos.segmentoIds.map((segmentoId) => ({ segmentoId, corrimientos })));
    expect(corregido.corridos).toEqual(datos.corridos);
  });

  it("REQ-RED-009: partir justo en el medio un tramo invertido dice qué días cada parte tiene los otros km", async () => {
    const r = "partido-en-el-medio";
    const s = await e.escribir(SEGMENTOS, e.alta(r, "clase", [0, 10]));
    await e.correr(r, 0, [10, 0], DIA);
    const partido = await e.escribir(PARTE, { versionId: s.versionId, km: 5, motivo });
    const cortes = [
      { km: 5, vigenteDesde: DESDE, vigenteHasta: DIA, invertido: true },
      { km: 5, vigenteDesde: DIA, vigenteHasta: null },
    ];
    expect(partido.cortes).toEqual(cortes);
    expect(await evento()).toMatchObject({ cortes });
    const suyos = async (dia: string) => {
      const suyo = (await e.segmentos(r, dia, "clase")).find((x) => x.segmentoId === partido.segmentoId);
      return [suyo?.kmDesde, suyo?.kmHasta].sort();
    };
    expect(await suyos(VISPERA)).toEqual([10, 5]);
    expect(await suyos(HOY)).toEqual([0, 5]);
  });

  /** Los días que cambiaron están todos en lo que se publica, con los km que quedaron. */
  function dicenTodos(publicados: unknown[], antes: Awaited<ReturnType<typeof todos>>, despues: typeof antes) {
    const cambiaron = DIAS.filter((dia) => JSON.stringify(antes[dia]) !== JSON.stringify(despues[dia]));
    for (const { kmPorNumeracion } of publicados as { kmPorNumeracion: Dato[] }[]) {
      for (const dia of cambiaron) {
        const suyos = kmPorNumeracion.filter(
          (x) => x.vigenteDesde <= dia && (x.vigenteHasta === null || dia < x.vigenteHasta),
        );
        expect(suyos.length, dia).toBeGreaterThan(0);
        for (const { valor } of suyos) expect(despues[dia]?.flat(), dia).toContain(valor);
      }
    }
    return cambiaron;
  }

  it("REQ-RED-033 (contrato 5.4.2 y 9.6.7): con versiones en sentidos opuestos en un tramo invertido, 422, y siguiendo los pasos dice todos los días que cambiaron", async () => {
    const r = "opuestas";
    const s = await e.escribir(SEGMENTOS, e.alta(r, "velocidad", [10, 20]));
    await e.correr(r, 10, [20, 10], DIA);
    // A propósito al revés: hoy cubre el tramo entero, como antes.
    const cambio = { caso: "cambio", vigenteDesde: JUNIO, kmDesde: 20, kmHasta: 10, valor: { kmPorHora: 25 }, motivo };
    await e.escribir(CORRIGE, { versionId: s.versionId, ...cambio, ...ACTO });
    const antes = await todos(r);
    const { mensaje, ultima } = await e.rechazarYSeguir(r, "velocidad", HOY, { ...mal, kmHasta: 12 });
    expect(mensaje).toContain(`la que rige desde el ${DESDE} hasta el ${JUNIO}, del km 10 al 20`);
    const despues = await todos(r);
    for (const dia of DIAS.filter((d) => d < JUNIO)) expect(despues[dia], dia).toEqual([[10, 20]]);
    for (const dia of [JUNIO, HOY]) expect(despues[dia], dia).toEqual([[12, 20]]);
    for (const publicado of [ultima, await evento()]) {
      expect(publicado?.corregidos).toMatchObject([{ campo: "kmHasta", vigenteDesde: JUNIO, vigenteHasta: null }]);
    }
    expect(antes[HOY]).toEqual([[10, 20]]);
  });

  it("REQ-RED-033 (contrato 5.4.2 y 9.6.7): con el tramo invertido, de una misma carga dice los días de los dos lados", async () => {
    const r = "misma-carga-publicada";
    const { versionId } = await e.escribir(SEGMENTOS, e.alta(r, "velocidad", [10, 20]));
    await e.correr(r, 10, [20, 10], DIA);
    const antes = await todos(r);
    const corregido = await e.escribir(CORRIGE, { versionId, ...mal, kmHasta: 12, ...ACTO });
    const despues = await todos(r);
    expect(despues[VISPERA]).toEqual([[18, 20]]);
    expect(despues[HOY]).toEqual([[10, 12]]);
    for (const publicado of [corregido, (await evento()) as object]) {
      expect(publicado).toMatchObject({ corregidos: [{ campo: "kmHasta", vigenteDesde: DESDE, vigenteHasta: null }] });
    }
    // También enero: el 20 de hoy es el 10 de antes.
    expect(dicenTodos([corregido, await evento()], antes, despues)).toEqual(DIAS);
  });

  it("REQ-RED-033 (contrato 5.4.2 y 9.6.7): si los días corregidos no cubren los de otra versión, los dice aunque haya una sola numeración", async () => {
    const r = "dias-de-la-que-sigue";
    // El primer tramo pasa del otro lado del segundo: del 7 al 20 de hoy es del 1 al 14 de antes.
    await cargar(r, [7, 9], JUNIO, [7, 14]);
    await e.correr(r, 1, [14, 20], DIA);
    const antes = await todos(r);
    const { versionId } = await versionDel(r, DIA);
    const cambio = { caso: "cambio", vigenteDesde: DIA, kmHasta: 20, motivo, ...ACTO };
    const corregido = await e.escribir(CORRIGE, { versionId, ...cambio });
    const despues = await todos(r);
    expect(corregido.corregidos).toMatchObject([{ campo: "kmHasta", vigenteDesde: DIA, vigenteHasta: JUNIO }]);
    expect(dicenTodos([corregido, await evento()], antes, despues)).toEqual([DIA, JUNIO, HOY]);
  });

  it("REQ-RED-008 y REQ-RED-033: un «cambio» que pasa a un tramo invertido no cambia los días de la que sigue", async () => {
    const r = "el-que-sigue-invertido";
    await cargar(r, [13, 21], ABRIL, [13, 23]);
    await e.correr(r, 5, [31, 23], MARZO);
    const eran = await todos(r);
    await e.rechazarYSeguir(r, "velocidad", MARZO, { caso: "cambio", vigenteDesde: MARZO, kmHasta: 25 });
    expect(await todos(r)).toEqual({ ...eran, [MARZO]: [[13, 25]] });
  });
  type Dato = { valor: number; vigenteDesde: string; vigenteHasta: string | null };
});

describe("el acto del anexo IV 5.2 con versiones vecinas iguales, que solo separó correr el tramo", () => {
  /**
   * Una velocidad de 20 que se corrigió a 30, del 10 al 18 hasta marzo y del 10 al 15 desde ahí; en mayo se corre el tramo.
   * `menor` son los km que tuvo la de 20.
   */
  async function cargarYCorrer(r: string, menor: Km) {
    const s = await e.escribir(SEGMENTOS, e.alta(r, "velocidad", menor, { valor: { kmPorHora: 20 } }));
    await e.escribir(CORRIGE, { versionId: s.versionId, ...mal, valor: { kmPorHora: 30 }, ...ACTO });
    if (menor[1] !== 18) {
      await e.escribir(CORRIGE, { versionId: (await versionDel(r, HOY)).versionId, ...mal, kmHasta: 18, ...ACTO });
    }
    const acorta = { caso: "cambio", vigenteDesde: MARZO, kmHasta: 15, motivo };
    await e.escribir(CORRIGE, { versionId: (await versionDel(r, HOY)).versionId, ...acorta });
    await e.correr(r, 10, [100, 110], DIA);
    return { versionId: (await versionDel(r, HOY)).versionId, ...mal, kmHasta: 108 };
  }

  it("REQ-RED-010 y anexo IV 5.2: con la misma vía, capa y valor se toman como una, y volver a los km de la víspera no lo pide", async () => {
    const r = "vecinas-iguales";
    await e.escribir(CORRIGE, await cargarYCorrer(r, [10, 15]));
    for (const dia of [DESDE, MARZO, VISPERA]) expect(await km(r, dia), dia).toEqual([[10, 18]]);
    expect(await km(r, HOY)).toEqual([[100, 108]]);
  });

  it("REQ-RED-010 y anexo IV 5.2: con un valor menor cargado alguna vez en esa vía, lo sigue pidiendo", async () => {
    const r = "vecinas-con-una-menor";
    const pedido = await cargarYCorrer(r, [10, 18]);
    const antes = await e.asentados();
    const { errores } = await e.rechazar(422, CORRIGE, pedido);
    expect(errores[0]).toMatchObject({ campo: "acto" });
    expect(await e.asentados()).toEqual(antes);
    await e.escribir(CORRIGE, { ...pedido, ...ACTO });
    expect(await km(r, HOY)).toEqual([[100, 108]]);
  });
});
