// Lo que no se puede esquivar al corregir las capas de la vía, y cómo se corrige la fecha desde la que rigen (T1-444), con
// el rol `crm_app`. HOY es 2026-06-15. Cada caso parte de una base recién importada: los km y las fechas son los del
// anexo III de prueba, clase III y 30 km/h del 231 al 350, y clase IV y 15 km/h del 350 al 500.
import { relojFijo } from "@crm/nucleo";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { SegmentoPublico } from "../aplicacion/capasDelInventario.ts";
import { inventarioDeInicio, registrarActaDeTdP } from "../aplicacion/inventarioDeInicio.ts";
import { crearEntorno, type Entorno, HOY, importacion, RAMALES_DE_URQUIZA, USUARIOS } from "./entorno.test-utils.ts";

const CARGA = "/red/carga-inicial";
const SEGMENTOS = `${CARGA}/segmentos-de-capa`;
const CORRIGE = "/red/correcciones/segmentos-de-capa";
const INICIO = "/red/correcciones/inicio-de-importaciones";
const motivo = "Mal transcripto";
const acto = { acto: "Resolución AC 4/2026", actoFecha: "2026-01-01" };
const DESDE = "2026-01-01";
const MAYO = "2026-05-01";

const anexoIII = (filas: string[], mas: object = {}) => ({
  ...importacion(
    "urquiza",
    "urquiza-anexo3.csv",
    [
      "pagina;fila;ramal;sector;via;km_desde;km_hasta;longitud;toneladas_por_eje;velocidad;clase_actual;intervencion;clase_minima",
      ...filas,
      "",
    ].join("\n"),
  ),
  ...mas,
});
const FILAS = [
  "528;1;UC;Concordia – Federal;;231,000;350,000;119,000;20;30;II;ML;III",
  "528;2;UC;Federal – Garupá;;350,000;500,000;150,000;17;15;I;Renovación;IV",
];

let e: Entorno;
let importacionId: string;
beforeEach(async () => {
  e = await crearEntorno();
  await e.escribir(`${CARGA}/lineas`, { codigo: "urquiza", nombre: "Urquiza" });
  await e.escribir(`${CARGA}/listados-de-ramales`, RAMALES_DE_URQUIZA);
  ({ importacionId } = await e.escribir(`${CARGA}/anexo-iii`, anexoIII(FILAS)));
});
afterEach(() => e?.cerrar());

const leer = async (capa: string, fecha = HOY): Promise<SegmentoPublico[]> =>
  (await e.leer(`/red/segmentos-de-capa?ramal=uc&fecha=${fecha}&capa=${capa}`)).segmentos;
/** El valor de la capa en un km (y una vía) ese día, o `null` si no hay segmento. */
const valorEn = async (capa: string, km: number, fecha = HOY, via = "ascendente") =>
  (await leer(capa, fecha)).find(
    (s) =>
      Math.min(s.kmDesde, s.kmHasta) <= km &&
      km < Math.max(s.kmDesde, s.kmHasta) &&
      (s.via === "unica" || s.via === via),
  )?.valor ?? null;
const versionEn = async (capa: string, kmDesde: number, fecha = HOY) => {
  const s = (await leer(capa, fecha)).find((x) => x.kmDesde === kmDesde);
  if (!s) throw new Error(`no hay segmento de ${capa} que empiece en el km ${kmDesde} el ${fecha}`);
  return s.versionId;
};
const mal = { caso: "mal-cargado", motivo };
const desde = (vigenteDesde: string) => ({ caso: "cambio", vigenteDesde, motivo });
/** Sin el acto responde 422 por el acto y no cambia nada; con el acto, entra. */
async function pideElActo(ruta: string, cuerpo: object) {
  const antes = await e.asentados();
  const { errores } = await e.rechazar(422, ruta, cuerpo);
  expect(errores).toMatchObject([{ campo: "acto" }]);
  expect(await e.asentados()).toEqual(antes);
  return e.escribir(ruta, { ...cuerpo, ...acto });
}
const alta = (capa: string, kmDesde: number, kmHasta: number, valor: object, mas: object = {}) => ({
  ramal: "uc",
  capa,
  kmDesde,
  kmHasta,
  valor,
  vigenteDesde: DESDE,
  fundamento: "Relevamiento",
  ...mas,
});

