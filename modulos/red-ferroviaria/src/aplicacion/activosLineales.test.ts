// Importación de los listados de activos lineales como capa de superestructura contra una base efímera real (ADR 0006),
// migrada con todo el monorepo: cada fila da un segmento que conserva todos los campos impresos; lo que el listado no
// informa queda «sin dato» con su texto original y en el informe de carga de T1-05; importar dos veces da el mismo
// informe y no duplica; los km operativos con la superestructura sin dato salen por línea (REQ-RED-011). Los fixtures
// son extractos del anexo 1 (fixtures/activos-lineales/).
import { readFile } from "node:fs/promises";
import path from "node:path";
import { sql } from "@crm/db";
import { type BaseDePrueba, crearBaseDePrueba } from "@crm/db/pruebas";
import { ErrorDeDominio, relojFijo } from "@crm/nucleo";
import { darDeAltaLinea, darDeAltaRamal } from "@crm/red";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { columnasDeActivosLineales } from "../dominio/activosLineales.ts";
import { importarActivosLineales, superestructuraSinDato } from "./activosLineales.ts";
import { registrarSegmentoDeCapa, segmentosDeCapaALaFecha } from "./capas.ts";
import { cambiarSituacion } from "./situacion.ts";
import { registrarTramo } from "./tramos.ts";

const RAIZ = path.resolve(import.meta.dirname, "../../../..");
const FIXTURES = path.resolve(import.meta.dirname, "../../fixtures/activos-lineales");
const ACTOR = { actor: "usuario:carga-1" };
const VIGENCIA = "2026-07-01";
const RELOJ = relojFijo("2026-07-01T15:00:00Z");
const URQUIZA = "PBCP Urquiza anexo 1, p. 24–25";

let base: BaseDePrueba;

const fixture = (nombre: string) => readFile(path.join(FIXTURES, nombre), "utf8");

async function errorDe(promesa: Promise<unknown>) {
  try {
    await promesa;
  } catch (error) {
    if (error instanceof ErrorDeDominio) return error;
    throw error;
  }
  throw new Error("se esperaba un ErrorDeDominio");
}

const importar = (linea: string, archivo: string, contenido: string) =>
  importarActivosLineales(base.db, { linea, archivo, contenido, vigenteDesde: VIGENCIA }, ACTOR, RELOJ);

async function tramo(ramal: string, kmDesde: number, kmHasta: number, linea: string, fila: number) {
  const { tramoId } = await registrarTramo(
    base.db,
    { ramal, kmDesde, kmHasta, origen: { tipo: "anexo-i", linea, pagina: 22, fila }, vigenteDesde: "2026-01-01" },
    ACTOR,
  );
  return tramoId;
}

beforeAll(async () => {
  base = await crearBaseDePrueba();
  await base.migrar(RAIZ);
  await base.db.transaction().execute(async (trx) => {
    await darDeAltaLinea(trx, { codigo: "belgrano", nombre: "Belgrano" });
    await darDeAltaLinea(trx, { codigo: "san-martin", nombre: "San Martín" });
    await darDeAltaLinea(trx, { codigo: "urquiza", nombre: "Urquiza" });
    await darDeAltaLinea(trx, { codigo: "roca", nombre: "Roca" });
    for (const ramal of ["c", "cc"]) await darDeAltaRamal(trx, { id: ramal, linea: "belgrano", nombre: ramal });
    for (const ramal of ["sm45", "sb"]) await darDeAltaRamal(trx, { id: ramal, linea: "san-martin", nombre: ramal });
    for (const ramal of ["uc", "u2", "u34"]) await darDeAltaRamal(trx, { id: ramal, linea: "urquiza", nombre: ramal });
  });
  await tramo("uc", 231, 500, "urquiza", 1);
  await tramo("u2", 3.35, 30, "urquiza", 2);
  // Garupá – Posadas sin operación: no es red operativa y no se releva.
  const sinOperacion = await tramo("uc", 500, 582.4, "urquiza", 3);
  await cambiarSituacion(
    base.db,
    {
      tramoId: sinOperacion,
      situacion: "sin-operacion",
      causa: "Anexo I: sin operación",
      acto: "Acta de toma de posesión",
      actoFecha: "2026-01-01",
      fundamento: "Listado de ramales del anexo I",
    },
    ACTOR,
    RELOJ,
  );
});

