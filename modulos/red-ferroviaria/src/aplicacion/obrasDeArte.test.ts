// Inventario de obras de arte contra una base efímera real (ADR 0006), migrada con todo el monorepo (REQ-RED-017 y
// REQ-RED-018, con el informe de carga de REQ-RED-004, el límite de la concesión de REQ-RED-007 y la provincia de
// REQ-RED-020): la importación de los listados del anexo 1, los códigos de estado con su significado, las filas de «eje
// de estación», lo que queda más allá de Garupá, el listado para relevar y la calificación fechada. Los fixtures son
// extractos del anexo 1 (fixtures/obras-de-arte/).
import { readFile } from "node:fs/promises";
import path from "node:path";
import { sql } from "@crm/db";
import { type BaseDePrueba, crearBaseDePrueba } from "@crm/db/pruebas";
import { ErrorDeDominio, relojFijo } from "@crm/nucleo";
import { darDeAltaLinea, darDeAltaRamal } from "@crm/red";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { registrarJurisdiccion } from "./jurisdicciones.ts";
import { registrarLimite } from "./limites.ts";
import {
  calificacionesDeObraDeArte,
  calificarObraDeArte,
  importarObrasDeArte,
  obrasDeArteALaFecha,
  obrasDeArteParaRelevar,
} from "./obrasDeArte.ts";

const RAIZ = path.resolve(import.meta.dirname, "../../../..");
const FIXTURES = path.resolve(import.meta.dirname, "../../fixtures/obras-de-arte");
const ACTOR = { actor: "usuario:vyo-1" };
const RELOJ = relojFijo("2026-06-01T15:00:00Z");

let base: BaseDePrueba;
const archivos: Record<string, string> = {};

async function errorDe(promesa: Promise<unknown>) {
  try {
    await promesa;
  } catch (error) {
    if (error instanceof ErrorDeDominio) return error;
    throw error;
  }
  throw new Error("se esperaba un ErrorDeDominio");
}

const importar = (linea: string, archivo: string, contenido = archivos[archivo] as string) =>
  importarObrasDeArte(base.db, { linea, archivo, contenido, vigenteDesde: "2026-01-01" }, ACTOR);

/** REQ-RED-018: la calificación del inventario inicial (fechada el día de la carga) rige desde el día siguiente. */
const DIA_SIGUIENTE_A_LA_CARGA = "2026-01-02";

const obraEn = async (ramal: string, km: number, fecha = "2026-01-01") => {
  const [obra] = await obrasDeArteALaFecha(base.db, { fecha, ramal, kmDesde: km, kmHasta: km });
  if (!obra) throw new Error(`no hay OdA en ${ramal} km ${km}`);
  return obra;
};

beforeAll(async () => {
  base = await crearBaseDePrueba();
  await base.migrar(RAIZ);
  for (const archivo of ["urquiza-anexo1-p30-38.csv", "san-martin-anexo1-p28-33.csv", "belgrano-anexo1-p57-88.csv"]) {
    archivos[archivo] = await readFile(path.join(FIXTURES, archivo), "utf8");
  }
  await base.db.transaction().execute(async (trx) => {
    await darDeAltaLinea(trx, { codigo: "urquiza", nombre: "Urquiza" });
    await darDeAltaLinea(trx, { codigo: "san-martin", nombre: "San Martín" });
    await darDeAltaLinea(trx, { codigo: "belgrano", nombre: "Belgrano" });
    for (const id of ["uc", "u17"]) await darDeAltaRamal(trx, { id, linea: "urquiza", nombre: id });
    for (const id of ["sm45", "sb"]) await darDeAltaRamal(trx, { id, linea: "san-martin", nombre: id });
    await darDeAltaRamal(trx, { id: "c", linea: "belgrano", nombre: "C" });
  });
  // La jurisdicción del ramal UC: Entre Ríos hasta el km 260 y Corrientes después (T1-04).
  const fuente = "PBCP Urquiza anexo 1, mapa";
  await registrarJurisdiccion(
    base.db,
    { ramal: "uc", kmDesde: 200, kmHasta: 260, provincia: "AR-E", fuente, vigenteDesde: "2026-01-01" },
    ACTOR,
  );
  await registrarJurisdiccion(
    base.db,
    { ramal: "uc", kmDesde: 260, kmHasta: 400, provincia: "AR-W", fuente, vigenteDesde: "2026-01-01" },
    ACTOR,
  );
  // REQ-RED-007: la troncal UC termina en Garupá km 582,400 (PBCP Urquiza anexo 1, p. 22).
  await registrarLimite(
    base.db,
    {
      ramal: "uc",
      km: "582,400",
      tipo: "fin-de-concesion",
      fuente: "PBCP Urquiza anexo 1, p. 22",
      descripcion: "Garupá",
      vigenteDesde: "2026-01-01",
    },
    ACTOR,
  );
});