describe("el acto de la AC no se esquiva con los km ni con la vía", () => {
  it("REQ-RED-009: mover el corte entre dos segmentos cambia la exigida de esos km: pide el acto en los dos pasos", async () => {
    const exigida = async () => (await valorEn("clase", 355)) as { exigida: string };
    expect(await exigida()).toMatchObject({ exigida: "IV" });
    await pideElActo(CORRIGE, { versionId: await versionEn("clase", 350), ...mal, kmDesde: 360 });
    await pideElActo(CORRIGE, { versionId: await versionEn("clase", 231), ...mal, kmHasta: 360 });
    expect(await exigida()).toMatchObject({ exigida: "III" });
  });

  it("REQ-RED-009: cambiar la vía de un segmento con exigida, o sus km desde un día, también pide el acto", async () => {
    await pideElActo(CORRIGE, { versionId: await versionEn("clase", 231), ...mal, via: "ascendente" });
    expect(await valorEn("clase", 240, HOY, "descendente")).toBeNull();
    await pideElActo(CORRIGE, { versionId: await versionEn("clase", 350), ...desde(MAYO), kmHasta: 400 });
    // Sin la exigida no hay nada que cuidar, y dar vuelta los km no cambia qué km son.
    const sinExigida = await e.escribir(SEGMENTOS, alta("clase", 510, 520, { actual: "II" }));
    await e.escribir(CORRIGE, { versionId: sinExigida.versionId, ...mal, kmHasta: 530 });
    await e.escribir(CORRIGE, { versionId: await versionEn("clase", 231), ...mal, kmDesde: 350, kmHasta: 231 });
  });

  it("REQ-RED-009: en un hueco que dejó una corrección, importar otra fila no le cambia la exigida a esos km", async () => {
    const corta = { versionId: await versionEn("clase", 350), ...mal, kmDesde: 360, ...acto };
    await e.escribir(CORRIGE, corta);
    const nueva = (clase: string, fila: number) =>
      anexoIII([`528;${fila};UC;Otra;;350,000;360,000;10,000;;;I;;${clase}`]);
    const { nuevos, informe } = await e.escribir(`${CARGA}/anexo-iii`, nueva("III", 9));
    expect(nuevos).toBe(0);
    expect(informe.entradas).toContainEqual(
      expect.objectContaining({ estado: "rechazada", detalle: expect.stringContaining("acto") }),
    );
    expect(await valorEn("clase", 355)).toBeNull();
    // Por segmento, con el acto; y la misma exigida que tenían entra por la importación.
    await pideElActo(SEGMENTOS, alta("clase", 350, 355, { exigida: "III" }));
    const misma = anexoIII(["528;10;UC;Otra;;355,000;360,000;5,000;;;I;;IV"]);
    expect((await e.escribir(`${CARGA}/anexo-iii`, misma)).nuevos).toBe(1);
  });

  for (const [capa, mayor] of [
    ["velocidad", { kmPorHora: 30 }],
    ["carga-por-eje", { toneladas: 20 }],
  ] as const) {
    it(`REQ-RED-010: ${capa}: extender los km o cambiar la vía desde un día pide el acto; achicarlos o corregirlos no`, async () => {
      // El de 15 km/h y 17 t se achica desde mayo, y el de 30 km/h y 20 t quiere ocupar esos km.
      await e.escribir(CORRIGE, { versionId: await versionEn(capa, 350), ...desde(MAYO), kmDesde: 360 });
      expect(await valorEn(capa, 355)).toBeNull();
      await pideElActo(CORRIGE, { versionId: await versionEn(capa, 231), ...desde(MAYO), kmHasta: 360 });
      expect(await valorEn(capa, 355)).toEqual(mayor);
      await pideElActo(CORRIGE, { versionId: await versionEn(capa, 231), ...desde("2026-06-01"), via: "ascendente" });
      await e.escribir(CORRIGE, { versionId: await versionEn(capa, 360), ...mal, kmHasta: 510 });
    });

    it(`REQ-RED-010: ${capa}: en el hueco que se dejó, un valor mayor pide el acto en el alta y no entra al importar`, async () => {
      await e.escribir(CORRIGE, { versionId: await versionEn(capa, 350), ...desde(MAYO), kmDesde: 360 });
      const columnas = capa === "velocidad" ? ";30" : "20;";
      const fila = anexoIII([`528;9;UC;Otra;;350,000;360,000;10,000;${columnas};;;`], { vigenteDesde: "2026-05-10" });
      expect((await e.escribir(`${CARGA}/anexo-iii`, fila)).nuevos).toBe(0);
      await pideElActo(SEGMENTOS, alta(capa, 350, 355, mayor, { vigenteDesde: "2026-05-10" }));
      const menor = capa === "velocidad" ? { kmPorHora: 10 } : { toneladas: 10 };
      const bajo = await e.escribir(SEGMENTOS, alta(capa, 355, 360, menor, { vigenteDesde: "2026-05-10" }));
      // Y el que entró bajo no sube después como «mal cargado».
      await pideElActo(CORRIGE, { versionId: bajo.versionId, ...mal, valor: mayor });
    });

    it(`REQ-RED-010: ${capa}: lo que bajó un día no vuelve a subir ni a extenderse ese día como «mal cargado» sin el acto`, async () => {
      const [dato] = Object.keys(mayor) as [string];
      const original = await versionEn(capa, 231);
      await e.escribir(CORRIGE, { versionId: original, ...desde(MAYO), valor: { [dato]: 10 }, kmHasta: 340 });
      const bajada = await versionEn(capa, 231);
      await pideElActo(CORRIGE, { versionId: bajada, ...mal, valor: { [dato]: 45 } });
      // Volver a lo que ya regía antes de ese día no es subir.
      await e.escribir(CORRIGE, { versionId: await versionEn(capa, 231), ...mal, valor: { [dato]: 12 }, kmHasta: 345 });
      await e.escribir(CORRIGE, { versionId: await versionEn(capa, 350), ...mal, kmDesde: 370 });
      await pideElActo(CORRIGE, { versionId: await versionEn(capa, 231), ...mal, kmHasta: 370 });
    });
  }
});

