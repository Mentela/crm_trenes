// Correr un tramo lleva sus capas de vía (T1-507; REQ-RED-003 y REQ-RED-008 a REQ-RED-011), por la ruta y con `crm_app`.
// La clase recibida es la base del 9.6.7 y el Acta de TdP la congela por km: si quedara en los km viejos sería la de otra
// parte de la vía. Cada caso usa su propio ramal, con un tramo del km 10 al 20 salvo que diga otra cosa.
import { relojFijo } from "@crm/nucleo";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { SegmentoPublico } from "../aplicacion/capasDelInventario.ts";
import {
  candadoDelActaDeTdP,
  compararConElInventarioDeInicio,
  inventarioDeInicio,
  registrarActaDeTdP,
} from "../aplicacion/inventarioDeInicio.ts";
import { cambiarProgresivas } from "../aplicacion/progresivas.ts";
import { crearEntorno, type Entorno, HOY, importacion, USUARIOS } from "./entorno.test-utils.ts";

const CARGA = "/red/carga-inicial";
const SEGMENTOS = `${CARGA}/segmentos-de-capa`;
const RECIBIDA = `${CARGA}/clase-de-via-recibida`;
const PROGRESIVAS = "/red/correcciones/progresivas";
const CORRIGE = "/red/correcciones/segmentos-de-capa";
const motivo = "La AC remidió el ramal";
const DESDE = "2026-01-01";
const VISPERA = "2026-04-30";
/** Desde cuándo rigen las progresivas nuevas. */
const DIA = "2026-05-01";
const JUNIO = "2026-06-01";
const ACTO_DE_LA_EXIGIDA = { acto: "Resolución AC 4/2025", actoFecha: "2025-12-01" };
const ACTO_DEL_CAMBIO = { acto: "Nota AC 8/2026", actoFecha: DIA };
const FUNDAMENTO_DE_LA_RECIBIDA = "Relevamiento conjunto, planilla 12";

const DOS_SEGUIDOS = [
  [10, 20],
  [20, 30],
] as const;
const CON_HUECO = [
  [10, 20],
  [40, 50],
] as const;
const RAMALES = {
  adelante: [[10, 20]],
  atras: [[10, 20]],
  invertido: [[10, 20]],
  "corrido-e-invertido": [[10, 20]],
  descendente: [[20, 10]],
  "dos-tramos": DOS_SEGUIDOS,
  "en-el-medio": [...DOS_SEGUIDOS, [30, 40]],
  "invertido-en-dos": DOS_SEGUIDOS,
  seguidos: DOS_SEGUIDOS,
  "dos-veces": [[10, 20]],
  despues: [[10, 20]],
  reemplazos: DOS_SEGUIDOS,
  "con-baja": [[10, 20]],
  "otros-km": DOS_SEGUIDOS,
  importado: DOS_SEGUIDOS,
  "choca-otra-via": [[10, 20]],
  "choca-otra-capa": [[10, 20]],
  "choca-despues": [[10, 20]],
  "cruza-un-hueco": CON_HUECO,
  "sale-del-borde": CON_HUECO,
  "intervencion-en-un-hueco": CON_HUECO,
  "falla-despues": DOS_SEGUIDOS,
  "todo-junto": [[10, 20]],
  "a-la-vez": [[10, 20]],
  "a-la-vez-2": [[10, 20]],
  "a-la-vez-3": [[10, 20]],
  "con-acta": [[10, 20]],
  "con-acta-en-dos": DOS_SEGUIDOS,
} as const;
type Ramal = keyof typeof RAMALES;

let e: Entorno;
const tramos = new Map<string, string>();

const km = (n: number) => n.toFixed(3).replace(".", ",");
const planilla = (columnas: string, filas: string[]) => [columnas, ...filas, ""].join("\n");

const pedido = (ramal: Ramal, [kmDesde, kmHasta]: readonly [number, number], mas: object = {}, desde = 10) => ({
  tramoId: tramos.get(`${ramal}/${desde}`),
  kmDesde,
  kmHasta,
  ...ACTO_DEL_CAMBIO,
  motivo,
  ...mas,
});
const correr = (...datos: Parameters<typeof pedido>) => e.escribir(PROGRESIVAS, pedido(...datos));

const VALORES = {
  clase: { actual: "II", exigida: "III" },
  velocidad: { kmPorHora: 30 },
  "carga-por-eje": { toneladas: 20 },
  superestructura: { balasto: "Piedra" },
};
type Capa = keyof typeof VALORES;
const cargar = (
  ramal: Ramal,
  capa: Capa,
  kmDesde: number,
  kmHasta: number,
  mas: object = {},
): Promise<SegmentoPublico> =>
  e.escribir(SEGMENTOS, {
    ramal,
    capa,
    kmDesde,
    kmHasta,
    valor: VALORES[capa],
    vigenteDesde: DESDE,
    fundamento: `Listado de ${capa}`,
    ...(capa === "clase" ? ACTO_DE_LA_EXIGIDA : {}),
    ...mas,
  });
const cargarRecibida = (versionId: string, recibida = "I") =>
  e.escribir(RECIBIDA, { versionId, recibida, fundamento: FUNDAMENTO_DE_LA_RECIBIDA });

const leer = async (ramal: Ramal, fecha: string, capa?: Capa): Promise<SegmentoPublico[]> =>
  (await e.leer(`/red/segmentos-de-capa?ramal=${ramal}&fecha=${fecha}${capa ? `&capa=${capa}` : ""}`)).segmentos;
