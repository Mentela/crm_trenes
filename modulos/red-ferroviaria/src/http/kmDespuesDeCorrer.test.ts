// Lo que se hace después de correr un tramo compara y copia los km en una misma numeración (T1-517; REQ-RED-003 y REQ-RED-008
// a REQ-RED-011), por la ruta y con `crm_app`. Si no, los días de antes del corrimiento quedan con la clase de otra vía y un
// acta con una de esas fechas la congela (contrato 5.4.2 y 9.6.7). HOY es 2026-06-15. Cada caso usa su propio ramal.
import { relojFijo } from "@crm/nucleo";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { inventarioDeInicio, registrarActaDeTdP } from "../aplicacion/inventarioDeInicio.ts";
import { HOY, importacion } from "./entorno.test-utils.ts";
import {
  ACTIVOS,
  ACTO,
  ANEXO_III,
  CARGA,
  CORRIGE,
  crearEntornoDeNumeraciones,
  DESDE,
  type EntornoDeNumeraciones,
  INICIO,
  motivo,
  PARTE,
  RECIBIDA,
  SEGMENTOS,
} from "./entornoDeNumeraciones.test-utils.ts";

const VISPERA = "2026-04-30";
/** Desde cuándo rigen las progresivas nuevas. */
const DIA = "2026-05-01";
const JUNIO = "2026-06-01";
const mal = { caso: "mal-cargado", motivo };

const UNO = [[10, 20]] as const;
const DOS = [
  [10, 20],
  [20, 30],
] as const;
const RAMALES = {
  "partir-y-recibida": UNO,
  "partir-invertido": UNO,
  "partir-dos-veces": UNO,
  "partir-dos-tramos": DOS,
  "partir-y-correr": DOS,
  "velocidad-recortada-antes": UNO,
  "inicio-para-atras": UNO,
  "inicio-importado": UNO,
  "inicio-separado": DOS,
  "cargar-de-antes": UNO,
  "cargar-encimado": UNO,
  "cargar-separado": DOS,
  "importar-de-antes": DOS,
  "importar-activos": DOS,
  "velocidad-mayor": UNO,
  "carga-mayor-importada": UNO,
  "clase-exigida": UNO,
  "extremo-mal-cargado": UNO,
  "extremo-que-coincide": UNO,
  "extender-separado": DOS,
  "km-de-otro-tramo": DOS,
  "inicio-para-adelante": UNO,
  "baja-de-partes": UNO,
  "con-acta": UNO,
} as const;

let e: EntornoDeNumeraciones;
beforeAll(async () => {
  e = await crearEntornoDeNumeraciones(RAMALES);
});
afterAll(() => e?.cerrar());

/** Sin el acto responde 422 por el acto y no guarda nada. */
async function pideElActo(ruta: string, cuerpo: object) {
  const antes = await e.asentados();
  const { errores } = await e.rechazar(422, ruta, cuerpo);
  expect(errores).toMatchObject([{ campo: "acto" }]);
  expect(await e.asentados()).toEqual(antes);
}
const partir = (versionId: string, km: number) => e.escribir(PARTE, { versionId, km, motivo });
const cargarRecibida = (versionId: string, recibida: string) =>
  e.escribir(RECIBIDA, { versionId, recibida, fundamento: "Relevamiento conjunto, planilla 12" });
const anexoIII = (fila: number, ramal: string, desde: string, hasta: string, largo: string, celdas: string) =>
  importacion(
    "urquiza",
    `urquiza-anexo3-${fila}.csv`,
    [
      "pagina;fila;ramal;sector;via;km_desde;km_hasta;longitud;toneladas_por_eje;velocidad;clase_actual;intervencion;clase_minima",
      `528;${fila};${ramal};A – B;;${desde};${hasta};${largo};${celdas}`,
      "",
    ].join("\n"),
  );

const COLUMNAS_DE_ACTIVOS =
  "pagina;fila;ramal;via;km_desde;km_hasta;longitud;division;corredor;categoria;nombre;conservacion;balasto;perfil_riel;durmientes_por_km;toneladas_por_eje";