afterAll(() => base?.cerrar());

describe("importarActivosLineales", () => {
  it("REQ-RED-011: la importación conserva todos los campos y deja «sin dato» con su texto lo que el listado no informa", async () => {
    const resultado = await importar("urquiza", URQUIZA, await fixture("urquiza-anexo1-p24-25.csv"));
    expect(resultado.informe).toMatchObject({
      archivo: URQUIZA,
      linea: "urquiza",
      filas: { leidas: 4, cargadas: 3, observadas: 2, rechazadas: 1 },
    });
    expect(resultado.segmentosNuevos).toBe(3);
    expect(resultado.informe.entradas.map((e) => [e.pagina, e.fila, e.estado, e.motivo, e.texto])).toEqual([
      [24, 2, "observada", "valor-no-reconocido", expect.stringContaining("No Informa")],
      [25, 1, "observada", "sin-dato", expect.stringContaining("Salto Grande")],
      [25, 2, "rechazada", "longitud-cero", expect.stringContaining("longitud cero")],
    ]);

    const segmentos = await segmentosDeCapaALaFecha(base.db, { fecha: VIGENCIA, linea: "urquiza" });
    expect(segmentos.map((s) => [s.capa, s.ramal, s.kmDesde, s.kmHasta])).toEqual([
      ["superestructura", "u2", 3.35, 22.028],
      ["superestructura", "uc", 231, 350],
      ["superestructura", "uc", 350, 500],
    ]);
    expect(segmentos[1]).toMatchObject({
      valor: {
        division: "5",
        corredor: "Troncal",
        categoria: "U.(B)",
        nombre: "Concordia – Federal (cotejar)",
        conservacion: "Bueno",
        balasto: "Piedra",
        "perfil-riel": "42,18",
        "durmientes-por-km": "1.500",
        "toneladas-por-eje": "20",
      },
      origen: { tipo: "activos-lineales", linea: "urquiza", archivo: URQUIZA, pagina: 24, fila: 1 },
      cambio: { fundamento: expect.stringContaining("activos lineales"), autor: "usuario:carga-1", retroactivo: false },
    });
    expect(segmentos[2]?.valor).toMatchObject({ "toneladas-por-eje": { sinDato: true, texto: "No Informa" } });
    expect(segmentos[0]?.valor).toMatchObject({
      conservacion: { sinDato: true, texto: "" },
      "durmientes-por-km": { sinDato: true, texto: "" },
    });

    const { rows } = await sql<{ listado: string; eventos: number; filas: number }>`
      select i.listado,
             (select count(*)::int from eventos.outbox where tipo = 'red-ferroviaria.activos-lineales-importados'
                and datos->>'importacionId' = ${resultado.importacionId}) as eventos,
             (select count(*)::int from red_ferroviaria.filas_de_activos_lineales
               where importacion_id = ${resultado.importacionId}::bigint) as filas
        from red_ferroviaria.importaciones i where i.id = ${resultado.importacionId}::bigint`.execute(base.db);
    expect(rows).toEqual([{ listado: "activos-lineales", eventos: 1, filas: 3 }]);
  });

  it("REQ-RED-011: importar dos veces el mismo archivo da el mismo informe y no duplica; la fila con otros datos se rechaza", async () => {
    const contenido = await fixture("urquiza-anexo1-p24-25.csv");
    const primera = (
      await sql<{ informe: unknown }>`
      select informe from red_ferroviaria.importaciones where linea = 'urquiza' order by id limit 1`.execute(base.db)
    ).rows[0]?.informe;
    const otra = await importar("urquiza", URQUIZA, contenido);
    expect(otra.segmentosNuevos).toBe(0);
    expect(otra.informe).toEqual(primera);

    const cambiada = await importar(
      "urquiza",
      "corrección",
      [
        columnasDeActivosLineales("urquiza").join(";"),
        "24;1;UC;;231,000;350,000;119,000;5;Troncal;U.(B);Concordia – Federal;Malo;Piedra;42,18;1.500;20",
      ].join("\n"),
    );
    expect(cambiada.informe.entradas.map((e) => [e.fila, e.motivo])).toEqual([[1, "fila-ya-cargada-con-otros-datos"]]);
    expect(cambiada.segmentosNuevos).toBe(0);
  });

  it("REQ-RED-011: rechaza la fila cuyo ramal no está o es de otra línea, y la que se superpone con un segmento cargado", async () => {
    await registrarSegmentoDeCapa(
      base.db,
      {
        capa: "superestructura",
        ramal: "cc",
        kmDesde: 700,
        kmHasta: 710,
        valor: { balasto: "Piedra" },
        vigenteDesde: VIGENCIA,
        fundamento: "Relevamiento de la transición",
      },
      ACTOR,
      RELOJ,
    );
    const contenido = `${await fixture("belgrano-anexo1-p24.csv")}24;6;SB;;0,000;5,000;5,000;Otra línea;Operativo;Madera;Clavo;25 kg/m;10 m;Tierra;14,5\n`;
    const resultado = await importar("belgrano", "PBCP Belgrano anexo 1, p. 24", contenido);
    expect(resultado.segmentosNuevos).toBe(2);
    expect(resultado.informe.entradas.filter((e) => e.estado === "rechazada").map((e) => [e.fila, e.motivo])).toEqual([
      [3, "superposicion"],
      [4, "ramal-desconocido"],
      [5, "sin-ramal"],
      [6, "ramal-de-otra-linea"],
    ]);
    const c = await segmentosDeCapaALaFecha(base.db, { fecha: VIGENCIA, ramal: "c", capa: "superestructura" });
    expect(c.map((s) => s.valor["largo-barra" as never])).toEqual(["RLS", { sinDato: true, texto: "No Informa" }]);
  });

  it("REQ-RED-011: rechaza una línea sin listado, una que no está en la red y un archivo sin el encabezado de la línea", async () => {
    expect((await errorDe(importar("roca", "x", "pagina;fila"))).codigo).toBe("importacion-invalida");
    expect((await errorDe(importar("mitre", "x", "pagina;fila"))).codigo).toBe("no-encontrado");
    const sanMartin = await fixture("san-martin-anexo1-p26.csv");
    expect((await errorDe(importar("urquiza", "x", sanMartin))).codigo).toBe("planilla-invalida");
    const resultado = await importar("san-martin", "PBCP San Martín anexo 1, p. 26", sanMartin);
    expect(resultado.segmentosNuevos).toBe(3);
    const vias = await segmentosDeCapaALaFecha(base.db, { fecha: VIGENCIA, ramal: "sm45" });
    expect(vias.map((s) => s.via)).toEqual(["ascendente", "descendente"]);
  });
});