/** Los km de cada segmento, en el sentido en que están guardados. */
const kmDe = async (...donde: Parameters<typeof leer>) => (await leer(...donde)).map((s) => [s.kmDesde, s.kmHasta]);
const respaldoDe = (s: SegmentoPublico, campo: string) => s.respaldos.find((r) => r.campos.includes(campo));
const auditoria = async (segmentoId: string) =>
  (await e.auditoriaDe(`red-ferroviaria.segmento-de-capa/${segmentoId}`)).at(-1);

/** En la base, ningún día desde el cambio: ni un segmento sobre km sin tramo, ni dos que se enciman. */
async function sinNadaSuelto(ramal: Ramal) {
  const { rows } = await e.base.pool.query(
    `with s as (
       select id, capa, rango_de_via, numrange(least(km_desde, km_hasta), greatest(km_desde, km_hasta)) as kms,
              daterange(vigente_desde, vigente_hasta) as dias
         from red_ferroviaria.segmentos_de_capa where ramal = $1 and reemplazada_por is null
     ), t as (
       select numrange(least(km_desde, km_hasta), greatest(km_desde, km_hasta)) as kms,
              daterange(vigente_desde, vigente_hasta) as dias
         from red_ferroviaria.tramos where ramal = $1 and baja_cambio_id is null
     ), d as (
       select $2::date as dia union select lower(dias) from s union select lower(dias) from t union select upper(dias) from t
     )
     select 'sin tramo' as que, s.id::text as id, d.dia::text as dia from s join d on s.dias @> d.dia and d.dia >= $2::date
      where not nummultirange(s.kms) <@ coalesce((select range_agg(t.kms) from t where t.dias @> d.dia), '{}')
     union all
     select 'encimado', a.id::text, b.id::text from s a join s b on a.id < b.id and a.capa = b.capa
      where a.rango_de_via && b.rango_de_via and a.kms && b.kms and a.dias && b.dias`,
    [ramal, DIA],
  );
  expect(rows).toEqual([]);
}

/** Todo lo que se guardó del ramal: si el pedido se rechaza, nada cambia. */
const guardado = async (ramal: Ramal) => ({
  ...(await e.asentados()),
  segmentos: (
    await e.base.pool.query("select * from red_ferroviaria.segmentos_de_capa where ramal = $1 order by id", [ramal])
  ).rows,
  tramos: (await e.base.pool.query("select * from red_ferroviaria.tramos where ramal = $1 order by id", [ramal])).rows,
  cambios: (await e.base.pool.query("select count(*)::int as n from red_ferroviaria.cambios")).rows,
});
async function rechazar(cuerpo: ReturnType<typeof pedido>, ramal: Ramal, segmentos: string[]) {
  const antes = await guardado(ramal);
  const problema = await e.rechazar(409, PROGRESIVAS, cuerpo);
  expect(problema.codigo).toBe("tramo-con-elementos-encima");
  expect(problema.errores.map((x: { campo: string }) => x.campo).sort()).toEqual(
    segmentos.map((id) => `segmentos-de-capa/${id}`).sort(),
  );
  expect(await guardado(ramal)).toEqual(antes);
  return problema;
}

beforeAll(async () => {
  e = await crearEntorno();
  await e.escribir(`${CARGA}/lineas`, { codigo: "urquiza", nombre: "Urquiza" });
  const filas = Object.entries(RAMALES).flatMap(([ramal, extensiones]) => extensiones.map((x) => [ramal, x] as const));
  await e.escribir(
    `${CARGA}/listados-de-ramales`,
    importacion(
      "urquiza",
      "urquiza-ramales.csv",
      planilla(
        "pagina;fila;ramal;entre;km_desde;km_hasta;longitud;vias;km_via;situacion",
        filas.map(([ramal, [a, b]], i) => `21;${i + 1};${ramal};A – B;${km(a)};${km(b)};${km(10)};;;en operación`),
      ),
    ),
  );
  const { tramos: cargados } = await e.leer(`/red/tramos?fecha=${HOY}&linea=urquiza&limite=100`);
  for (const t of cargados) tramos.set(`${t.ramal}/${t.kmDesde}`, t.tramoId);
});
afterAll(() => e?.cerrar());