const filaDeActivos = (ramal: string, desde: string, hasta: string, largo: string) =>
  `24;1;${ramal};;${desde};${hasta};${largo};5;Troncal;U.(B);A – B;Bueno;Piedra;42,18;1.500;20`;

describe("partir un segmento después de correr", () => {
  it("REQ-RED-009: cada parte es la misma vía todos los días, y la recibida de una no llega a la otra", async () => {
    const r = "partir-y-recibida";
    const s = await e.escribir(SEGMENTOS, e.alta(r, "clase", [10, 20]));
    await e.correr(r, 10, [15, 25], DIA);
    const partido = await partir((await e.en(r, "clase", 15)).versionId, 20);
    expect(partido).toMatchObject({ segmentoId: s.segmentoId, km: 20 });
    await cargarRecibida((await e.en(r, "clase", 15)).versionId, "I");
    await cargarRecibida((await e.en(r, "clase", 20)).versionId, "II");
    expect(await e.dice(r, "clase", HOY, "recibida")).toEqual([
      [15, 20, "I"],
      [20, 25, "II"],
    ]);
    expect(await e.dice(r, "clase", VISPERA, "recibida")).toEqual([
      [10, 15, "I"],
      [15, 20, "II"],
    ]);
    await e.sinNadaSuelto(r);
  });

  it("REQ-RED-009: si el tramo se invirtió, el que lo cubre entero también, aunque sus km sean los mismos", async () => {
    const r = "partir-invertido";
    const s = await e.escribir(SEGMENTOS, e.alta(r, "clase", [10, 20]));
    await e.correr(r, 10, [20, 10], DIA);
    // El km se dice como se lee hoy: el 12 de hoy es el 18 de antes.
    await partir(s.versionId, 12);
    await cargarRecibida((await e.en(r, "clase", 10)).versionId, "I");
    expect(await e.dice(r, "clase", HOY, "recibida")).toEqual([
      [10, 12, "I"],
      [12, 20, null],
    ]);
    expect(await e.dice(r, "clase", VISPERA, "recibida")).toEqual([
      [10, 18, null],
      [18, 20, "I"],
    ]);
    for (const x of await e.segmentos(r, HOY, "clase")) {
      const exigida = x.respaldos.find((y) => y.campos.includes("valor/exigida"));
      expect(exigida, "conserva el acto de la exigida").toMatchObject(ACTO);
    }
    await e.sinNadaSuelto(r);
  });

  it("REQ-RED-009: corrido dos veces y leyendo una versión vieja, el corte cae siempre en el mismo punto de la vía", async () => {
    const r = "partir-dos-veces";
    await e.escribir(SEGMENTOS, e.alta(r, "clase", [10, 20]));
    await e.correr(r, 10, [15, 25], DIA);
    await e.correr(r, 10, [38, 28], JUNIO);
    await partir((await e.en(r, "clase", 10, VISPERA)).versionId, 13);
    const km = async (fecha: string) => (await e.dice(r, "clase", fecha)).map(([a, b]) => [a, b]);
    expect(await km(VISPERA)).toEqual([
      [10, 13],
      [13, 20],
    ]);
    expect(await km(DIA)).toEqual([
      [15, 18],
      [18, 25],
    ]);
    expect(await km(HOY)).toEqual([
      [28, 35],
      [35, 38],
    ]);
    await e.sinNadaSuelto(r);
  });

  it("REQ-RED-009: en el borde de un tramo invertido con el de al lado, el km no es el mismo punto los días de antes (422)", async () => {
    const r = "partir-dos-tramos";
    const s = await e.escribir(SEGMENTOS, e.alta(r, "clase", [10, 30]));
    await e.correr(r, 10, [20, 10], DIA);
    // Los km 15 a 20 de hoy eran del 10 al 15: separados de los del otro tramo.
    const antes = await e.asentados();
    const { errores } = await e.rechazar(422, PARTE, { versionId: s.versionId, km: 15, motivo });
    expect(errores[0]).toMatchObject({ campo: "km" });
    expect(errores[0].mensaje).toContain("20");
    expect(await e.asentados()).toEqual(antes);
    // Partido antes en el borde, sí.
    await partir(s.versionId, 20);
    await partir((await e.en(r, "clase", 12)).versionId, 15);
    expect((await e.dice(r, "clase", VISPERA)).map(([a, b]) => [a, b])).toEqual([
      [10, 15],
      [15, 20],
      [20, 30],
    ]);
    await e.sinNadaSuelto(r);
  });

  it("REQ-RED-003 y REQ-RED-009: si el segundo corrimiento es el que parte el segmento, también lo parte bien los días de antes del primero", async () => {
    const r = "partir-y-correr";
    await e.correr(r, 20, [25, 35], DIA);
    await e.correr(r, 10, [15, 25], DIA);
    const s = await e.escribir(SEGMENTOS, e.alta(r, "clase", [15, 35], { vigenteDesde: DIA }));
    await e.escribir(CORRIGE, { versionId: s.versionId, ...mal, inicio: DESDE, ...ACTO });
    await e.correr(r, 10, [5, 15], JUNIO);
    expect((await e.dice(r, "clase", VISPERA)).map(([a, b]) => [a, b])).toEqual([
      [10, 20],
      [20, 30],
    ]);
    expect((await e.dice(r, "clase", DIA)).map(([a, b]) => [a, b])).toEqual([
      [15, 25],
      [25, 35],
    ]);
    expect((await e.dice(r, "clase", HOY)).map(([a, b]) => [a, b])).toEqual([
      [5, 15],
      [25, 35],
    ]);
    await e.sinNadaSuelto(r);
  });
});