afterAll(() => base?.cerrar());

describe("importarObrasDeArte", () => {
  it("REQ-RED-017: carga cada OdA con ramal, km, tipo, tablero, longitud o luz, material y estado por componente con su significado", async () => {
    const { importacionId, obrasNuevas, informe } = await importar("san-martin", "san-martin-anexo1-p28-33.csv");
    expect(importacionId).toMatch(/^\d+$/);
    expect(obrasNuevas).toBe(4);
    expect(informe.filas).toEqual({ leidas: 4, cargadas: 4, observadas: 1, rechazadas: 0, referencias: 0 });

    const obra = await obraEn("sb", 130.2, DIA_SIGUIENTE_A_LA_CARGA);
    expect(obra).toEqual({
      obraDeArteId: expect.stringMatching(/^\d+$/),
      linea: "san-martin",
      ramal: "sb",
      km: 130.2,
      tipo: "puente-metalico",
      tablero: "abierto",
      longitud: { sinDato: true, texto: "" },
      luz: 18,
      material: "Acero",
      provincia: { sinDato: true, texto: "" },
      estados: {
        tramo: { texto: "B", codigos: [{ codigo: "B", significado: "bueno" }] },
        pilares: { texto: "R", codigos: [{ codigo: "R", significado: "regular" }] },
        alasYEstribos: { texto: "R", codigos: [{ codigo: "R", significado: "regular" }] },
        general: { texto: "R", codigos: [{ codigo: "R", significado: "regular" }] },
      },
      observaciones: "Corrosión en cajones longitudinales (cotejar)",
      alcance: "concesion",
      vigenteDesde: "2026-01-01",
      origen: { linea: "san-martin", archivo: "san-martin-anexo1-p28-33.csv", pagina: 28, fila: 1 },
      calificacion: {
        calificacionId: expect.stringMatching(/^\d+$/),
        calificacion: "regular",
        valorOriginal: "R",
        fecha: "2026-01-01",
        origen: "inventario-inicial",
        inspector: null,
        observaciones: "PBCP de san-martin, anexo 1, listado de obras de arte (san-martin-anexo1-p28-33.csv)",
      },
    });
    const { rows } = await sql<{ eventos: number; auditorias: number }>`
      select (select count(*)::int from eventos.outbox where tipo = 'red-ferroviaria.obras-de-arte-importadas'
                and datos->>'importacionId' = ${importacionId}) as eventos,
             (select count(*)::int from auditoria.registro
               where recurso = ${`red-ferroviaria.importacion/${importacionId}`}) as auditorias`.execute(base.db);
    expect(rows[0]).toEqual({ eventos: 1, auditorias: 1 });
  });

  it("REQ-RED-017: los códigos de estado de Belgrano (EA, CB, FB, CR, ES) se guardan con su significado", async () => {
    await importar("belgrano", "belgrano-anexo1-p57-88.csv");
    expect((await obraEn("c", 980.3)).estados.tramo).toEqual({
      texto: "B EA",
      codigos: [
        { codigo: "B", significado: "bueno" },
        { codigo: "EA", significado: "eliminar anclas" },
      ],
    });
    expect((await obraEn("c", 990.7)).estados.tramo).toMatchObject({
      codigos: [
        { codigo: "CR", significado: "material corroído" },
        { codigo: "FB", significado: "falta de balasto en cabeceras" },
      ],
    });
    expect((await obraEn("c", 985)).estados.tramo).toMatchObject({
      codigos: [{ codigo: "CB", significado: "completar perfil de balasto" }],
    });
    expect((await obraEn("c", 995)).estados.tramo).toMatchObject({
      codigos: [{ codigo: "ES", significado: "escurrimiento de balasto" }],
    });
  });

  it("REQ-RED-017: las filas de «eje de estación» de Urquiza no se cargan como OdA y quedan como referencia en el informe", async () => {
    const { informe, obrasNuevas } = await importar("urquiza", "urquiza-anexo1-p30-38.csv");
    expect(obrasNuevas).toBe(4);
    expect(informe.filas).toEqual({ leidas: 9, cargadas: 4, observadas: 2, rechazadas: 2, referencias: 3 });
    expect(informe.entradas.map((e) => [e.pagina, e.fila, e.estado, e.motivo])).toEqual([
      [30, 3, "rechazada", "eje-de-estacion"],
      [31, 1, "observada", "provincia-distinta"],
      [31, 2, "rechazada", "sin-ramal"],
      [31, 3, "rechazada", "duplicado"],
      [33, 1, "rechazada", "eje-de-estacion"],
      [34, 1, "observada", "fuera-de-la-concesion"],
      [34, 2, "rechazada", "fuera-de-la-concesion"],
      [34, 2, "rechazada", "eje-de-estacion"],
    ]);
    const kms = (await obrasDeArteALaFecha(base.db, { fecha: "2026-01-01", linea: "urquiza" })).map((o) => o.km);
    expect(kms).toEqual([236.9, 245.3, 265.4, 590]);
  });

  it("REQ-RED-007: una OdA o estación importada más allá de un límite de la concesión se carga marcada «fuera de la concesión» y sale en el informe de carga", async () => {
    const { informe } = await importar("urquiza", "urquiza-anexo1-p30-38.csv");
    expect((await obraEn("uc", 590)).alcance).toBe("fuera-de-la-concesion");
    expect((await obraEn("uc", 236.9)).alcance).toBe("concesion");
    expect(informe.entradas.filter((e) => e.motivo === "fuera-de-la-concesion")).toMatchObject([
      {
        pagina: 34,
        fila: 1,
        detalle: "Queda más allá del límite de la concesión del km 582,400: se carga marcada «fuera de la concesión»",
      },
      {
        pagina: 34,
        fila: 2,
        texto: "34;2;UC;598,199;Eje de estación;;;;;Misiones;;;;;Posadas",
        detalle: "Queda más allá del límite de la concesión del km 582,400: la estación queda afuera",
      },
    ]);
  });

  it("REQ-RED-020: una OdA con provincia distinta de la del tramo sale en el informe de carga y se carga igual", async () => {
    const { informe } = await importar("urquiza", "urquiza-anexo1-p30-38.csv");
    expect(informe.entradas.find((e) => e.motivo === "provincia-distinta")).toMatchObject({
      estado: "observada",
      pagina: 31,
      fila: 1,
      detalle: "El anexo dice Entre Ríos y el km 265,400 del ramal UC cae en Corrientes",
    });
    expect((await obraEn("uc", 265.4)).provincia).toBe("AR-E");
  });

  it("REQ-RED-004: volver a importar el mismo archivo no carga nada y da el mismo informe; la fila ya cargada con otros datos se rechaza", async () => {
    const primera = await importar("san-martin", "san-martin-anexo1-p28-33.csv");
    const segunda = await importar("san-martin", "san-martin-anexo1-p28-33.csv");
    expect(segunda.obrasNuevas).toBe(0);
    expect(segunda.informe).toEqual(primera.informe);
    const cambiado = (archivos["san-martin-anexo1-p28-33.csv"] as string).replace("Acero;;B;R;R;R", "Acero;;B;B;B;B");
    const { informe } = await importar("san-martin", "otro.csv", cambiado);
    expect(informe.entradas.find((e) => e.pagina === 28 && e.fila === 1)).toMatchObject({
      estado: "rechazada",
      motivo: "fila-ya-cargada-con-otros-datos",
    });
    // El ramal de otra línea se rechaza.
    const ajeno = await importar("urquiza", "ajeno.csv", archivos["belgrano-anexo1-p57-88.csv"]);
    expect(new Set(ajeno.informe.entradas.map((e) => e.motivo))).toEqual(new Set(["ramal-de-otra-linea"]));
  });

  it("rechaza una entrada inválida, un archivo sin el encabezado y una línea que no está en la red", async () => {
    expect((await errorDe(importar("urquiza", "", "x"))).codigo).toBe("importacion-invalida");
    expect((await errorDe(importar("urquiza", "x.csv", "a;b\n1;2"))).codigo).toBe("planilla-invalida");
    expect((await errorDe(importar("roca", "x.csv", archivos["urquiza-anexo1-p30-38.csv"]))).estado).toBe(404);
  });
});

