// Estaciones, apeaderos, puertos y patios con sus coordenadas del anexo 2 contra una base efímera real (ADR 0006),
// migrada con todo el monorepo (REQ-RED-012). La estación como punto es de `plataforma/red`; el módulo guarda sus
// atributos con el id de `red.estaciones` (ADR 0009 §1).
import path from "node:path";
import { sql } from "@crm/db";
import { type BaseDePrueba, crearBaseDePrueba } from "@crm/db/pruebas";
import { ErrorDeDominio } from "@crm/nucleo";
import { cambiarKmDeEstacion, darDeAltaLinea, darDeAltaRamal } from "@crm/red";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { DatosDePunto } from "../dominio/puntos.ts";
import { importarCoordenadasDelAnexo2 } from "./anexo2.ts";
import { puntosALaFecha, registrarPunto } from "./puntos.ts";

const RAIZ = path.resolve(import.meta.dirname, "../../../..");
const ACTOR = { actor: "usuario:vyo-1" };
const ANEXO_1 = "PBCP Urquiza anexo 1, p. 27";

let base: BaseDePrueba;

async function errorDe(promesa: Promise<unknown>) {
  try {
    await promesa;
  } catch (error) {
    if (error instanceof ErrorDeDominio) return error;
    throw error;
  }
  throw new Error("se esperaba un ErrorDeDominio");
}

const punto = (cambios: Partial<DatosDePunto> = {}): DatosDePunto => ({
  tipo: "estacion",
  nombre: "Concordia",
  ramal: "u-troncal",
  km: 237.5,
  fuente: ANEXO_1,
  vigenteDesde: "2026-01-01",
  ...cambios,
});

// Planilla de prueba con la forma del anexo 2 (datos inventados para el test, no son del pliego).
const ANEXO_2 = [
  "pagina;fila;nombre;ramal;latitud;longitud",
  `55;1;CONCORDIA;U Troncal;31°23'30" S;58°01'12" O`,
  `55;2;BASAVILBASO;U Troncal;32°22'S;58°52,5'O`,
  `55;3;LA PAZ;U Troncal;31°61'00" S;59°38'W`,
  `55;4;FEDERAL;U Troncal;30°57'S;58°47'O`,
  `55;5;GARUPA;Otro;27°29'S;55°49'O`,
].join("\n");

beforeAll(async () => {
  base = await crearBaseDePrueba();
  await base.migrar(RAIZ);
  await base.db.transaction().execute(async (trx) => {
    await darDeAltaLinea(trx, { codigo: "urquiza", nombre: "Urquiza" });
    await darDeAltaLinea(trx, { codigo: "belgrano", nombre: "Belgrano" });
    await darDeAltaRamal(trx, { id: "u-troncal", linea: "urquiza", nombre: "Troncal" });
    await darDeAltaRamal(trx, { id: "otro", linea: "belgrano", nombre: "Otro" });
  });
});

afterAll(() => base?.cerrar());