describe("la fecha desde la que rige", () => {
  it("REQ-RED-033: una carga o una importación de las capas no rige desde después de hoy (422)", async () => {
    const antes = await e.asentados();
    const manana = { vigenteDesde: "2026-06-16" };
    const activos = importacion("urquiza", "a.csv", "pagina;fila");
    for (const [ruta, cuerpo] of [
      [SEGMENTOS, alta("velocidad", 510, 520, { kmPorHora: 30 }, manana)],
      [`${CARGA}/anexo-iii`, anexoIII(["528;9;UC;Otra;;510,000;520,000;10,000;20;30;II;ML;III"], manana)],
      [`${CARGA}/activos-lineales`, { ...activos, ...manana }],
    ] as [string, object][]) {
      expect((await e.rechazar(422, ruta, cuerpo)).errores, ruta).toMatchObject([{ campo: "vigenteDesde" }]);
    }
    expect(await e.asentados()).toEqual(antes);
    await e.escribir(SEGMENTOS, alta("velocidad", 510, 520, { kmPorHora: 30 }, { vigenteDesde: HOY }));
  });

  it("REQ-RED-033: el inicio mal cargado se corrige para adelante o para atrás, con motivo y sin borrar nada", async () => {
    const cargado = await e.escribir(SEGMENTOS, alta("velocidad", 510, 520, { kmPorHora: 30 }, { vigenteDesde: MAYO }));
    const pedido = { versionId: cargado.versionId, ...mal };
    expect((await e.rechazar(422, CORRIGE, { ...pedido, motivo: " ", inicio: DESDE })).codigo).toBe(
      "motivo-obligatorio",
    );
    await e.rechazar(409, CORRIGE, { ...pedido, inicio: MAYO });
    await e.rechazar(422, CORRIGE, { ...pedido, inicio: "2026-06-16" });
    await e.rechazar(422, CORRIGE, { ...pedido, inicio: "2026-02-30" });
    // El ramal rige desde el 2026-01-01.
    await e.rechazar(422, CORRIGE, { ...pedido, inicio: "2025-12-31" });
    await e.rechazar(422, CORRIGE, { ...pedido, inicio: DESDE, kmHasta: 515 });
    await e.rechazar(422, CORRIGE, { ...pedido, ...desde(MAYO), inicio: DESDE });
    const antes = await e.asentados();
    const atras = await e.escribir(CORRIGE, { ...pedido, inicio: DESDE });
    expect(atras).toMatchObject({
      caso: "mal-cargado",
      corregidos: [{ campo: "inicio", anterior: MAYO, valor: DESDE, vigenteDesde: DESDE, vigenteHasta: null }],
      versiones: [
        { vigenteDesde: DESDE, vigenteHasta: null, valor: { kmPorHora: 30 }, cambio: { fundamento: motivo } },
      ],
    });
    expect(await e.asentados()).toEqual({ eventos: antes.eventos + 1, auditorias: antes.auditorias + 1 });
    expect(await valorEn("velocidad", 515, DESDE)).toEqual({ kmPorHora: 30 });
    await e.escribir(CORRIGE, { versionId: atras.versiones[0].versionId, ...mal, inicio: "2026-06-01" });
    expect(await valorEn("velocidad", 515, "2026-05-31")).toBeNull();
    expect(await valorEn("velocidad", 515, "2026-06-01")).toEqual({ kmPorHora: 30 });
    const { rows } = await e.base.pool.query(
      "select count(*)::int as n from red_ferroviaria.segmentos_de_capa where segmento_id = $1",
      [cargado.segmentoId],
    );
    expect(rows).toEqual([{ n: 3 }]);
  });

  it("REQ-RED-033: el inicio corregido no se encima con otro segmento (409) y descarta los cambios anteriores a él", async () => {
    const [primero] = [await versionEn("velocidad", 231)];
    await e.escribir(CORRIGE, { versionId: primero, ...desde("2026-03-01"), valor: { kmPorHora: 25 } });
    await e.escribir(CORRIGE, {
      versionId: await versionEn("velocidad", 231),
      ...desde(MAYO),
      valor: { kmPorHora: 20 },
    });
    const { versiones } = await e.escribir(CORRIGE, {
      versionId: await versionEn("velocidad", 231),
      ...mal,
      inicio: "2026-04-01",
    });
    expect(versiones.map((v: SegmentoPublico) => [v.valor, v.vigenteDesde, v.vigenteHasta])).toEqual([
      [{ kmPorHora: 25 }, "2026-04-01", MAYO],
      [{ kmPorHora: 20 }, MAYO, null],
    ]);
    // Otro segmento ocupa desde mayo los km que dejó el del 350: con el inicio en enero se encimarían.
    await e.escribir(CORRIGE, { versionId: await versionEn("velocidad", 350), ...desde(MAYO), kmDesde: 360 });
    const otro = await e.escribir(SEGMENTOS, alta("velocidad", 350, 360, { kmPorHora: 5 }, { vigenteDesde: MAYO }));
    await e.rechazar(409, CORRIGE, { versionId: otro.versionId, ...mal, inicio: DESDE });
  });

  it("REQ-RED-009: el inicio de un segmento con exigida pide el acto, para adelante y para atrás", async () => {
    const adelante = { versionId: await versionEn("clase", 231), ...mal, inicio: "2026-03-01" };
    await pideElActo(CORRIGE, adelante);
    await pideElActo(CORRIGE, { versionId: await versionEn("clase", 231), ...mal, inicio: "2026-02-01" });
    expect(await valorEn("clase", 240, "2026-02-01")).toMatchObject({ exigida: "III" });
  });

  it("REQ-RED-033: una importación entera cargada con otra fecha se corrige de una vez, con el acto si trae la exigida", async () => {
    // Uno ya corregido por su cuenta no se toca, y otro con un cambio posterior lo conserva.
    const solo = { versionId: await versionEn("velocidad", 350), ...mal, inicio: "2026-02-01" };
    await e.escribir(CORRIGE, solo);
    await e.escribir(CORRIGE, {
      versionId: await versionEn("velocidad", 231),
      ...desde(MAYO),
      valor: { kmPorHora: 20 },
    });
    const pedido = { importacionId, inicioAnterior: DESDE, inicio: "2026-03-01", motivo };
    expect((await e.rechazar(422, INICIO, { ...pedido, motivo: undefined })).codigo).toBe("motivo-obligatorio");
    await e.rechazar(422, INICIO, { ...pedido, inicio: "2026-06-16", ...acto });
    await e.rechazar(422, INICIO, { ...pedido, inicio: "2025-12-31", ...acto });
    await e.rechazar(409, INICIO, { ...pedido, inicioAnterior: "2026-01-02", ...acto });
    await e.rechazar(409, INICIO, { ...pedido, inicio: DESDE, ...acto });
    await e.rechazar(404, INICIO, { ...pedido, importacionId: "999999", ...acto });
    const deRamales = (await e.leer("/red/importaciones?linea=urquiza&listado=ramales")).importaciones[0].importacionId;
    await e.rechazar(404, INICIO, { ...pedido, importacionId: deRamales, ...acto });
    await e.rechazar(403, INICIO, { ...pedido, ...acto }, USUARIOS.soloU2);
    await e.rechazar(403, INICIO, { ...pedido, ...acto }, USUARIOS.cnrt);
    const antes = await e.asentados();
    // Clase, velocidad, carga por eje e intervención de dos filas, menos la que se corrigió aparte.
    expect(await pideElActo(INICIO, pedido)).toEqual({
      importacionId,
      linea: "urquiza",
      listado: "anexo-iii",
      inicioAnterior: DESDE,
      inicio: "2026-03-01",
      segmentos: 7,
      motivo,
      ...acto,
    });
    expect(await e.asentados()).toEqual({ eventos: antes.eventos + 1, auditorias: antes.auditorias + 1 });
    expect((await e.ultimoEvento())?.tipo).toBe("red-ferroviaria.inicio-de-importacion-corregido");
    for (const capa of ["clase", "carga-por-eje", "intervencion"]) {
      expect(await leer(capa, "2026-02-28"), capa).toEqual([]);
      expect(await leer(capa, "2026-03-01"), capa).toHaveLength(2);
    }
    expect((await leer("velocidad", "2026-02-28")).map((s) => s.kmDesde)).toEqual([350]);
    expect(await valorEn("velocidad", 240, "2026-03-01")).toEqual({ kmPorHora: 30 });
    expect(await valorEn("velocidad", 240)).toEqual({ kmPorHora: 20 });
    // Importar otra vez el archivo no duplica (REQ-RED-004), y la fecha se puede volver a corregir.
    expect((await e.escribir(`${CARGA}/anexo-iii`, anexoIII(FILAS))).nuevos).toBe(0);
    await e.escribir(INICIO, { ...pedido, inicioAnterior: "2026-03-01", inicio: DESDE, ...acto });
    expect(await leer("clase", DESDE)).toHaveLength(2);
  });
});