describe("el tramo y sus capas se corren juntos", () => {
  it("REQ-RED-009, REQ-RED-010 y REQ-RED-011: hacia adelante, las cuatro capas van a los km nuevos y a una fecha anterior se leen los viejos", async () => {
    const clase = await cargar("adelante", "clase", 10, 20);
    await cargarRecibida(clase.versionId);
    await cargar("adelante", "velocidad", 12, 14);
    await cargar("adelante", "velocidad", 14, 20, { via: "ascendente", valor: { kmPorHora: 40 } });
    await cargar("adelante", "carga-por-eje", 20, 10);
    await cargar("adelante", "superestructura", 10, 15.5);
    const antes = await leer("adelante", VISPERA);
    const asentados = await e.asentados();

    await correr("adelante", [15, 25]);

    const despues = await leer("adelante", DIA);
    // Las mismas capas, con el mismo id y el mismo valor: solo cambió el número.
    expect(
      despues.map(({ segmentoId, via, valor, origen, kmDesde, kmHasta }) => ({
        segmentoId,
        via,
        valor,
        origen,
        kmDesde,
        kmHasta,
      })),
    ).toEqual(
      antes.map(({ segmentoId, via, valor, origen, kmDesde, kmHasta }) => ({
        segmentoId,
        via,
        valor,
        origen,
        kmDesde: kmDesde + 5,
        kmHasta: kmHasta + 5,
      })),
    );
    expect(await leer("adelante", HOY)).toEqual(despues);
    expect(await leer("adelante", VISPERA)).toEqual(antes.map((s) => ({ ...s, vigenteHasta: DIA })));
    await sinNadaSuelto("adelante");
    // El tramo y cada segmento, auditados; un evento del tramo y uno de sus capas.
    expect(await e.asentados()).toEqual({ eventos: asentados.eventos + 2, auditorias: asentados.auditorias + 6 });
  });

  it("REQ-RED-009: no pierde el acto de la exigida, la recibida, el fundamento ni el autor de cada dato", async () => {
    const { segmentoId, versionId } = await cargar("atras", "clase", 10, 20);
    await cargarRecibida(versionId);
    await correr("atras", [5, 15]);
    const [s] = (await leer("atras", DIA)) as [SegmentoPublico];
    expect(s).toMatchObject({
      segmentoId,
      kmDesde: 5,
      kmHasta: 15,
      vigenteDesde: DIA,
      vigenteHasta: null,
      valor: { recibida: "I", actual: "II", exigida: "III" },
      cambio: { ...ACTO_DEL_CAMBIO, fundamento: motivo, vigenteDesde: DIA },
    });
    expect(respaldoDe(s, "valor/exigida")).toMatchObject(ACTO_DE_LA_EXIGIDA);
    expect(respaldoDe(s, "valor/recibida")).toMatchObject({ acto: null, fundamento: FUNDAMENTO_DE_LA_RECIBIDA });
    expect(respaldoDe(s, "kmDesde")).toMatchObject({ ...ACTO_DEL_CAMBIO, campos: ["kmDesde", "kmHasta"] });
    const { rows } = await e.base.pool.query(
      `select r.key, c.autor from red_ferroviaria.segmentos_de_capa s, jsonb_each_text(s.respaldos) r
         join red_ferroviaria.cambios c on c.id = r.value::bigint
        where s.id = $1 and r.key in ('valor/exigida', 'valor/recibida') order by 1`,
      [s.versionId],
    );
    expect(rows).toEqual([
      { key: "valor/exigida", autor: "usuario:u-concesionario" },
      { key: "valor/recibida", autor: "usuario:u-concesionario" },
    ]);
    await sinNadaSuelto("atras");
  });

  it("REQ-RED-003 y REQ-RED-009: si el tramo se invierte, cada segmento va al km que le toca y el que lo cubre entero queda igual", async () => {
    const entero = await cargar("invertido", "clase", 10, 20);
    await cargar("invertido", "velocidad", 10, 12);
    await cargar("invertido", "velocidad", 12, 20, { valor: { kmPorHora: 40 } });
    await cargar("invertido", "carga-por-eje", 14, 16);
    await correr("invertido", [20, 10]);
    expect(await kmDe("invertido", DIA, "velocidad")).toEqual([
      [18, 10],
      [20, 18],
    ]);
    expect((await leer("invertido", DIA, "velocidad")).map((s) => s.valor)).toEqual([
      { kmPorHora: 40 },
      { kmPorHora: 30 },
    ]);
    // Sus km son los mismos: no hay nada que correr, ni versión nueva.
    expect((await leer("invertido", DIA, "clase"))[0]?.versionId).toBe(entero.versionId);
    expect(await kmDe("invertido", DIA, "carga-por-eje")).toEqual([[14, 16]]);
    await sinNadaSuelto("invertido");
  });

  it("REQ-RED-003: si se corre y se invierte a la vez, también", async () => {
    await cargar("corrido-e-invertido", "clase", 10, 13);
    await cargar("corrido-e-invertido", "clase", 13, 20, { valor: { exigida: "IV" } });
    await correr("corrido-e-invertido", [25, 15]);
    expect(await kmDe("corrido-e-invertido", DIA, "clase")).toEqual([
      [22, 15],
      [25, 22],
    ]);
    await sinNadaSuelto("corrido-e-invertido");
  });

  it("REQ-RED-003: con un tramo de progresivas descendentes, igual", async () => {
    await cargar("descendente", "clase", 20, 14);
    await correr("descendente", [25, 15], {}, 20);
    expect(await kmDe("descendente", DIA)).toEqual([[25, 19]]);
    await sinNadaSuelto("descendente");
  });

  it("REQ-RED-003: correrlo otra vez parte de donde quedó, y cada fecha lee los km que regían", async () => {
    await cargar("dos-veces", "clase", 10, 20);
    await correr("dos-veces", [15, 25]);
    await correr("dos-veces", [8, 18], { actoFecha: JUNIO });
    expect(await kmDe("dos-veces", VISPERA)).toEqual([[10, 20]]);
    expect(await kmDe("dos-veces", DIA)).toEqual([[15, 25]]);
    expect(await kmDe("dos-veces", JUNIO)).toEqual([[8, 18]]);
    await sinNadaSuelto("dos-veces");
  });
});