describe("obrasDeArteParaRelevar", () => {
  it("REQ-RED-017: un puente sin el dato de tablero abierto o cerrado sale en el listado para relevar", async () => {
    await importar("san-martin", "san-martin-anexo1-p28-33.csv");
    const relevar = await obrasDeArteParaRelevar(base.db, { fecha: "2026-01-01", linea: "san-martin" });
    expect(relevar.find((o) => o.km === 135.7)).toMatchObject({
      ramal: "sb",
      tipo: "puente-de-hormigon",
      campos: [
        { campo: "tablero", texto: "" },
        { campo: "provincia", texto: "" },
      ],
    });
    // La alcantarilla no tiene tablero; el puente con tablero solo debe la provincia (San Martín no la trae).
    expect(relevar.find((o) => o.km === 131.05)?.campos).toEqual([{ campo: "provincia", texto: "" }]);
    expect(relevar.find((o) => o.km === 130.2)?.campos).toEqual([{ campo: "provincia", texto: "" }]);
    // Urquiza no trae la clase de la obra: queda «sin dato» con el texto del anexo, y el tablero también.
    const urquiza = await obrasDeArteParaRelevar(base.db, { fecha: "2026-01-01", linea: "urquiza" });
    expect(urquiza.find((o) => o.km === 245.3)?.campos).toEqual([
      { campo: "tipo", texto: "Obra de arte" },
      { campo: "tablero", texto: "" },
      { campo: "longitud", texto: "Solo menores a 10 mt" },
      { campo: "material", texto: "" },
    ]);
    expect(await obrasDeArteParaRelevar(base.db, { fecha: "2026-01-01", linea: "belgrano" })).toEqual([]);
  });

  it("rechaza una fecha o un km inválidos", async () => {
    expect((await errorDe(obrasDeArteALaFecha(base.db, { fecha: "ayer" }))).codigo).toBe("ubicacion-invalida");
    expect(
      (await errorDe(obrasDeArteALaFecha(base.db, { fecha: "2026-01-01", ramal: "sb", kmDesde: "x", kmHasta: 1 })))
        .codigo,
    ).toBe("km-invalido");
  });
});