describe("corregir el inicio de un segmento después de correr", () => {
  it("REQ-RED-009 y REQ-RED-033: para que empiece antes del corrimiento, los días de antes van con los km de antes", async () => {
    const r = "inicio-para-atras";
    await e.correr(r, 10, [15, 25], DIA);
    const s = await e.escribir(SEGMENTOS, e.alta(r, "clase", [15, 18], { vigenteDesde: JUNIO }));
    const v = await e.escribir(SEGMENTOS, e.alta(r, "velocidad", [18, 25], { vigenteDesde: JUNIO }));
    await e.escribir(CORRIGE, { versionId: s.versionId, ...mal, inicio: "2026-02-01", ...ACTO });
    await e.escribir(CORRIGE, { versionId: v.versionId, ...mal, inicio: "2026-02-01" });
    expect(await e.dice(r, "clase", VISPERA, "exigida")).toEqual([[10, 13, "III"]]);
    expect(await e.dice(r, "velocidad", VISPERA, "kmPorHora")).toEqual([[13, 20, 30]]);
    for (const dia of [DIA, JUNIO, HOY]) {
      expect(await e.dice(r, "clase", dia, "exigida")).toEqual([[15, 18, "III"]]);
      expect(await e.dice(r, "velocidad", dia, "kmPorHora")).toEqual([[18, 25, 30]]);
    }
    expect(await e.segmentos(r, "2026-01-31")).toEqual([]);
    // Un solo segmento, con una versión por numeración.
    expect((await e.segmentos(r, VISPERA, "clase"))[0]).toMatchObject({
      segmentoId: s.segmentoId,
      vigenteDesde: "2026-02-01",
      vigenteHasta: DIA,
    });
    await e.sinNadaSuelto(r);
  });

  it("REQ-RED-033: el inicio de una importación entera, igual, también el de la intervención", async () => {
    const r = "inicio-importado";
    await e.correr(r, 10, [25, 15], DIA);
    const { importacionId } = await e.escribir(ANEXO_III, {
      ...anexoIII(1, r, "15,000", "18,000", "3,000", "20;30;II;ML;III"),
      vigenteDesde: JUNIO,
    });
    await e.escribir(INICIO, { importacionId, inicioAnterior: JUNIO, inicio: DESDE, motivo, ...ACTO });
    for (const capa of ["clase", "velocidad", "carga-por-eje", "intervencion"]) {
      expect((await e.dice(r, capa, VISPERA)).map(([a, b]) => [a, b])).toEqual([[17, 20]]);
      expect((await e.dice(r, capa, HOY)).map(([a, b]) => [a, b])).toEqual([[15, 18]]);
    }
    await e.sinNadaSuelto(r);
  });

  it("REQ-RED-033: si antes sus km eran dos pedazos separados, no se guarda nada y dice dónde cortarlo (422)", async () => {
    const r = "inicio-separado";
    await e.correr(r, 20, [30, 20], DIA);
    const s = await e.escribir(SEGMENTOS, e.alta(r, "clase", [15, 22], { vigenteDesde: JUNIO }));
    const antes = await e.asentados();
    const pedido = { ...mal, inicio: DESDE, ...ACTO };
    const { errores } = await e.rechazar(422, CORRIGE, { versionId: s.versionId, ...pedido });
    expect(errores[0].campo).toBe("inicio");
    expect(errores[0].mensaje).toContain("20,000");
    expect(await e.asentados()).toEqual(antes);
    await partir(s.versionId, 20);
    await e.escribir(CORRIGE, { versionId: (await e.en(r, "clase", 15)).versionId, ...pedido });
    await e.escribir(CORRIGE, { versionId: (await e.en(r, "clase", 20)).versionId, ...pedido });
    expect((await e.dice(r, "clase", VISPERA)).map(([a, b]) => [a, b])).toEqual([
      [15, 20],
      [28, 30],
    ]);
    await e.sinNadaSuelto(r);
  });
});