describe("un segmento que cubre más de un tramo", () => {
  it("REQ-RED-009: se parte donde termina el tramo y se mueve solo la parte del que se corre; las dos conservan la recibida y el acto", async () => {
    const entero = await cargar("dos-tramos", "clase", 10, 30);
    await cargarRecibida(entero.versionId);
    await cargar("dos-tramos", "velocidad", 30, 10);
    const antes = await leer("dos-tramos", VISPERA, "clase");
    await correr("dos-tramos", [5, 15]);

    const [corrida, quieta] = (await leer("dos-tramos", DIA, "clase")) as [SegmentoPublico, SegmentoPublico];
    expect([corrida, quieta].map((s) => [s.kmDesde, s.kmHasta])).toEqual([
      [5, 15],
      [20, 30],
    ]);
    // Los km menores siguen siendo el mismo segmento, como al partir uno a mano (T1-468).
    expect(corrida.segmentoId).toBe(entero.segmentoId);
    expect(quieta.segmentoId).not.toBe(entero.segmentoId);
    for (const s of [corrida, quieta]) {
      expect(s.valor).toEqual({ recibida: "I", actual: "II", exigida: "III" });
      expect(respaldoDe(s, "valor/exigida")).toMatchObject(ACTO_DE_LA_EXIGIDA);
      expect(respaldoDe(s, "valor/recibida")).toMatchObject({ fundamento: FUNDAMENTO_DE_LA_RECIBIDA });
    }
    expect(quieta).toMatchObject({ vigenteDesde: DESDE, vigenteHasta: null });
    // A la fecha anterior, los mismos km con lo mismo, en dos partes.
    const vispera = await leer("dos-tramos", VISPERA, "clase");
    expect(vispera.map((s) => [s.kmDesde, s.kmHasta])).toEqual([
      [10, 20],
      [20, 30],
    ]);
    for (const s of vispera) expect(s.valor).toEqual(antes[0]?.valor);
    expect(await kmDe("dos-tramos", DIA, "velocidad")).toEqual([
      [15, 5],
      [30, 20],
    ]);
    await sinNadaSuelto("dos-tramos");
  });

  it("REQ-RED-009: si el que cambia está en el medio, se parte en tres; sin fundamento no se parte (422)", async () => {
    // Entre dos vecinos solo cambia si se remide más corto, y eso no entra por la ruta (`cambio-de-extension`).
    const entero = await cargar("en-el-medio", "clase", 10, 40);
    const remedir = { tramoId: tramos.get("en-el-medio/20") as string, kmDesde: 21, kmHasta: 29, ...ACTO_DEL_CAMBIO };
    const reloj = relojFijo(`${DIA}T15:00:00Z`);
    const antes = await guardado("en-el-medio");
    await expect(cambiarProgresivas(e.base.db, remedir, { actor: "usuario:vyo-1" }, reloj)).rejects.toMatchObject({
      codigo: "cambio-invalido",
      errores: [{ campo: "fundamento" }],
    });
    expect(await guardado("en-el-medio")).toEqual(antes);

    await cambiarProgresivas(e.base.db, { ...remedir, fundamento: motivo }, { actor: "usuario:vyo-1" }, reloj);
    expect(await kmDe("en-el-medio", VISPERA)).toEqual([
      [10, 20],
      [20, 30],
      [30, 40],
    ]);
    const partes = await leer("en-el-medio", DIA);
    expect(partes.map((s) => [s.kmDesde, s.kmHasta])).toEqual([
      [10, 20],
      [21, 29],
      [30, 40],
    ]);
    expect(partes[0]?.segmentoId).toBe(entero.segmentoId);
    expect(new Set(partes.map((s) => s.segmentoId)).size).toBe(3);
    for (const s of partes) expect(respaldoDe(s, "valor/exigida")).toMatchObject(ACTO_DE_LA_EXIGIDA);
    await sinNadaSuelto("en-el-medio");
  });

  it("REQ-RED-003: invertir uno de los dos mueve solo lo que cambia de km en él", async () => {
    await cargar("invertido-en-dos", "clase", 10, 30);
    await cargar("invertido-en-dos", "velocidad", 16, 24);
    await correr("invertido-en-dos", [20, 10]);
    expect(await kmDe("invertido-en-dos", DIA, "clase")).toEqual([[10, 30]]);
    expect(await kmDe("invertido-en-dos", DIA, "velocidad")).toEqual([
      [14, 10],
      [20, 24],
    ]);
    await sinNadaSuelto("invertido-en-dos");
  });

  it("REQ-RED-003: los dos tramos seguidos se corren de a uno y las capas quedan otra vez juntas", async () => {
    await cargar("seguidos", "clase", 10, 30);
    await correr("seguidos", [25, 35], {}, 20);
    expect(await kmDe("seguidos", DIA)).toEqual([
      [10, 20],
      [25, 35],
    ]);
    await correr("seguidos", [15, 25]);
    expect(await kmDe("seguidos", DIA)).toEqual([
      [15, 25],
      [25, 35],
    ]);
    await sinNadaSuelto("seguidos");
  });
});