describe("superestructuraSinDato", () => {
  it("REQ-RED-011: el listado de segmentos operativos con superestructura sin dato sale por línea con sus km", async () => {
    const [urquiza] = await superestructuraSinDato(base.db, { fecha: VIGENCIA, linea: "urquiza" });
    expect(urquiza).toEqual({
      linea: "urquiza",
      // u2: 3,350 a 22,028 sin conservación ni durmientes por km (18,678) y 22,028 a 30 sin segmento (7,972);
      // uc: 350 a 500 sin carga por eje (150). Garupá – Posadas está sin operación: no se releva.
      km: 176.65,
      segmentos: [
        expect.objectContaining({
          ramal: "u2",
          kmDesde: 3.35,
          kmHasta: 22.028,
          motivo: "campos-sin-dato",
          camposSinDato: [
            { campo: "durmientes-por-km", texto: "" },
            { campo: "conservacion", texto: "" },
          ],
        }),
        expect.objectContaining({ ramal: "u2", kmDesde: 22.028, kmHasta: 30, motivo: "sin-segmento", via: null }),
        expect.objectContaining({
          ramal: "uc",
          kmDesde: 350,
          kmHasta: 500,
          motivo: "campos-sin-dato",
          camposSinDato: [{ campo: "toneladas-por-eje", texto: "No Informa" }],
        }),
      ],
    });
    expect((await errorDe(superestructuraSinDato(base.db, { fecha: "ayer" }))).codigo).toBe("ubicacion-invalida");
  });
});