describe("cargar una capa que rige desde antes del corrimiento", () => {
  it("REQ-RED-008 y REQ-RED-009: los km van en la numeración del día en que empieza, y desde el corrimiento, en la nueva", async () => {
    const r = "cargar-de-antes";
    await e.correr(r, 10, [15, 25], DIA);
    await e.correr(r, 10, [28, 18], JUNIO);
    for (const capa of ["clase", "velocidad", "carga-por-eje", "superestructura"] as const) {
      const cargado = await e.escribir(SEGMENTOS, e.alta(r, capa, [10, 13]));
      expect(cargado).toMatchObject({ kmDesde: 10, kmHasta: 13, vigenteDesde: DESDE, vigenteHasta: DIA });
      const km = async (dia: string) => (await e.dice(r, capa, dia)).map(([a, b]) => [a, b]);
      expect(await km(VISPERA), capa).toEqual([[10, 13]]);
      expect(await km(DIA), capa).toEqual([[15, 18]]);
      expect(await km(HOY), capa).toEqual([[25, 28]]);
      const [hoy] = await e.segmentos(r, HOY, capa);
      // Como si se hubiera cargado antes de correr: el mismo segmento, y los km nuevos los respalda el acto que corrió el tramo.
      expect(hoy?.segmentoId).toBe(cargado.segmentoId);
      expect(hoy?.respaldos.find((x) => x.campos.includes("kmDesde"))).toMatchObject({ acto: "Nota AC 8/2026" });
      const delValor = hoy?.respaldos.find((x) => x.campos.some((c) => c.startsWith("valor/")));
      expect(delValor).toMatchObject({ fundamento: `Listado de ${capa}` });
    }
    const [asentado] = await e.auditoriaDe(
      `red-ferroviaria.segmento-de-capa/${(await e.segmentos(r, HOY, "clase"))[0]?.segmentoId}`,
    );
    expect(asentado?.despues).toMatchObject({
      kmDesde: 10,
      corrimientos: [
        { vigenteDesde: DIA, vigenteHasta: JUNIO, despues: { kmDesde: 15, kmHasta: 18 } },
        { vigenteDesde: JUNIO, vigenteHasta: null, despues: { kmDesde: 28, kmHasta: 25 } },
      ],
    });
    await e.sinNadaSuelto(r);
  });

  it("REQ-RED-008: se encima con lo que ocupa la misma vía después, y no con lo que tiene el mismo número", async () => {
    const r = "cargar-encimado";
    await e.correr(r, 10, [13, 23], DIA);
    await e.escribir(SEGMENTOS, e.alta(r, "velocidad", [13, 15], { vigenteDesde: JUNIO }));
    // El 13 de antes es el 16 de ahora: esa vía está libre.
    await e.escribir(SEGMENTOS, e.alta(r, "velocidad", [13, 15]));
    // El 11 de antes es el 14 de ahora: ya está cargada.
    const antes = await e.asentados();
    const problema = await e.rechazar(409, SEGMENTOS, e.alta(r, "velocidad", [11, 13]));
    expect(problema.codigo).toBe("segmento-superpuesto");
    expect(await e.asentados()).toEqual(antes);
    await e.sinNadaSuelto(r);
  });

  it("REQ-RED-008: si después sus km quedan separados, se carga en partes: 422 y dice dónde cortarlo", async () => {
    const r = "cargar-separado";
    await e.correr(r, 10, [5, 15], DIA);
    const antes = await e.asentados();
    const { errores } = await e.rechazar(422, SEGMENTOS, e.alta(r, "clase", [10, 30]));
    expect(errores[0].mensaje).toContain("20,000");
    expect(errores[0].mensaje).toContain(DIA);
    expect(await e.asentados()).toEqual(antes);
    await e.escribir(SEGMENTOS, e.alta(r, "clase", [10, 20]));
    await e.escribir(SEGMENTOS, e.alta(r, "clase", [20, 30]));
    expect((await e.dice(r, "clase", HOY)).map(([a, b]) => [a, b])).toEqual([
      [5, 15],
      [20, 30],
    ]);
    await e.sinNadaSuelto(r);
  });

  it("REQ-RED-004 y REQ-RED-008: la importación del anexo III carga cada parte por separado, con su fila, y repetirla no agrega nada", async () => {
    const r = "importar-de-antes";
    await e.correr(r, 10, [5, 15], DIA);
    const archivo = anexoIII(2, r, "10,000", "30,000", "20,000", "20;30;II;ML;III");
    const { nuevos } = await e.escribir(ANEXO_III, archivo);
    expect(nuevos).toBe(8);
    for (const capa of ["clase", "velocidad", "carga-por-eje", "intervencion"]) {
      const km = async (dia: string) => (await e.dice(r, capa, dia)).map(([a, b]) => [a, b]);
      expect(await km(VISPERA), capa).toEqual([
        [10, 20],
        [20, 30],
      ]);
      expect(await km(HOY), capa).toEqual([
        [5, 15],
        [20, 30],
      ]);
    }
    for (const s of await e.segmentos(r, HOY)) expect(s.origen).toMatchObject({ pagina: 528, fila: 2 });
    expect((await e.escribir(ANEXO_III, archivo)).nuevos).toBe(0);
    await e.sinNadaSuelto(r);
  });

  it("REQ-RED-011: la de los activos lineales, igual", async () => {
    const r = "importar-activos";
    await e.correr(r, 20, [30, 20], DIA);
    const archivo = importacion(
      "urquiza",
      "urquiza-activos.csv",
      [COLUMNAS_DE_ACTIVOS, filaDeActivos(r, "22,000", "30,000", "8,000"), ""].join("\n"),
    );
    const respuesta = await e.escribir(ACTIVOS, archivo);
    expect(respuesta.nuevos, JSON.stringify(respuesta)).toBe(1);
    expect((await e.dice(r, "superestructura", VISPERA)).map(([a, b]) => [a, b])).toEqual([[22, 30]]);
    expect((await e.dice(r, "superestructura", HOY)).map(([a, b]) => [a, b])).toEqual([[20, 28]]);
    await e.sinNadaSuelto(r);
  });
});