describe("todos los días en que rigen los km nuevos", () => {
  it("REQ-RED-009: también el segmento que empieza después, desde su inicio y con su vigencia", async () => {
    const s = await cargar("despues", "clase", 12, 18, { vigenteDesde: JUNIO });
    await correr("despues", [15, 25]);
    expect(await leer("despues", "2026-05-31")).toEqual([]);
    const [corrido] = (await leer("despues", JUNIO)) as [SegmentoPublico];
    expect(corrido).toMatchObject({ segmentoId: s.segmentoId, kmDesde: 17, kmHasta: 23, vigenteDesde: JUNIO });
    expect(respaldoDe(corrido, "valor/exigida")).toMatchObject(ACTO_DE_LA_EXIGIDA);
    await sinNadaSuelto("despues");
  });

  it("REQ-RED-009: y el que cambia después: cada versión se corre, se parte si hace falta y conserva lo suyo", async () => {
    const s = await cargar("reemplazos", "clase", 10, 30);
    for (const [vigenteDesde, valor, acto] of [
      ["2026-03-01", { actual: "I" }, {}],
      ["2026-05-20", { exigida: "IV" }, ACTO_DEL_CAMBIO],
    ] as const) {
      const [vigente] = (await leer("reemplazos", vigenteDesde)) as [SegmentoPublico];
      await e.escribir(CORRIGE, { versionId: vigente.versionId, caso: "cambio", vigenteDesde, valor, motivo, ...acto });
    }
    await correr("reemplazos", [5, 15]);
    const dice = async (fecha: string) =>
      (await leer("reemplazos", fecha)).map(({ kmDesde, kmHasta, valor, vigenteDesde, vigenteHasta }) => ({
        km: [kmDesde, kmHasta],
        valor,
        rige: [vigenteDesde, vigenteHasta],
      }));
    const valor = (actual: string, exigida: string) => ({ recibida: null, actual, exigida });
    expect(await dice("2026-02-28")).toEqual([
      { km: [10, 20], valor: valor("II", "III"), rige: [DESDE, "2026-03-01"] },
      { km: [20, 30], valor: valor("II", "III"), rige: [DESDE, "2026-03-01"] },
    ]);
    expect(await dice(VISPERA)).toEqual([
      { km: [10, 20], valor: valor("I", "III"), rige: ["2026-03-01", DIA] },
      { km: [20, 30], valor: valor("I", "III"), rige: ["2026-03-01", "2026-05-20"] },
    ]);
    expect(await dice(DIA)).toEqual([
      { km: [5, 15], valor: valor("I", "III"), rige: [DIA, "2026-05-20"] },
      { km: [20, 30], valor: valor("I", "III"), rige: ["2026-03-01", "2026-05-20"] },
    ]);
    expect(await dice(HOY)).toEqual([
      { km: [5, 15], valor: valor("I", "IV"), rige: ["2026-05-20", null] },
      { km: [20, 30], valor: valor("I", "IV"), rige: ["2026-05-20", null] },
    ]);
    // Cada versión corrida lleva su cambio desde el día en que empieza (REQ-RED-033).
    expect((await leer("reemplazos", HOY))[0]?.cambio).toMatchObject({
      ...ACTO_DEL_CAMBIO,
      vigenteDesde: "2026-05-20",
    });
    // Nada se borró: las versiones reemplazadas siguen guardadas.
    const { rows } = await e.base.pool.query(
      "select count(*)::int as n from red_ferroviaria.segmentos_de_capa where segmento_id = $1 and reemplazada_por is not null",
      [s.segmentoId],
    );
    expect(rows[0].n).toBeGreaterThan(0);
    await sinNadaSuelto("reemplazos");
  });

  it("REQ-RED-009: el que ya terminó antes no se toca; el que termina después se corre hasta su fin", async () => {
    const s = await cargar("con-baja", "clase", 10, 14);
    const t = await cargar("con-baja", "clase", 14, 20);
    await e.base.pool.query("update red_ferroviaria.segmentos_de_capa set vigente_hasta = $2 where id = $1", [
      s.versionId,
      DIA,
    ]);
    await e.base.pool.query("update red_ferroviaria.segmentos_de_capa set vigente_hasta = $2 where id = $1", [
      t.versionId,
      JUNIO,
    ]);
    await correr("con-baja", [15, 25]);
    expect(
      (await leer("con-baja", VISPERA)).map((x) => [x.versionId === s.versionId, x.kmDesde, x.vigenteHasta]),
    ).toEqual([
      [true, 10, DIA],
      [false, 14, DIA],
    ]);
    expect(await leer("con-baja", DIA)).toMatchObject([{ kmDesde: 19, kmHasta: 25, vigenteHasta: JUNIO }]);
    expect(await leer("con-baja", JUNIO)).toEqual([]);
    await sinNadaSuelto("con-baja");
  });

  it("REQ-RED-009: el que tuvo otros km en el medio, cada versión con los suyos", async () => {
    const s = await cargar("otros-km", "clase", 10, 30);
    const cambia = { caso: "cambio", vigenteDesde: "2026-05-20", kmDesde: 20, motivo, ...ACTO_DEL_CAMBIO };
    await e.escribir(CORRIGE, { versionId: s.versionId, ...cambia });
    await correr("otros-km", [5, 15]);
    expect(await kmDe("otros-km", DIA)).toEqual([
      [5, 15],
      [20, 30],
    ]);
    expect(await kmDe("otros-km", HOY)).toEqual([[20, 30]]);
    await sinNadaSuelto("otros-km");
  });

  it("REQ-RED-004 y REQ-RED-009: lo importado del anexo III conserva su fila, también la intervención, y volver a importarlo no lo repite", async () => {
    const anexo = importacion(
      "urquiza",
      "urquiza-anexo3.csv",
      planilla(
        "pagina;fila;ramal;sector;via;km_desde;km_hasta;longitud;toneladas_por_eje;velocidad;clase_actual;intervencion;clase_minima",
        ["528;1;importado;A – B;;10,000;30,000;20,000;20;30;II;ML;III"],
      ),
    );
    await e.escribir(`${CARGA}/anexo-iii`, anexo);
    await correr("importado", [5, 15]);
    const segmentos = await leer("importado", DIA);
    expect(new Set(segmentos.map((s) => s.capa))).toEqual(
      new Set(["clase", "velocidad", "carga-por-eje", "intervencion"]),
    );
    for (const s of segmentos) expect(s.origen).toMatchObject({ tipo: "anexo-iii", pagina: 528, fila: 1 });
    expect(segmentos.map((s) => s.kmDesde).sort((a, b) => a - b)).toEqual([5, 5, 5, 5, 20, 20, 20, 20]);
    expect((await e.escribir(`${CARGA}/anexo-iii`, anexo)).nuevos).toBe(0);
    await sinNadaSuelto("importado");
  });
});