describe("calificarObraDeArte", () => {
  it("REQ-RED-018: «MB» del anexo de San Martín se toma como «bueno» y conserva el valor original", async () => {
    expect((await obraEn("sb", 131.05, DIA_SIGUIENTE_A_LA_CARGA)).calificacion).toMatchObject({
      calificacion: "bueno",
      valorOriginal: "MB",
      origen: "inventario-inicial",
    });
    expect((await obraEn("sb", 135.7, DIA_SIGUIENTE_A_LA_CARGA)).calificacion).toMatchObject({
      calificacion: "malo",
      valorOriginal: "M",
    });
    // Sin estado general reconocido no hay calificación inicial.
    expect((await obraEn("sm45", 40, DIA_SIGUIENTE_A_LA_CARGA)).calificacion).toBeNull();
  });

  it("REQ-RED-018: la calificación de una inspección se guarda con fecha, origen e inspector; la vigente a una fecha es la última anterior a ese día", async () => {
    const { obraDeArteId } = await obraEn("sb", 130.2);
    const nueva = await calificarObraDeArte(
      base.db,
      { obraDeArteId, calificacion: "malo", fecha: "2026-03-01", inspector: "Ing. Gómez", observaciones: "Fisuras" },
      ACTOR,
      RELOJ,
    );
    expect(nueva).toEqual({
      calificacionId: expect.stringMatching(/^\d+$/),
      calificacion: "malo",
      valorOriginal: "malo",
      fecha: "2026-03-01",
      origen: "inspeccion",
      inspector: "Ing. Gómez",
      observaciones: "Fisuras",
    });
    expect((await obraEn("sb", 130.2, "2026-02-28")).calificacion?.calificacion).toBe("regular");
    // La inspección del 1 de marzo rige desde el día siguiente: ese día sigue la anterior.
    expect((await obraEn("sb", 130.2, "2026-03-01")).calificacion?.calificacion).toBe("regular");
    expect((await obraEn("sb", 130.2, "2026-03-02")).calificacion?.calificacion).toBe("malo");
    expect((await obraEn("sb", 130.2, "2026-12-31")).calificacion).toMatchObject({ origen: "inspeccion" });
    expect((await calificacionesDeObraDeArte(base.db, { obraDeArteId })).map((c) => c.origen)).toEqual([
      "inventario-inicial",
      "inspeccion",
    ]);
    const { rows } = await sql<{ eventos: number; auditorias: number }>`
      select (select count(*)::int from eventos.outbox where tipo = 'red-ferroviaria.obra-de-arte-calificada'
                and datos->>'obraDeArteId' = ${obraDeArteId}) as eventos,
             (select count(*)::int from auditoria.registro
               where recurso = ${`red-ferroviaria.obra-de-arte/${obraDeArteId}`}) as auditorias`.execute(base.db);
    expect(rows[0]).toEqual({ eventos: 1, auditorias: 1 });
  });

  it("REQ-RED-018: la calificación del inventario inicial no se pisa: una inspección de esa fecha o anterior se rechaza", async () => {
    const { obraDeArteId } = await obraEn("sb", 131.05);
    const datos = { obraDeArteId, calificacion: "R", inspector: "Ing. Gómez" };
    const error = await errorDe(calificarObraDeArte(base.db, { ...datos, fecha: "2026-01-01" }, ACTOR, RELOJ));
    expect(error).toMatchObject({ codigo: "calificacion-invalida", estado: 422 });
    expect((await errorDe(calificarObraDeArte(base.db, { ...datos, fecha: "2026-07-01" }, ACTOR, RELOJ))).codigo).toBe(
      "calificacion-invalida",
    );
    expect(
      (await errorDe(calificarObraDeArte(base.db, { ...datos, obraDeArteId: "999999", fecha: "2026-02-01" }, ACTOR)))
        .estado,
    ).toBe(404);
    expect((await obraEn("sb", 131.05, DIA_SIGUIENTE_A_LA_CARGA)).calificacion).toMatchObject({
      origen: "inventario-inicial",
      valorOriginal: "MB",
    });
    // Una OdA sin calificación inicial se califica con la primera inspección.
    const { obraDeArteId: sinInicial } = await obraEn("sm45", 40);
    await calificarObraDeArte(
      base.db,
      { obraDeArteId: sinInicial, calificacion: "MB", fecha: "2026-01-01", inspector: "Ing. Gómez" },
      ACTOR,
      RELOJ,
    );
    expect((await obraEn("sm45", 40, DIA_SIGUIENTE_A_LA_CARGA)).calificacion).toMatchObject({
      calificacion: "bueno",
      valorOriginal: "MB",
    });
  });
});