describe("el acto por lo que ya se cargó en esa vía", () => {
  it("REQ-RED-010: una velocidad mayor donde hubo una menor, recortada antes de correr, lo pide (anexo IV 5.2)", async () => {
    const r = "velocidad-mayor";
    const s = await e.escribir(SEGMENTOS, e.alta(r, "velocidad", [10, 20]));
    await e.escribir(CORRIGE, { versionId: s.versionId, ...mal, kmHasta: 15 });
    await e.correr(r, 10, [30, 40], DIA);
    const mayor = e.alta(r, "velocidad", [35, 40], { vigenteDesde: JUNIO, valor: { kmPorHora: 60 } });
    await pideElActo(SEGMENTOS, mayor);
    // Una igual a la que hubo, no.
    await e.escribir(SEGMENTOS, { ...mayor, valor: { kmPorHora: 30 }, kmDesde: 38 });
    await e.escribir(SEGMENTOS, { ...mayor, kmHasta: 38, ...ACTO });
    await e.sinNadaSuelto(r);
  });

  it("REQ-RED-010: la importación del anexo III no la carga sin él", async () => {
    const r = "carga-mayor-importada";
    const s = await e.escribir(SEGMENTOS, e.alta(r, "carga-por-eje", [10, 20]));
    await e.escribir(CORRIGE, { versionId: s.versionId, ...mal, kmHasta: 15 });
    await e.correr(r, 10, [40, 30], DIA);
    // Lo que se recortó del 15 al 20 es hoy del 30 al 35.
    const { nuevos, informe } = await e.escribir(ANEXO_III, {
      ...anexoIII(3, r, "30,000", "35,000", "5,000", "22;;;;"),
      vigenteDesde: JUNIO,
    });
    expect(nuevos).toBe(0);
    expect(JSON.stringify(informe)).toContain("anexo IV 5.2");
  });

  it("REQ-RED-010: también si lo recortado empezaba después de la fecha del corrimiento y se recortó antes de registrarlo", async () => {
    const r = "velocidad-recortada-antes";
    const s = await e.escribir(SEGMENTOS, e.alta(r, "velocidad", [10, 20], { vigenteDesde: JUNIO }));
    await e.escribir(CORRIGE, { versionId: s.versionId, ...mal, kmHasta: 15 });
    // Rige desde mayo: la versión recortada empezaba en junio, pero nunca pasó a los km nuevos.
    await e.correr(r, 10, [40, 30], DIA);
    const mayor = e.alta(r, "velocidad", [30, 35], { valor: { kmPorHora: 60 }, vigenteDesde: JUNIO });
    await pideElActo(SEGMENTOS, mayor);
    await e.escribir(SEGMENTOS, { ...mayor, ...ACTO });
  });

  it("REQ-RED-009: otra clase exigida en esa vía tampoco entra sin él (contrato 9.6.7)", async () => {
    const r = "clase-exigida";
    const s = await e.escribir(SEGMENTOS, e.alta(r, "clase", [10, 20]));
    await e.escribir(CORRIGE, { versionId: s.versionId, ...mal, kmHasta: 15, ...ACTO });
    await e.correr(r, 10, [30, 40], DIA);
    const { nuevos, informe } = await e.escribir(ANEXO_III, {
      ...anexoIII(4, r, "35,000", "40,000", "5,000", ";;;;IV"),
      vigenteDesde: JUNIO,
    });
    expect(nuevos).toBe(0);
    expect(JSON.stringify(informe)).toContain("La clase exigida no cambia sin un acto de la AC");
  });

  it("REQ-RED-010: en km que antes eran de otro tramo no lo pide: es otra vía", async () => {
    const r = "km-de-otro-tramo";
    await e.escribir(SEGMENTOS, e.alta(r, "velocidad", [10, 20]));
    await e.correr(r, 10, [0, 10], DIA);
    await e.correr(r, 20, [10, 20], DIA);
    const mayor = e.alta(r, "velocidad", [10, 20], { vigenteDesde: JUNIO, valor: { kmPorHora: 60 } });
    await e.escribir(SEGMENTOS, mayor);
    expect(await e.dice(r, "velocidad", HOY, "kmPorHora")).toEqual([
      [0, 10, 30],
      [10, 20, 60],
    ]);
    await e.sinNadaSuelto(r);
  });

  it("REQ-RED-010: correr el inicio hacia adelante, pasado el corrimiento, no lo pide: son los mismos km de vía", async () => {
    const r = "inicio-para-adelante";
    await e.escribir(SEGMENTOS, e.alta(r, "velocidad", [10, 20]));
    await e.correr(r, 10, [15, 25], DIA);
    const { versionId } = await e.en(r, "velocidad", 15);
    await e.escribir(CORRIGE, { versionId, ...mal, inicio: JUNIO });
    expect(await e.segmentos(r, "2026-05-31")).toEqual([]);
    expect(await e.dice(r, "velocidad", HOY, "kmPorHora")).toEqual([[15, 25, 30]]);
    // Y extenderlo después a donde ya llegaba no se confunde con lo que decía el mismo número antes de correr: del 20 al 25
    // de hoy el segmento ya estaba, aunque antes ningún km suyo pasara de 20.
    await e.escribir(CORRIGE, { versionId: (await e.en(r, "velocidad", 15)).versionId, ...mal, kmHasta: 20 });
    await e.escribir(CORRIGE, { versionId: (await e.en(r, "velocidad", 15)).versionId, ...mal, kmHasta: 25 });
    expect(await e.dice(r, "velocidad", HOY, "kmPorHora")).toEqual([[15, 25, 30]]);
    await e.sinNadaSuelto(r);
  });
});