describe("lo que no se puede mover", () => {
  /** Deja un segmento en km donde ya no hay tramo: el de una carga anterior a que se controlara. */
  const sinTramo = async (
    ramal: Ramal,
    capa: Capa,
    kmDesde: number,
    kmHasta: number,
    mas: { via?: string; desde?: string } = {},
  ) => {
    const { rows } = await e.base.pool.query(
      `with c as (insert into red_ferroviaria.cambios (recurso, tipo, vigente_desde, fundamento, autor, retroactivo)
                  values ('ramal/' || $1, 'segmento-de-capa', $6, 'Carga vieja', 'usuario:x', true) returning id)
       insert into red_ferroviaria.segmentos_de_capa (linea, ramal, capa, via, km_desde, km_hasta, valor, cambio_id, vigente_desde)
       select 'urquiza', $1, $2, $7, $3, $4, $5, c.id, $6 from c returning id::text as id`,
      [
        ramal,
        capa,
        kmDesde,
        kmHasta,
        JSON.stringify(capa === "clase" ? { actual: "I" } : VALORES[capa]),
        mas.desde ?? DESDE,
        mas.via ?? "unica",
      ],
    );
    return rows[0].id as string;
  };

  it("REQ-RED-008: un segmento de otra vía en los km de destino (409, con la lista y sin guardar nada)", async () => {
    await cargar("choca-otra-via", "clase", 10, 20, { via: "ascendente" });
    const unica = await sinTramo("choca-otra-via", "clase", 22, 26);
    const problema = await rechazar(pedido("choca-otra-via", [15, 25]), "choca-otra-via", [unica]);
    expect(problema.errores[0].mensaje).toMatch(/clase.*km 22,000 a 26,000.*2026-05-01/);
    expect(JSON.stringify(problema)).not.toMatch(/usuario:|u-concesionario/);
    // Donde no llega, se corre.
    await correr("choca-otra-via", [12, 22]);
  });

  it("REQ-RED-008: uno de otra capa o de la otra mano también: pasaría a decir algo de una vía que no es la suya", async () => {
    await cargar("choca-otra-capa", "clase", 10, 20, { via: "ascendente" });
    const velocidad = await sinTramo("choca-otra-capa", "velocidad", 22, 26);
    const descendente = await sinTramo("choca-otra-capa", "clase", 24, 26, { via: "descendente" });
    await rechazar(pedido("choca-otra-capa", [15, 25]), "choca-otra-capa", [velocidad, descendente]);
  });

  it("REQ-RED-008: cuenta el que empieza después del cambio, y dice desde qué día", async () => {
    const id = await sinTramo("choca-despues", "clase", 22, 26, { desde: JUNIO });
    const problema = await rechazar(pedido("choca-despues", [15, 25]), "choca-despues", [id]);
    expect(problema.errores[0].mensaje).toContain(JUNIO);
  });

  it("REQ-RED-003: el que cruza un hueco entre tramos no se corre ni hacia el hueco ni para el otro lado, hasta que se lo corta", async () => {
    const { segmentoId, versionId } = await cargar("cruza-un-hueco", "velocidad", 10, 50);
    for (const donde of [
      [15, 25],
      [5, 15],
    ] as const) {
      await rechazar(pedido("cruza-un-hueco", donde), "cruza-un-hueco", [segmentoId]);
    }
    await e.escribir(CORRIGE, { versionId, caso: "mal-cargado", kmHasta: 20, motivo });
    await cargar("cruza-un-hueco", "velocidad", 40, 50);
    await correr("cruza-un-hueco", [15, 25]);
    expect(await kmDe("cruza-un-hueco", DIA)).toEqual([
      [15, 25],
      [40, 50],
    ]);
    await sinNadaSuelto("cruza-un-hueco");
  });

  it("REQ-RED-003 y REQ-RED-004: si es de intervención, el rechazo no promete corregirle los km, porque esa capa no se corrige", async () => {
    await e.escribir(
      `${CARGA}/anexo-iii`,
      importacion(
        "urquiza",
        "urquiza-anexo3-hueco.csv",
        planilla(
          "pagina;fila;ramal;sector;via;km_desde;km_hasta;longitud;toneladas_por_eje;velocidad;clase_actual;intervencion;clase_minima",
          ["528;2;intervencion-en-un-hueco;A – B;;10,000;50,000;40,000;;;;ML;"],
        ),
      ),
    );
    const segmentos = await leer("intervencion-en-un-hueco", DIA);
    expect(segmentos.map((s) => s.capa)).toEqual(["intervencion"]);
    const [{ segmentoId, versionId }] = segmentos as [SegmentoPublico];
    const problema = await rechazar(pedido("intervencion-en-un-hueco", [5, 15]), "intervencion-en-un-hueco", [
      segmentoId,
    ]);
    expect(problema.detail).toContain("un segmento de intervención o de régimen, que no se corrige, se da de baja");
    await e.rechazar(404, CORRIGE, { versionId, caso: "mal-cargado", kmHasta: 20, motivo });
  });

  it("REQ-RED-003: el que termina justo donde empieza el tramo, si ahí no queda ninguno", async () => {
    const { segmentoId } = await cargar("sale-del-borde", "clase", 20, 50);
    await rechazar(pedido("sale-del-borde", [5, 15]), "sale-del-borde", [segmentoId]);
  });

  it("REQ-RED-003 y REQ-RED-006: sale en la misma lista que lo demás que tiene encima el tramo", async () => {
    const { estaciones } = await e.escribir(`${CARGA}/estaciones`, {
      linea: "urquiza",
      estaciones: [
        { tipo: "estacion", nombre: "Parada", ramal: "todo-junto", km: 12, fuente: "PBCP", vigenteDesde: DESDE },
      ],
    });
    const id = await sinTramo("todo-junto", "clase", 22, 26);
    const { errores } = await e.rechazar(409, PROGRESIVAS, pedido("todo-junto", [15, 25]));
    expect(errores.map((x: { campo: string }) => x.campo)).toEqual([
      `estaciones/${estaciones[0].estacionId}`,
      `segmentos-de-capa/${id}`,
    ]);
  });
});