describe("registrarPunto", () => {
  it("REQ-RED-012: registra la estación en plataforma/red y sus atributos en el módulo, la audita y publica el evento", async () => {
    const registrado = await registrarPunto(base.db, punto(), ACTOR);
    expect(registrado).toEqual({
      estacionId: expect.stringMatching(/^\d+$/),
      linea: "urquiza",
      ramal: "u-troncal",
      tipo: "estacion",
      nombre: "Concordia",
      km: 237.5,
      limitesDePatio: null,
      fuente: ANEXO_1,
      vigenteDesde: "2026-01-01",
      vigenteHasta: null,
      coordenadas: null,
    });
    const { rows } = await sql<{ estaciones: number; eventos: number; auditorias: number }>`
      select (select count(*)::int from red.estaciones where id = ${registrado.estacionId}::bigint
                and nombre = 'Concordia') as estaciones,
             (select count(*)::int from eventos.outbox where tipo = 'red-ferroviaria.punto-registrado'
                and datos->>'estacionId' = ${registrado.estacionId}) as eventos,
             (select count(*)::int from auditoria.registro
               where recurso = ${`red-ferroviaria.punto/${registrado.estacionId}`}) as auditorias`.execute(base.db);
    expect(rows[0]).toEqual({ estaciones: 1, eventos: 1, auditorias: 1 });
  });

  it("REQ-RED-012: cada punto tiene tipo, nombre, ramal y km; un patio, además, los km de inicio y fin de su límite", async () => {
    await registrarPunto(base.db, punto({ tipo: "apeadero", nombre: "Basavilbaso", km: 278 }), ACTOR);
    await registrarPunto(base.db, punto({ tipo: "puerto", nombre: "Puerto Ibicuy", km: 150 }), ACTOR);
    await registrarPunto(
      base.db,
      punto({
        tipo: "patio",
        nombre: "Patio Concordia",
        km: 238,
        limitesDePatio: { kmInicio: 237.8, kmFin: "238,900" },
      }),
      ACTOR,
    );
    const puntos = await puntosALaFecha(base.db, { fecha: "2026-02-01", ramal: "u-troncal" });
    expect(puntos.map((p) => [p.tipo, p.nombre, p.ramal, p.km, p.limitesDePatio])).toEqual([
      ["puerto", "Puerto Ibicuy", "u-troncal", 150, null],
      ["estacion", "Concordia", "u-troncal", 237.5, null],
      ["patio", "Patio Concordia", "u-troncal", 238, { kmInicio: 237.8, kmFin: 238.9 }],
      ["apeadero", "Basavilbaso", "u-troncal", 278, null],
    ]);
    expect(await puntosALaFecha(base.db, { fecha: "2026-02-01", tipo: "patio" })).toHaveLength(1);
  });

  it("REQ-RED-012: el km del punto es el que regía a la fecha (plataforma/red lo versiona)", async () => {
    const { estacionId } = await registrarPunto(base.db, punto({ nombre: "Villaguay", km: 300 }), ACTOR);
    await base.db
      .transaction()
      .execute((trx) => cambiarKmDeEstacion(trx, { estacion: estacionId, km: 300.25, vigenteDesde: "2026-07-01" }));
    const enLaFecha = async (fecha: string) =>
      (await puntosALaFecha(base.db, { fecha, ramal: "u-troncal" })).find((p) => p.estacionId === estacionId);
    expect(await enLaFecha("2026-06-30")).toMatchObject({ km: 300, vigenteHasta: "2026-07-01" });
    expect(await enLaFecha("2026-07-01")).toMatchObject({ km: 300.25, vigenteDesde: "2026-07-01" });
    expect(await enLaFecha("2025-12-31")).toBeUndefined();
  });

  it("rechaza un punto inválido, un ramal que no está en la red y un nombre repetido en el ramal", async () => {
    expect(await errorDe(registrarPunto(base.db, punto({ tipo: "patio" }), ACTOR))).toMatchObject({
      codigo: "punto-invalido",
      estado: 422,
    });
    expect(await errorDe(registrarPunto(base.db, punto({ ramal: "no-existe" }), ACTOR))).toMatchObject({ estado: 404 });
    expect(await errorDe(registrarPunto(base.db, punto(), ACTOR))).toMatchObject({ estado: 409 });
    expect((await errorDe(puntosALaFecha(base.db, { fecha: "ayer" }))).codigo).toBe("ubicacion-invalida");
  });
});

