// Importación de las tablas de clase de vía del anexo III contra una base efímera real (ADR 0006), migrada con todo el
// monorepo: cada fila da un segmento por capa con su origen; la clase exigida sale de la columna de la línea; lo que no
// se lee queda «sin dato» y en el informe de carga de T1-05; importar dos veces da el mismo informe y no duplica
// (REQ-RED-008 y REQ-RED-009). Los fixtures son extractos del anexo III (fixtures/anexo-iii/).
import { readFile } from "node:fs/promises";
import path from "node:path";
import { sql } from "@crm/db";
import { type BaseDePrueba, crearBaseDePrueba } from "@crm/db/pruebas";
import { ErrorDeDominio, relojFijo } from "@crm/nucleo";
import { darDeAltaLinea, darDeAltaRamal } from "@crm/red";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { SIN_DATO } from "../dominio/capas.ts";
import { importarAnexoIII } from "./anexoIII.ts";
import { atributosALaFecha, registrarSegmentoDeCapa, segmentosDeCapaALaFecha } from "./capas.ts";

const RAIZ = path.resolve(import.meta.dirname, "../../../..");
const FIXTURES = path.resolve(import.meta.dirname, "../../fixtures/anexo-iii");
const ACTOR = { actor: "usuario:carga-1" };
const VIGENCIA = "2026-07-01";
const RELOJ = relojFijo("2026-07-01T15:00:00Z");

let base: BaseDePrueba;

const fixture = (nombre: string) => readFile(path.join(FIXTURES, nombre), "utf8");

const MINIMA =
  "pagina;fila;ramal;sector;via;km_desde;km_hasta;longitud;toneladas_por_eje;velocidad;clase_actual;intervencion;clase_minima";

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
  importarAnexoIII(base.db, { linea, archivo, contenido, vigenteDesde: VIGENCIA }, ACTOR, RELOJ);

beforeAll(async () => {
  base = await crearBaseDePrueba();
  await base.migrar(RAIZ);
  await base.db.transaction().execute(async (trx) => {
    await darDeAltaLinea(trx, { codigo: "belgrano", nombre: "Belgrano" });
    await darDeAltaLinea(trx, { codigo: "san-martin", nombre: "San Martín" });
    await darDeAltaLinea(trx, { codigo: "urquiza", nombre: "Urquiza" });
    await darDeAltaLinea(trx, { codigo: "roca", nombre: "Roca" });
    for (const ramal of ["c", "f1", "f4", "c31", "c15"])
      await darDeAltaRamal(trx, { id: ramal, linea: "belgrano", nombre: ramal });
    await darDeAltaRamal(trx, { id: "sm", linea: "san-martin", nombre: "Troncal" });
    for (const ramal of ["uc", "ucc", "ux"]) await darDeAltaRamal(trx, { id: ramal, linea: "urquiza", nombre: ramal });
  });
});

afterAll(() => base?.cerrar());