describe("corregir como mal cargado un extremo después de correr", () => {
  it("REQ-RED-009 y REQ-RED-010: llega a las dos numeraciones, cada una con su km", async () => {
    const r = "extremo-mal-cargado";
    await e.escribir(SEGMENTOS, e.alta(r, "clase", [10, 20]));
    await e.escribir(SEGMENTOS, e.alta(r, "velocidad", [10, 20]));
    await e.correr(r, 10, [15, 25], DIA);
    for (const capa of ["clase", "velocidad"] as const) {
      const { versionId } = await e.en(r, capa, 15);
      const corregido = await e.escribir(CORRIGE, { versionId, ...mal, kmHasta: 22, ...ACTO });
      expect(corregido.corregidos).toEqual([
        { campo: "kmHasta", anterior: 25, valor: 22, vigenteDesde: DESDE, vigenteHasta: null },
      ]);
      expect((await e.dice(r, capa, VISPERA)).map(([a, b]) => [a, b])).toEqual([[10, 17]]);
      expect((await e.dice(r, capa, HOY)).map(([a, b]) => [a, b])).toEqual([[15, 22]]);
    }
    await e.sinNadaSuelto(r);
  });

  it("REQ-RED-010: si el tramo se invirtió y un número coincide, no lo confunde", async () => {
    const r = "extremo-que-coincide";
    await e.escribir(SEGMENTOS, e.alta(r, "velocidad", [10, 15]));
    await e.correr(r, 10, [20, 10], DIA);
    // Hoy va del 20 al 15. Lo que estaba mal es el 15: llega solo al 17, que antes era el 13.
    const { versionId, kmHasta } = await e.en(r, "velocidad", 16);
    expect(kmHasta).toBe(15);
    await e.escribir(CORRIGE, { versionId, ...mal, kmHasta: 17 });
    expect(await e.dice(r, "velocidad", VISPERA, "kmPorHora")).toEqual([[10, 13, 30]]);
    expect(await e.dice(r, "velocidad", HOY, "kmPorHora")).toEqual([[17, 20, 30]]);
    await e.sinNadaSuelto(r);
  });

  it("REQ-RED-010: extenderlo a km que los días de antes estaban separados se rechaza sin guardar nada (422)", async () => {
    const r = "extender-separado";
    await e.escribir(SEGMENTOS, e.alta(r, "velocidad", [15, 20]));
    await e.correr(r, 20, [30, 20], DIA);
    const { versionId } = await e.en(r, "velocidad", 16);
    const antes = await e.asentados();
    const { errores } = await e.rechazar(422, CORRIGE, { versionId, ...mal, kmHasta: 22 });
    expect(errores[0].mensaje).toContain("20,000");
    expect(await e.asentados()).toEqual(antes);
  });
});