describe("el acto que respalda un dato que no se corrigió", () => {
  const resolucion = { acto: "Res AC 4/2026", actoFecha: "2026-01-01" };
  const RECIBIDA = `${CARGA}/clase-de-via-recibida`;
  const versionQueEmpieza = async (capa: string, km: number) => {
    const s = (await leer(capa)).find((x) => x.kmDesde === km);
    if (!s) throw new Error(`no hay segmento de ${capa} en el km ${km}`);
    return s;
  };
  /** Qué cambio respalda cada dato de un segmento, por campo. */
  const respaldoDe = (s: Pick<SegmentoPublico, "respaldos">, campo: string) =>
    s.respaldos.find((r) => r.campos.includes(campo));

  it("REQ-RED-009: al cargar la recibida, la exigida conserva su acto, y así se congela", async () => {
    const cargado = await e.escribir(
      SEGMENTOS,
      alta("clase", 510, 520, { exigida: "III" }, { ...resolucion, fundamento: "Anexo de la resolución" }),
    );
    expect(cargado.respaldos).toMatchObject([{ ...resolucion, fundamento: "Anexo de la resolución" }]);
    await e.escribir(RECIBIDA, { versionId: cargado.versionId, recibida: "II", fundamento: "acta" });
    const queda = await versionQueEmpieza("clase", 510);
    expect(queda).toMatchObject({
      valor: { exigida: "III", recibida: "II" },
      cambio: { acto: null, fundamento: "acta" },
    });
    expect(respaldoDe(queda, "valor/exigida")).toMatchObject(resolucion);
    expect(respaldoDe(queda, "valor/recibida")).toMatchObject({ acto: null, fundamento: "acta" });

    // Otra corrección más, de un dato ajeno, tampoco los pierde.
    await e.escribir(CORRIGE, { versionId: queda.versionId, ...desde(MAYO), valor: { actual: "II" } });
    const despues = await versionQueEmpieza("clase", 510);
    expect(respaldoDe(despues, "valor/exigida")).toMatchObject(resolucion);
    expect(respaldoDe(despues, "valor/recibida")).toMatchObject({ fundamento: "acta" });
    expect(respaldoDe(despues, "valor/actual")).toMatchObject({ fundamento: motivo, vigenteDesde: MAYO });
    expect(JSON.stringify(despues)).not.toContain("usuario:");

    await e.base.db
      .transaction()
      .execute((trx) =>
        registrarActaDeTdP(
          trx as never,
          { linea: "urquiza", fechaDeTdP: HOY, acta: "Acta de TdP 1" },
          { actor: "usuario:u-otro" },
          relojFijo(`${HOY}T15:00:00Z`),
        ),
      );
    const congelado = await inventarioDeInicio(e.base.db, { linea: "urquiza" });
    const elemento = congelado?.contenido.elementos.find((x) => x.clave === `segmento-de-capa/${cargado.segmentoId}`);
    expect(elemento?.respaldos).toEqual(despues.respaldos);
    expect(JSON.stringify(congelado?.contenido)).not.toContain("usuario:");
  });

  it("REQ-RED-010: al corregir los km, la suba de la velocidad conserva su acto; si se corrige la velocidad, ya no", async () => {
    const suba = { versionId: await versionEn("velocidad", 231), ...desde(MAYO), valor: { kmPorHora: 45 } };
    await e.escribir(CORRIGE, { ...suba, ...resolucion });
    await e.escribir(CORRIGE, { versionId: await versionEn("velocidad", 231), ...mal, kmHasta: 345 });
    const queda = await versionQueEmpieza("velocidad", 231);
    expect(queda).toMatchObject({ kmHasta: 345, valor: { kmPorHora: 45 }, cambio: { acto: null, fundamento: motivo } });
    expect(respaldoDe(queda, "valor/kmPorHora")).toMatchObject(resolucion);
    expect(respaldoDe(queda, "kmHasta")).toMatchObject({ acto: null, fundamento: motivo });
    // La versión de antes de la suba no toma ese acto.
    const [antes] = await leer("velocidad", "2026-04-30");
    expect(respaldoDe(antes as SegmentoPublico, "valor/kmPorHora")).toMatchObject({ acto: null });

    await e.escribir(CORRIGE, { versionId: queda.versionId, ...mal, valor: { kmPorHora: 40 } });
    const corregida = await versionQueEmpieza("velocidad", 231);
    expect(respaldoDe(corregida, "valor/kmPorHora")).toMatchObject({ acto: null, fundamento: motivo });
    expect(JSON.stringify(corregida)).not.toContain(resolucion.acto);
  });
});