describe("la auditoría y el evento", () => {
  it("REQ-RED-033: dicen los km de antes y de después de cada segmento; el evento, sin el motivo ni quién fue", async () => {
    // Los dos del ramal que se partió: el que se corrió y la parte que quedó.
    const [corrido, quieto] = (await leer("dos-tramos", DIA, "clase")) as [SegmentoPublico, SegmentoPublico];
    expect(await auditoria(corrido.segmentoId)).toMatchObject({
      actor: "usuario:u-concesionario",
      accion: "correr-con-su-tramo",
      antes: { segmentoId: corrido.segmentoId, versiones: [{ kmDesde: 10, kmHasta: 30 }] },
      despues: {
        segmentoId: corrido.segmentoId,
        tramoId: tramos.get("dos-tramos/10"),
        partidoDe: null,
        ...ACTO_DEL_CAMBIO,
        motivo,
        corrimientos: [
          {
            vigenteDesde: DIA,
            vigenteHasta: null,
            antes: { kmDesde: 10, kmHasta: 20 },
            despues: { kmDesde: 5, kmHasta: 15 },
          },
        ],
        versiones: [
          { kmDesde: 10, kmHasta: 20, vigenteHasta: DIA },
          { kmDesde: 5, kmHasta: 15, vigenteDesde: DIA },
        ],
      },
    });
    expect(await auditoria(quieto.segmentoId)).toMatchObject({
      accion: "correr-con-su-tramo",
      antes: { segmentoId: corrido.segmentoId, versiones: [{ kmDesde: 10, kmHasta: 30 }] },
      despues: { partidoDe: corrido.segmentoId, corrimientos: [], versiones: [{ kmDesde: 20, kmHasta: 30 }] },
    });

    const { rows } = await e.base.pool.query(
      "select datos from eventos.outbox where tipo = 'red-ferroviaria.segmentos-de-capa-corridos' and datos ->> 'ramal' = 'dos-tramos'",
    );
    expect(rows).toHaveLength(1);
    expect(rows[0].datos).toMatchObject({
      tramoId: tramos.get("dos-tramos/10"),
      linea: "urquiza",
      vigenteDesde: DIA,
      segmentos: expect.arrayContaining([
        {
          segmentoId: corrido.segmentoId,
          capa: "clase",
          via: "unica",
          partidoDe: null,
          corrimientos: [
            {
              vigenteDesde: DIA,
              vigenteHasta: null,
              antes: { kmDesde: 10, kmHasta: 20 },
              despues: { kmDesde: 5, kmHasta: 15 },
            },
          ],
        },
        { segmentoId: quieto.segmentoId, capa: "clase", via: "unica", partidoDe: corrido.segmentoId, corrimientos: [] },
      ]),
    });
    expect(JSON.stringify(rows[0].datos)).not.toMatch(/remidió|usuario:|u-concesionario|autor|motivo|fundamento/);

    // Quien los consume en orden ya conoce los km nuevos del tramo cuando le llegan los de sus capas.
    const enOrden = await e.base.pool.query(
      "select tipo from eventos.outbox where datos ->> 'tramoId' = $1 and tipo ~ '(progresivas-cambiadas|capa-corridos)$' order by seq",
      [tramos.get("dos-tramos/10")],
    );
    expect(enOrden.rows.map((r) => r.tipo)).toEqual([
      "red-ferroviaria.progresivas-cambiadas",
      "red-ferroviaria.segmentos-de-capa-corridos",
    ]);
  });

  it("REQ-RED-033: si falla la auditoría o el evento de las capas, no queda nada guardado, tampoco el tramo corrido", async () => {
    await cargar("falla-despues", "clase", 10, 30);
    const antes = await guardado("falla-despues");
    for (const [tabla, condicion] of [
      ["auditoria.registro", "new.accion = 'correr-con-su-tramo'"],
      ["eventos.outbox", "new.tipo = 'red-ferroviaria.segmentos-de-capa-corridos'"],
    ] as const) {
      await e.base.pool.query(`
        create function prueba_falla() returns trigger language plpgsql as $$ begin raise exception 'falla de prueba'; end $$;
        create trigger falla_de_prueba before insert on ${tabla} for each row when (${condicion}) execute function prueba_falla()`);
      try {
        const respuesta = await e.pedir("POST", USUARIOS.concesionario, PROGRESIVAS, pedido("falla-despues", [5, 15]));
        expect(respuesta.statusCode, tabla).toBe(500);
      } finally {
        await e.base.pool.query(`drop trigger falla_de_prueba on ${tabla}; drop function prueba_falla()`);
      }
      expect(await guardado("falla-despues"), tabla).toEqual(antes);
    }
    // Sin la falla, el mismo pedido entra.
    await correr("falla-despues", [5, 15]);
    await sinNadaSuelto("falla-despues");
  });
});