describe("partir, extender con acto y volver a partir", () => {
  it("REQ-RED-004 y REQ-RED-009: las partes arrastran el acto y no se dan de baja solo con el motivo (409)", async () => {
    const r = "baja-de-partes";
    // Con la clase actual sola: nada pide el acto salvo extenderlo.
    const s = await e.escribir(
      SEGMENTOS,
      e.alta(r, "clase", [10, 18], { valor: { actual: "II" }, acto: undefined, actoFecha: undefined }),
    );
    await partir(s.versionId, 14);
    const segunda = await e.en(r, "clase", 15);
    await e.escribir(CORRIGE, {
      versionId: segunda.versionId,
      caso: "cambio",
      vigenteDesde: "2026-03-01",
      kmHasta: 20,
      motivo,
      ...ACTO,
    });
    await partir((await e.en(r, "clase", 15)).versionId, 16);
    const partes = [await e.en(r, "clase", 15), await e.en(r, "clase", 17)];
    expect(partes.map((p) => [p.kmDesde, p.kmHasta])).toEqual([
      [14, 16],
      [16, 20],
    ]);
    for (const { segmentoId } of partes) {
      const problema = await e.rechazar(409, `${CARGA}/bajas-de-segmentos-de-capa`, { segmentoId, motivo });
      expect(problema.codigo).toBe("elemento-con-dependencias");
    }
  });
});