describe("rodeos de más de un paso", () => {
  it("REQ-RED-009: después de correr el inicio para atrás y corregir los km con acto, cambiar solo la clase actual no lo pide", async () => {
    const dato = { versionId: await versionEn("clase", 231), ...mal };
    // Como si se hubiera importado desde marzo.
    await e.escribir(CORRIGE, { ...dato, inicio: "2026-03-01", ...acto });
    const pedido = { importacionId, inicioAnterior: "2026-03-01", inicio: DESDE, motivo, ...acto };
    await e.escribir(INICIO, pedido);
    await e.escribir(CORRIGE, { versionId: await versionEn("clase", 231), ...mal, kmHasta: 345, ...acto });
    await e.escribir(CORRIGE, {
      versionId: await versionEn("clase", 231),
      ...desde(MAYO),
      valor: { actual: "I" },
    });
    expect(await valorEn("clase", 240)).toEqual({ recibida: null, actual: "I", exigida: "III" });
  });

  for (const [capa, dato] of [
    ["velocidad", "kmPorHora"],
    ["carga-por-eje", "toneladas"],
  ] as const) {
    it(`REQ-RED-010: ${capa}: correr el inicio para adelante no esconde el valor menor que regía: subirlo pide el acto`, async () => {
      await e.escribir(CORRIGE, { versionId: await versionEn(capa, 231), ...desde(MAYO), valor: { [dato]: 10 } });
      const sube = async () => ({ versionId: await versionEn(capa, 231), ...mal, valor: { [dato]: 45 } });
      expect((await e.rechazar(422, CORRIGE, await sube())).errores).toMatchObject([{ campo: "acto" }]);
      await e.escribir(CORRIGE, { versionId: await versionEn(capa, 231), ...mal, inicio: MAYO });
      // Ni de a poco: cada suba lleva el suyo.
      await pideElActo(CORRIGE, { versionId: await versionEn(capa, 231), ...mal, valor: { [dato]: 15 } });
      await pideElActo(CORRIGE, await sube());
    });

    it(`REQ-RED-010: ${capa}: descartar los días en que regía menos, corriendo el inicio, también lo pide`, async () => {
      const suba = { versionId: await versionEn(capa, 231), ...desde(MAYO), valor: { [dato]: 45 } };
      await e.escribir(CORRIGE, { ...suba, ...acto });
      await pideElActo(CORRIGE, { versionId: await versionEn(capa, 231), ...mal, inicio: MAYO });
    });

    it(`REQ-RED-010: ${capa}: bajar como «mal cargado» lo de antes no deja una suba sin acto`, async () => {
      await pideElActo(CORRIGE, { versionId: await versionEn(capa, 231), ...mal, valor: { [dato]: 45 } });
      await e.escribir(CORRIGE, { versionId: await versionEn(capa, 231), ...desde(MAYO), valor: { [dato]: 44 } });
      const antes = { versionId: await versionEn(capa, 231, "2026-04-30"), ...mal, valor: { [dato]: 30 } };
      await pideElActo(CORRIGE, antes);
      // Con la suba ya autorizada, bajar otra vez lo de antes no pide otro acto.
      const otra = { versionId: await versionEn(capa, 231, "2026-04-30"), ...mal, valor: { [dato]: 25 } };
      await e.escribir(CORRIGE, otra);
    });

    it(`REQ-RED-010: ${capa}: un hueco no olvida lo que regía aunque antes se haya corrido el inicio`, async () => {
      await e.escribir(CORRIGE, { versionId: await versionEn(capa, 231), ...mal, inicio: MAYO });
      await e.escribir(CORRIGE, { versionId: await versionEn(capa, 231), ...mal, kmHasta: 340 });
      await pideElActo(SEGMENTOS, alta(capa, 340, 350, { [dato]: 45 }, { vigenteDesde: MAYO }));
    });
  }

  // El valor menor puede haber empezado el mismo día que el segmento nuevo, o después: igual rigió en días que ocupa.
  for (const [capa, dato] of [
    ["velocidad", "kmPorHora"],
    ["carga-por-eje", "toneladas"],
  ] as const) {
    /** El del 350 al 500 pasa a 5, desde el principio o desde mayo, y después se achica al 499: queda el hueco 350-499. */
    const dejarHueco = async (cuando: "mismo día" | "después") => {
      const baja = cuando === "después" ? desde(MAYO) : mal;
      await e.escribir(CORRIGE, { versionId: await versionEn(capa, 350), ...baja, valor: { [dato]: 5 } });
      const { versiones } = await e.escribir(CORRIGE, { versionId: await versionEn(capa, 350), ...mal, kmDesde: 499 });
      expect(versiones.map((v: SegmentoPublico) => v.kmDesde)).toEqual(versiones.map(() => 499));
      expect(await valorEn(capa, 400)).toBeNull();
    };
    for (const cuando of ["mismo día", "después"] as const) {
      const cual = `${capa}, el valor menor empieza ${cuando === "después" ? "después" : "el mismo día"}`;
      it(`REQ-RED-010: ${cual}: extender el vecino pide el acto`, async () => {
        await dejarHueco(cuando);
        await pideElActo(CORRIGE, { versionId: await versionEn(capa, 231), ...mal, kmHasta: 499 });
      });

      it(`REQ-RED-010: ${cual}: el alta pide el acto y la importación rechaza la fila; un valor que no pasa entra por segmento, con su RTV`, async () => {
        await dejarHueco(cuando);
        const importar = async (fila: number, km: string, valor: number) =>
          e.escribir(
            `${CARGA}/anexo-iii`,
            anexoIII([`528;${fila};UC;Otra;;${km};10,000;${capa === "velocidad" ? `;${valor}` : `${valor};`};;;`]),
          );
        const { nuevos, informe } = await importar(9, "350,000;360,000", 6);
        expect(nuevos).toBe(0);
        expect(informe.entradas).toContainEqual(
          expect.objectContaining({ estado: "rechazada", detalle: expect.stringContaining("acto") }),
        );
        await pideElActo(SEGMENTOS, alta(capa, 350, 360, { [dato]: 6 }));
        await e.escribir(SEGMENTOS, alta(capa, 360, 370, { [dato]: 5 }));
        // T2-01: tampoco entra por el listado, que no trae al RTV: esos km tuvieron antes otro valor.
        const menor = await importar(10, "370,000;380,000", 5);
        expect(menor.nuevos).toBe(0);
        expect(menor.informe.entradas).toContainEqual(
          expect.objectContaining({ estado: "rechazada", detalle: expect.stringMatching(/por segmento, con su RTV$/) }),
        );
        await e.escribir(SEGMENTOS, alta(capa, 370, 380, { [dato]: 5 }));
      });

      it(`REQ-RED-010: ${cual}: correr el inicio para atrás sobre esos días pide el acto`, async () => {
        await dejarHueco(cuando);
        const nuevo = alta(capa, 350, 360, { [dato]: 30 }, { vigenteDesde: "2026-06-01", ...acto });
        const { versionId } = await e.escribir(SEGMENTOS, nuevo);
        await pideElActo(CORRIGE, { versionId, ...mal, inicio: DESDE });
      });
    }

    it(`REQ-RED-010: ${capa}: declarar mal cargado el valor inicial no esquiva el acto: toda suba lo lleva, y el mensaje dice cuál`, async () => {
      await e.escribir(CORRIGE, { versionId: await versionEn(capa, 231), ...desde(MAYO), valor: { [dato]: 10 } });
      const inicial = { versionId: await versionEn(capa, 231, DESDE), ...mal, valor: { [dato]: 45 } };
      const { errores } = await e.rechazar(422, CORRIGE, inicial);
      expect(errores).toMatchObject([
        { campo: "acto", mensaje: expect.stringContaining("el acto que respalda el correcto") },
      ]);
      await pideElActo(CORRIGE, inicial);
      // Ese acto es por los días hasta mayo: subir los de mayo en adelante pide el suyo.
      await pideElActo(CORRIGE, { versionId: await versionEn(capa, 231), ...mal, valor: { [dato]: 45 } });
      // Ya respaldado, achicarlo o bajarlo no pide otro.
      await e.escribir(CORRIGE, { versionId: await versionEn(capa, 231), ...mal, kmHasta: 340 });
      await e.escribir(CORRIGE, { versionId: await versionEn(capa, 231), ...mal, valor: { [dato]: 40 } });
    });
  }

  it("REQ-RED-010: con el acta ya confirmada, extender el vecino sobre el hueco también pide el acto", async () => {
    await e.base.db
      .transaction()
      .execute((trx) =>
        registrarActaDeTdP(
          trx as never,
          { linea: "urquiza", fechaDeTdP: HOY, acta: "Acta de TdP 1" },
          { actor: "usuario:u-otro" },
          relojFijo(`${HOY}T15:00:00Z`),
        ),
      );
    const baja = { versionId: await versionEn("velocidad", 350), ...desde(MAYO), valor: { kmPorHora: 5 } };
    await e.escribir(CORRIGE, baja);
    await e.escribir(CORRIGE, { versionId: await versionEn("velocidad", 350), ...mal, kmDesde: 499 });
    await pideElActo(CORRIGE, { versionId: await versionEn("velocidad", 231), ...mal, kmHasta: 499 });
  });
});