describe("importarAnexoIII", () => {
  it("REQ-RED-008: cada fila da un segmento por capa con su origen; lo que no cierra queda en el informe de carga", async () => {
    const archivo = "Técnico anexo III, p. 527–530";
    const resultado = await importar("urquiza", archivo, await fixture("urquiza-anexo3-p527-530.csv"));
    expect(resultado.informe).toMatchObject({
      archivo,
      linea: "urquiza",
      filas: { leidas: 6, cargadas: 5, observadas: 1, rechazadas: 1 },
      segmentos: { clase: 5, velocidad: 5, "carga-por-eje": 5, superestructura: 0, intervencion: 5, regimen: 0 },
    });
    expect(resultado.segmentosNuevos).toBe(20);
    expect(resultado.informe.entradas.map((e) => [e.archivo, e.pagina, e.fila, e.estado, e.motivo])).toEqual([
      [archivo, 529, 1, "rechazada", "longitud-cero"],
      [archivo, 530, 1, "observada", "longitud-distinta"],
    ]);

    const segmentos = await segmentosDeCapaALaFecha(base.db, { fecha: VIGENCIA, ramal: "uc" });
    expect(segmentos.filter((s) => s.capa === "clase").map((s) => [s.kmDesde, s.kmHasta, s.valor])).toEqual([
      [100, 160, { recibida: null, actual: "III", exigida: "III" }],
      [160, 227, { recibida: null, actual: "IV", exigida: "III" }],
      [227, 380, { recibida: null, actual: "II", exigida: "III" }],
      [380, 410, { recibida: null, actual: "I", exigida: "IV" }],
    ]);
    expect(segmentos.find((s) => s.capa === "intervencion" && s.kmDesde === 380)?.valor).toEqual({
      intervencion: "renovacion",
    });
    expect(segmentos[0]).toMatchObject({
      origen: { tipo: "anexo-iii", linea: "urquiza", archivo, pagina: 527, fila: 1 },
      cambio: { fundamento: expect.stringContaining("anexo III"), autor: "usuario:carga-1", retroactivo: false },
    });

    const importacion = await sql<{ listado: string }>`
      select listado from red_ferroviaria.importaciones where id = ${resultado.importacionId}::bigint`.execute(base.db);
    expect(importacion.rows).toEqual([{ listado: "anexo-iii" }]);
    const eventos = await sql<{ datos: { segmentosNuevos: number } }>`
      select datos from eventos.outbox where tipo = 'red-ferroviaria.anexo-iii-importado'`.execute(base.db);
    expect(eventos.rows.map((e) => e.datos.segmentosNuevos)).toEqual([20]);
  });

  it("REQ-RED-008: importar dos veces el mismo archivo da el mismo informe y no duplica; la fila con otros datos se rechaza", async () => {
    const contenido = await fixture("urquiza-anexo3-p527-530.csv");
    const primera = (
      await sql<{ informe: unknown }>`
      select informe from red_ferroviaria.importaciones where linea = 'urquiza' order by id limit 1`.execute(base.db)
    ).rows[0]?.informe;
    const otra = await importar("urquiza", "Técnico anexo III, p. 527–530", contenido);
    expect(otra.segmentosNuevos).toBe(0);
    expect(otra.informe).toEqual(primera);

    const cambiada = await importar(
      "urquiza",
      "corrección",
      [MINIMA, "527;1;UC;Zárate – San Martín;;100,000;160,000;60,000;20;40;II;Mant.;III"].join("\n"),
    );
    expect(cambiada.informe.entradas.map((e) => [e.fila, e.motivo])).toEqual([[1, "fila-ya-cargada-con-otros-datos"]]);
    expect(cambiada.segmentosNuevos).toBe(0);
  });

  it("REQ-RED-008: rechaza la fila que se superpone con un segmento ya cargado o cuyo ramal no está o es de otra línea", async () => {
    await registrarSegmentoDeCapa(
      base.db,
      {
        capa: "velocidad",
        ramal: "ux",
        kmDesde: 0,
        kmHasta: 10,
        valor: { kmPorHora: 30 },
        vigenteDesde: VIGENCIA,
        fundamento: "Relevamiento",
      },
      ACTOR,
      RELOJ,
    );
    const { informe, segmentosNuevos } = await importar(
      "urquiza",
      "otras filas",
      [
        MINIMA,
        "531;1;UX;;;5;15;10;20;45;III;Mant.;III",
        "531;2;UX;;;15;25;10;;;III;;",
        "531;3;NADA;;;0;10;10;20;45;III;Mant.;III",
        "531;4;C;;;0;10;10;20;45;III;Mant.;III",
      ].join("\n"),
    );
    expect(informe.entradas.map((e) => [e.fila, e.estado, e.motivo])).toEqual([
      [1, "rechazada", "superposicion"],
      [2, "observada", "sin-dato"],
      [3, "rechazada", "ramal-desconocido"],
      [4, "rechazada", "ramal-de-otra-linea"],
    ]);
    expect(segmentosNuevos).toBe(1);
  });

  it("REQ-RED-009: la clase exigida sale de la columna de la línea; la vía renovada en obra queda sin dato de clase actual", async () => {
    const resultado = await importar(
      "belgrano",
      "Técnico anexo III, p. 511–520",
      await fixture("belgrano-anexo3-p511-520.csv"),
    );
    expect(resultado.informe.filas).toEqual({ leidas: 8, cargadas: 6, observadas: 3, rechazadas: 2 });
    expect(resultado.informe.segmentos).toMatchObject({ clase: 6, velocidad: 3, "carga-por-eje": 0, intervencion: 5 });
    // Rosario de la Frontera – Metán: exigida (III) menor que la actual (IV).
    const metan = await atributosALaFecha(base.db, { ramal: "c", km: 975, fecha: VIGENCIA });
    expect(metan.atributos.clase).toMatchObject([{ valor: { recibida: null, actual: "IV", exigida: "III" } }]);
    expect(metan.atributos.intervencion).toMatchObject([{ valor: { intervencion: "mejoramiento-liviano" } }]);
    expect(metan.atributos["carga-por-eje"]).toBe(SIN_DATO);
    // Circunvalar Santa Fe: sin velocidad ni clase actual, exigida IV y vía renovada.
    const circunvalar = await atributosALaFecha(base.db, { ramal: "f4", km: 3, fecha: VIGENCIA });
    expect(circunvalar.atributos.velocidad).toBe(SIN_DATO);
    expect(circunvalar.atributos.clase).toMatchObject([{ valor: { recibida: null, actual: null, exigida: "IV" } }]);
    // F1 descendente.
    const f1 = await atributosALaFecha(base.db, { ramal: "f1", km: 5, fecha: VIGENCIA });
    expect(f1.atributos.velocidad).toMatchObject([{ kmDesde: 11.63, kmHasta: 0.211, valor: { kmPorHora: 15 } }]);
  });

  it("REQ-RED-008: en doble vía carga la ascendente y la descendente como segmentos distintos", async () => {
    const resultado = await importar(
      "san-martin",
      "Técnico anexo III, p. 523–524",
      await fixture("san-martin-anexo3-p523-524.csv"),
    );
    expect(resultado.informe.filas).toEqual({ leidas: 4, cargadas: 4, observadas: 2, rechazadas: 0 });
    expect(resultado.informe.entradas.map((e) => [e.fila, e.motivo])).toEqual([
      [1, "valor-no-reconocido"],
      [2, "valor-no-reconocido"],
      [2, "sin-dato"],
    ]);
    const { atributos } = await atributosALaFecha(base.db, { ramal: "sm", km: 150, fecha: VIGENCIA });
    expect(atributos.clase).toMatchObject([
      { via: "ascendente", valor: { actual: null, exigida: "III" } },
      { via: "descendente", valor: { actual: null, exigida: "III" } },
    ]);
    expect(atributos["carga-por-eje"]).toMatchObject([{ valor: { toneladas: 20 } }, { valor: { toneladas: 20 } }]);
  });

  it("REQ-RED-009: rechaza la línea sin tabla, el encabezado de otra línea y la línea que no existe", async () => {
    expect((await errorDe(importar("roca", "x", MINIMA))).codigo).toBe("importacion-invalida");
    expect((await errorDe(importar("belgrano", "x", MINIMA))).codigo).toBe("planilla-invalida");
    expect((await errorDe(importar("mitre", "x", MINIMA))).estado).toBe(404);
  });
});