describe("dos pedidos a la vez", () => {
  const esperando = async () =>
    (
      await e.base.pool.query<{ n: number }>(
        `select count(*)::int as n from pg_locks l join pg_database d on d.oid = l.database
          where d.datname = current_database() and l.locktype = 'advisory' and not l.granted`,
      )
    ).rows[0]?.n;
  /** Retiene el candado de la línea hasta que los dos pedidos lo esperan, en orden. */
  async function aLaVez(pedidos: [string, object][]) {
    const enCurso = await e.base.db.transaction().execute(async (trx) => {
      await candadoDelActaDeTdP("urquiza").execute(trx);
      const respuestas = [];
      for (const [i, [url, cuerpo]] of pedidos.entries()) {
        respuestas.push(e.pedir("POST", USUARIOS.concesionario, url, cuerpo));
        await expect.poll(esperando, { timeout: 5000 }).toBe(i + 1);
      }
      return { respuestas };
    });
    return (await Promise.all(enCurso.respuestas)).map((r) => r.statusCode);
  }
  const alta = (ramal: Ramal) => ({
    ramal,
    capa: "velocidad",
    kmDesde: 10,
    kmHasta: 20,
    valor: { kmPorHora: 30 },
    vigenteDesde: DESDE,
    fundamento: "Listado",
  });

  it("REQ-RED-008: cargar un segmento mientras se corre el tramo: el que llega primero se corre, el que llega después ya no entra donde no hay tramo", async () => {
    expect(
      await aLaVez([
        [SEGMENTOS, alta("a-la-vez")],
        [PROGRESIVAS, pedido("a-la-vez", [15, 25])],
      ]),
    ).toEqual([201, 201]);
    expect(await kmDe("a-la-vez", DIA)).toEqual([[15, 25]]);
    const desdeElCambio = { ...alta("a-la-vez-2"), vigenteDesde: DIA };
    expect(
      await aLaVez([
        [PROGRESIVAS, pedido("a-la-vez-2", [15, 25])],
        [SEGMENTOS, desdeElCambio],
      ]),
    ).toEqual([201, 422]);
    await sinNadaSuelto("a-la-vez");
    await sinNadaSuelto("a-la-vez-2");
  });

  it("REQ-RED-009: correr el mismo tramo dos veces a la vez: entra una sola y las capas se corren una sola vez", async () => {
    await cargar("a-la-vez-3", "clase", 10, 20);
    const estados = await aLaVez([
      [PROGRESIVAS, pedido("a-la-vez-3", [15, 25])],
      [PROGRESIVAS, pedido("a-la-vez-3", [16, 26])],
    ]);
    // El segundo se armó con los km de antes de correrlo (T1-560).
    expect(estados).toEqual([201, 409]);
    expect(await kmDe("a-la-vez-3", DIA)).toEqual([[15, 25]]);
    await sinNadaSuelto("a-la-vez-3");
  });
});

// Va al final: con el acta confirmada no se carga más nada en la línea.
describe("el Acta de TdP", () => {
  it("REQ-RED-022 y REQ-RED-009: lo congelado no cambia al correr el tramo después, y partir un segmento ya no se puede (409)", async () => {
    const clase = await cargar("con-acta", "clase", 10, 20);
    await cargarRecibida(clase.versionId);
    const enDos = await cargar("con-acta-en-dos", "clase", 10, 30);
    await e.base.db
      .transaction()
      .execute((trx) =>
        registrarActaDeTdP(
          trx as never,
          { linea: "urquiza", fechaDeTdP: DIA, acta: "Acta de TdP 1" },
          { actor: "usuario:u-otro" },
          relojFijo(`${HOY}T15:00:00Z`),
        ),
      );
    const congelado = await inventarioDeInicio(e.base.db, { linea: "urquiza" });
    const elemento = (id: string) => congelado?.contenido.elementos.find((x) => x.clave === `segmento-de-capa/${id}`);
    expect(elemento(clase.segmentoId)).toMatchObject({
      kmDesde: 10,
      kmHasta: 20,
      atributos: { clase: { recibida: "I", actual: "II", exigida: "III" } },
    });

    await correr("con-acta", [15, 25], { actoFecha: JUNIO });
    expect(await kmDe("con-acta", HOY)).toEqual([[15, 25]]);
    expect(await inventarioDeInicio(e.base.db, { linea: "urquiza" })).toEqual(congelado);
    await sinNadaSuelto("con-acta");
    // Sigue siendo el mismo segmento: si después empeora, la comparación con lo congelado lo ve (contrato 9.6.7).
    const [corrido] = (await leer("con-acta", HOY)) as [SegmentoPublico];
    const empeora = { caso: "cambio", vigenteDesde: HOY, valor: { actual: "I" }, motivo };
    await e.escribir(CORRIGE, { versionId: corrido.versionId, ...empeora });
    const { empeorados } = await compararConElInventarioDeInicio(e.base.db, { linea: "urquiza", fecha: HOY });
    expect(empeorados.map((x) => x.clave)).toEqual([`segmento-de-capa/${clase.segmentoId}`]);

    const problema = await rechazar(pedido("con-acta-en-dos", [5, 15]), "con-acta-en-dos", [enDos.segmentoId]);
    expect(problema.errores[0].mensaje).toContain("Acta de TdP");
    // Recortarlo para destrabar el tramo dejaría vía sin clase: después del acta el resto no se puede volver a cargar.
    expect(problema.detail).toContain("Con el Acta de TdP confirmada, no hay que recortar");
    const resto = { capa: "clase", via: "unica", kmDesde: 20, kmHasta: 30, valor: VALORES.clase, vigenteDesde: DESDE };
    const cargado = { ...resto, ramal: "con-acta-en-dos", fundamento: "Listado de clase", motivo };
    expect((await e.rechazar(409, SEGMENTOS, cargado)).codigo).toBe("carga-inicial-cerrada");
  });
});