describe("llevar una suba a más km o a otra vía", () => {
  for (const [capa, dato] of [
    ["velocidad", "kmPorHora"],
    ["carga-por-eje", "toneladas"],
  ] as const) {
    /** 30 desde el principio y 45 desde mayo, con su acto, en km que ningún otro segmento tuvo. */
    const conSuba = async (mas: object = {}) => {
      const cargado = await e.escribir(SEGMENTOS, alta(capa, 510, 520, { [dato]: 30 }, mas));
      const suba = { versionId: cargado.versionId, ...desde(MAYO), valor: { [dato]: 45 } };
      const { versiones } = await e.escribir(CORRIGE, { ...suba, ...acto });
      return versiones.map((v: SegmentoPublico) => v.versionId) as [string, string];
    };
    const ultima = (kmDesde = 510) => versionEn(capa, kmDesde);

    it(`REQ-RED-010: ${capa}: extender como «mal cargado» un segmento que ya tenía una suba pide el acto`, async () => {
      const [primera, segunda] = await conSuba();
      for (const versionId of [primera, segunda]) {
        const { errores } = await e.rechazar(422, CORRIGE, { versionId, ...mal, kmHasta: 560 });
        expect(errores).toMatchObject([{ campo: "acto", mensaje: expect.stringContaining("trae una suba") }]);
      }
      expect(await valorEn(capa, 540)).toBeNull();
      await pideElActo(CORRIGE, { versionId: segunda, ...mal, kmHasta: 560 });
      expect(await valorEn(capa, 540)).toEqual({ [dato]: 45 });
      expect(await valorEn(capa, 540, DESDE)).toEqual({ [dato]: 30 });
    });

    it(`REQ-RED-010: ${capa}: cambiarlo de vía ascendente a única, o a la otra vía y volver, también`, async () => {
      await conSuba({ via: "ascendente" });
      const via = async (a: string) => ({ versionId: await ultima(), ...mal, via: a });
      for (const a of ["unica", "descendente"]) {
        expect((await e.rechazar(422, CORRIGE, await via(a))).errores).toMatchObject([{ campo: "acto" }]);
      }
      await pideElActo(CORRIGE, await via("descendente"));
      expect(await valorEn(capa, 515)).toBeNull();
      await pideElActo(CORRIGE, await via("ascendente"));
      await pideElActo(CORRIGE, await via("unica"));
    });

    it(`REQ-RED-010: ${capa}: achicarlo no lo pide, y volver a extenderlo sí`, async () => {
      await conSuba();
      await e.escribir(CORRIGE, { versionId: await ultima(), ...mal, kmHasta: 512 });
      await pideElActo(CORRIGE, { versionId: await ultima(), ...mal, kmHasta: 520 });
    });

    it(`REQ-RED-010: ${capa}: achicarlo y extender el vecino sobre esos km pide el acto`, async () => {
      await conSuba();
      const vecino = await e.escribir(SEGMENTOS, alta(capa, 520, 530, { [dato]: 45 }));
      await e.escribir(CORRIGE, { versionId: await ultima(), ...mal, kmHasta: 512 });
      await pideElActo(CORRIGE, { versionId: vecino.versionId, ...mal, kmDesde: 512 });
    });

    /** El primero se achica como «mal cargado» y otro ocupa los km 515 a 520 con 45, con un acto que nombra solo esos. */
    const conSubaEnDos = async (mas: object = {}) => {
      const primero = await e.escribir(SEGMENTOS, alta(capa, 510, 520, { [dato]: 30 }, mas));
      await e.escribir(CORRIGE, { versionId: primero.versionId, ...mal, kmHasta: 515 });
      await pideElActo(SEGMENTOS, alta(capa, 515, 520, { [dato]: 45 }, mas));
    };

    it(`REQ-RED-010: ${capa}: si la suba se repartió en dos segmentos, extender el segundo también pide el acto`, async () => {
      await conSubaEnDos();
      const extender = { versionId: await ultima(515), ...mal, kmHasta: 560 };
      const { errores } = await e.rechazar(422, CORRIGE, extender);
      expect(errores).toMatchObject([{ campo: "acto", mensaje: expect.stringContaining("trae una suba") }]);
      expect(await valorEn(capa, 540)).toBeNull();
      await pideElActo(CORRIGE, extender);
      expect(await valorEn(capa, 540)).toEqual({ [dato]: 45 });
    });

    it(`REQ-RED-010: ${capa}: si la suba se repartió en dos segmentos, cambiar de vía el segundo también lo pide`, async () => {
      await conSubaEnDos({ via: "ascendente" });
      for (const via of ["unica", "descendente"]) {
        const { errores } = await e.rechazar(422, CORRIGE, { versionId: await ultima(515), ...mal, via });
        expect(errores).toMatchObject([{ campo: "acto", mensaje: expect.stringContaining("trae una suba") }]);
      }
      await pideElActo(CORRIGE, { versionId: await ultima(515), ...mal, via: "unica" });
    });

    it(`REQ-RED-010: ${capa}: con un vecino que siempre dijo menos en otros km, extender uno sin subas lleva solo el motivo`, async () => {
      await e.escribir(SEGMENTOS, alta(capa, 510, 515, { [dato]: 30 }));
      await e.escribir(SEGMENTOS, alta(capa, 515, 520, { [dato]: 45 }));
      await e.escribir(CORRIGE, { versionId: await ultima(515), ...mal, kmHasta: 560 });
      expect(await valorEn(capa, 540)).toEqual({ [dato]: 45 });
    });

    it(`REQ-RED-010: ${capa}: bajar la suba, extender sin acto y volver a subir pide el acto al subir`, async () => {
      await conSuba();
      await e.escribir(CORRIGE, { versionId: await ultima(), ...mal, valor: { [dato]: 30 } });
      await e.escribir(CORRIGE, { versionId: await ultima(), ...mal, kmHasta: 560 });
      await pideElActo(CORRIGE, { versionId: await ultima(), ...mal, valor: { [dato]: 45 } });
    });

    it(`REQ-RED-010: ${capa}: si la suba entró corrigiendo el valor mal cargado, extenderlo también lo pide, y correr el inicio no lo esconde`, async () => {
      const cargado = await e.escribir(SEGMENTOS, alta(capa, 510, 520, { [dato]: 30 }, { vigenteDesde: MAYO }));
      const subir = { versionId: cargado.versionId, ...mal, valor: { [dato]: 45 } };
      await e.escribir(CORRIGE, { ...subir, ...acto });
      const extender = async () => ({ versionId: await ultima(), ...mal, kmHasta: 560 });
      expect((await e.rechazar(422, CORRIGE, await extender())).errores).toMatchObject([{ campo: "acto" }]);
      // Rige desde antes, y desde mayo un valor apenas menor: ninguna de las dos versiones es más que la de antes.
      await e.escribir(CORRIGE, { versionId: await ultima(), ...mal, inicio: DESDE });
      await e.escribir(CORRIGE, { versionId: await ultima(), ...desde(MAYO), valor: { [dato]: 44 } });
      await pideElActo(CORRIGE, await extender());
    });

    it(`REQ-RED-010: ${capa}: extender o cambiar de vía uno sin subas, donde nunca hubo otro valor, lleva solo el motivo`, async () => {
      const cargado = await e.escribir(SEGMENTOS, alta(capa, 510, 520, { [dato]: 30 }, { via: "ascendente" }));
      await e.escribir(CORRIGE, { versionId: cargado.versionId, ...desde(MAYO), valor: { [dato]: 20 } });
      await e.escribir(CORRIGE, { versionId: await ultima(), ...mal, kmHasta: 560 });
      await e.escribir(CORRIGE, { versionId: await ultima(), ...mal, via: "unica" });
      expect(await valorEn(capa, 540, DESDE, "descendente")).toEqual({ [dato]: 30 });
      expect(await valorEn(capa, 540, HOY, "descendente")).toEqual({ [dato]: 20 });
    });
  }
});