describe("importarCoordenadasDelAnexo2", () => {
  const importar = () =>
    importarCoordenadasDelAnexo2(
      base.db,
      { linea: "urquiza", archivo: "urquiza-anexo2-p55.csv", contenido: ANEXO_2, vigenteDesde: "2026-01-01" },
      ACTOR,
    );

  it("REQ-RED-012: convierte las coordenadas DMS del anexo 2 a decimales y las guarda junto a las originales", async () => {
    const resultado = await importar();
    expect(resultado.coordenadasNuevas).toBe(2);
    const concordia = (await puntosALaFecha(base.db, { fecha: "2026-02-01", ramal: "u-troncal" })).find(
      (p) => p.nombre === "Concordia",
    );
    expect(concordia?.coordenadas).toEqual({
      latitud: -31.391667,
      longitud: -58.02,
      latitudOriginal: `31°23'30" S`,
      longitudOriginal: `58°01'12" O`,
      origen: { linea: "urquiza", archivo: "urquiza-anexo2-p55.csv", pagina: 55, fila: 1 },
    });
    const { rows } = await sql<{ eventos: number }>`
      select count(*)::int as eventos from eventos.outbox
       where tipo = 'red-ferroviaria.coordenadas-del-anexo-2-importadas'
         and datos->>'importacionId' = ${resultado.importacionId}`.execute(base.db);
    expect(rows[0]?.eventos).toBe(1);
  });

  it("REQ-RED-012: una conversión inválida, una estación que no está en la red y un ramal ajeno quedan en el informe", async () => {
    const { informe } = await importar();
    // Es la segunda importación del mismo archivo: da el mismo informe (las dos filas cargadas siguen contando).
    expect(informe.filas).toEqual({ leidas: 5, cargadas: 2, observadas: 0, rechazadas: 3 });
    expect(informe.entradas.map((e) => [e.fila, e.estado, e.motivo])).toEqual([
      [3, "rechazada", "coordenada-invalida"],
      [4, "rechazada", "punto-desconocido"],
      [5, "rechazada", "ramal-de-otra-linea"],
    ]);
    expect(informe.entradas[0]).toMatchObject({
      archivo: "urquiza-anexo2-p55.csv",
      pagina: 55,
      texto: `55;3;LA PAZ;U Troncal;31°61'00" S;59°38'W`,
    });
  });

  it("REQ-RED-004: volver a importar el mismo archivo no carga nada y una fila con otros datos no pisa la cargada", async () => {
    const otra = await importarCoordenadasDelAnexo2(
      base.db,
      {
        linea: "urquiza",
        archivo: "urquiza-anexo2-corregido.csv",
        contenido: [
          "pagina;fila;nombre;ramal;latitud;longitud",
          `56;1;CONCORDIA;U Troncal;31°23'31" S;58°01'12" O`,
        ].join("\n"),
        vigenteDesde: "2026-01-01",
      },
      ACTOR,
    );
    expect(otra.coordenadasNuevas).toBe(0);
    expect(otra.informe.entradas.map((e) => e.motivo)).toEqual(["duplicado"]);
    const cambiada = await importarCoordenadasDelAnexo2(
      base.db,
      {
        linea: "urquiza",
        archivo: "urquiza-anexo2-p55.csv",
        contenido: ANEXO_2.replace(`58°52,5'O`, `58°52,6'O`),
        vigenteDesde: "2026-01-01",
      },
      ACTOR,
    );
    expect(cambiada.informe.entradas.map((e) => [e.fila, e.motivo])).toContainEqual([
      2,
      "fila-ya-cargada-con-otros-datos",
    ]);
  });

  it("rechaza una línea que no está en la red y una entrada inválida", async () => {
    expect(
      await errorDe(
        importarCoordenadasDelAnexo2(
          base.db,
          { linea: "mitre", archivo: "a.csv", contenido: ANEXO_2, vigenteDesde: "2026-01-01" },
          ACTOR,
        ),
      ),
    ).toMatchObject({ estado: 404 });
    expect(
      await errorDe(
        importarCoordenadasDelAnexo2(
          base.db,
          { linea: "urquiza", archivo: "", contenido: ANEXO_2, vigenteDesde: "2026-01-01" },
          ACTOR,
        ),
      ),
    ).toMatchObject({ codigo: "importacion-invalida" });
  });
});