// Va al final: con el acta confirmada no se carga más nada en la línea.
describe("el Acta de TdP", () => {
  it("REQ-RED-022: con una fecha anterior al corrimiento congela la recibida de cada vía, y corregir después no la cambia", async () => {
    const r = "con-acta";
    await e.escribir(SEGMENTOS, e.alta(r, "clase", [10, 20]));
    await e.correr(r, 10, [15, 25], DIA);
    await partir((await e.en(r, "clase", 15)).versionId, 20);
    await cargarRecibida((await e.en(r, "clase", 15)).versionId, "I");
    await cargarRecibida((await e.en(r, "clase", 20)).versionId, "II");
    await e.base.db
      .transaction()
      .execute((trx) =>
        registrarActaDeTdP(
          trx as never,
          { linea: "urquiza", fechaDeTdP: VISPERA, acta: "Acta de TdP 1" },
          { actor: "usuario:u-otro" },
          relojFijo(`${HOY}T15:00:00Z`),
        ),
      );
    const congelado = await inventarioDeInicio(e.base.db, { linea: "urquiza" });
    const texto = JSON.stringify(congelado);
    expect(texto).toContain('"recibida":"I"');
    // Los km del día del acta, y no los de hoy (15 a 20 y 20 a 25).
    const clases = congelado?.contenido.elementos
      .filter((x) => x.ramal === r && x.atributos.capa === "clase")
      .map((x) => [x.kmDesde, x.kmHasta, (x.atributos.clase as { recibida: string }).recibida])
      .sort(([a], [b]) => Number(a) - Number(b));
    expect(clases).toEqual([
      [10, 15, "I"],
      [15, 20, "II"],
    ]);
    await e.escribir(CORRIGE, { versionId: (await e.en(r, "clase", 15)).versionId, ...mal, kmDesde: 16, ...ACTO });
    expect((await e.dice(r, "clase", VISPERA)).map(([a, b]) => [a, b])).toEqual([
      [11, 15],
      [15, 20],
    ]);
    expect(await inventarioDeInicio(e.base.db, { linea: "urquiza" })).toEqual(congelado);
  });
});