describe("una fila del anexo III que se rechaza porque una capa pide el acto", () => {
  /** Deja libres los km 511 a 512 en las cuatro capas, que antes tuvieron 5 km/h, 5 t y la exigida IV, y nada más. */
  beforeEach(async () => {
    for (const [capa, valor] of [
      ["clase", { recibida: null, actual: "I", exigida: "IV" }],
      ["velocidad", { kmPorHora: 5 }],
      ["carga-por-eje", { toneladas: 5 }],
    ] as const) {
      const { versionId } = await e.escribir(SEGMENTOS, alta(capa, 510, 512, valor, acto));
      await e.escribir(CORRIGE, { versionId, ...mal, kmHasta: 511, ...acto });
    }
  });
  /** Las celdas: toneladas, velocidad, clase actual, intervención y clase mínima. */
  const importar = async (celdas: string) => {
    const fila = anexoIII([`528;9;UC;Otra;;511,000;512,000;1,000;${celdas}`]);
    const { nuevos, informe } = await e.escribir(`${CARGA}/anexo-iii`, fila);
    const rechazada = informe.entradas.find((x: { estado: string }) => x.estado === "rechazada");
    return { nuevos, detalle: (rechazada?.detalle ?? null) as string | null };
  };

  for (const [cual, conTodo, celdas, sinEsa, capa, valor] of [
    ["velocidad", "5;30;I;;IV", "esta celda vacía: velocidad", "5;;I;;IV", "velocidad", { kmPorHora: 30 }],
    [
      "carga por eje",
      "20;5;I;;IV",
      "esta celda vacía: toneladas_por_eje",
      ";5;I;;IV",
      "carga-por-eje",
      { toneladas: 20 },
    ],
    [
      "clase",
      "5;5;I;;III",
      "estas celdas vacías: clase_actual y clase_minima",
      "5;5;;;",
      "clase",
      { recibida: null, actual: "I", exigida: "III" },
    ],
  ] as [string, string, string, string, string, object][]) {
    it(`REQ-RED-008: por la ${cual}, el informe dice cómo seguir, y siguiéndolo entra la fila entera`, async () => {
      const { nuevos, detalle } = await importar(conTodo);
      expect(nuevos).toBe(0);
      expect(detalle).toContain(`volvé a importar la fila con ${celdas}`);
      expect(detalle).toContain("cargá esa capa por segmento, con su acto");
      // Las otras dos capas.
      expect(await importar(sinEsa)).toEqual({ nuevos: 2, detalle: null });
      expect(await valorEn(capa, 511.5)).toBeNull();
      await pideElActo(SEGMENTOS, alta(capa, 511, 512, valor));
      expect(await valorEn(capa, 511.5)).toEqual(valor);
      for (const otra of ["clase", "velocidad", "carga-por-eje"]) {
        expect(await valorEn(otra, 511.5), otra).not.toBeNull();
      }
    });
  }

  it("REQ-RED-008: si la piden dos capas, las nombra juntas; si la fila no trae otra, va directo por segmento", async () => {
    expect((await importar("20;30;I;;IV")).detalle).toContain(
      "volvé a importar la fila con estas celdas vacías: velocidad y toneladas_por_eje, y cargá esas capas por segmento",
    );
    const { detalle } = await importar(";30;;;");
    expect(detalle).toContain("La fila no trae nada más: cargá esa capa por segmento, con su acto");
    expect(detalle).not.toContain("volvé a importar");
  });
});
