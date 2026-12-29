// Inventario de pasos a nivel contra una base efímera real (ADR 0006), migrada con todo el monorepo (REQ-RED-013 y
// REQ-RED-020, con el informe de carga de REQ-RED-004): la importación de los listados del anexo 1, la provincia
// contra la jurisdicción del km, el listado de un tramo, el listado para relevar, el cambio con fecha de la protección
// y la zona urbana y los PaN cercanos. Los fixtures son extractos del anexo 1 (fixtures/pasos-a-nivel/).
import { readFile } from "node:fs/promises";
import path from "node:path";
import { sql } from "@crm/db";
import { type BaseDePrueba, crearBaseDePrueba } from "@crm/db/pruebas";
import { ErrorDeDominio, relojFijo } from "@crm/nucleo";
import { darDeAltaLinea, darDeAltaRamal } from "@crm/red";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { completarDatosFijosDePasoANivel } from "./datosFijosDePaso.ts";
import { registrarJurisdiccion } from "./jurisdicciones.ts";
import {
  cambiarAtributosDePasoANivel,
  importarPasosANivel,
  pasosANivelALaFecha,
  pasosANivelCercanos,
  pasosANivelSinDato,
  versionesDelPasoANivel,
} from "./pasosANivel.ts";

const RAIZ = path.resolve(import.meta.dirname, "../../../..");
const FIXTURES = path.resolve(import.meta.dirname, "../../fixtures/pasos-a-nivel");
const ACTOR = { actor: "usuario:vyo-1" };
const RELOJ = relojFijo("2026-01-01T15:00:00Z");
/** El reloj del día del cambio: así no es retroactivo. */
const relojDel = (fecha: string) => relojFijo(`${fecha}T15:00:00Z`);

let base: BaseDePrueba;
let urquiza: string;
let sanMartin: string;

async function errorDe(promesa: Promise<unknown>) {
  try {
    await promesa;
  } catch (error) {
    if (error instanceof ErrorDeDominio) return error;
    throw error;
  }
  throw new Error("se esperaba un ErrorDeDominio");
}

const importarUrquiza = () =>
  importarPasosANivel(
    base.db,
    { linea: "urquiza", archivo: "urquiza-anexo1-p40-53.csv", contenido: urquiza, vigenteDesde: "2026-01-01" },
    ACTOR,
    RELOJ,
  );

const pasoEn = async (ramal: string, km: number, fecha = "2026-01-01") => {
  const [paso] = await pasosANivelALaFecha(base.db, { fecha, ramal, kmDesde: km, kmHasta: km });
  if (!paso) throw new Error(`no hay PaN en ${ramal} km ${km}`);
  return paso;
};

beforeAll(async () => {
  base = await crearBaseDePrueba();
  await base.migrar(RAIZ);
  urquiza = await readFile(path.join(FIXTURES, "urquiza-anexo1-p40-53.csv"), "utf8");
  sanMartin = await readFile(path.join(FIXTURES, "san-martin-anexo1-p35-77.csv"), "utf8");
  await base.db.transaction().execute(async (trx) => {
    await darDeAltaLinea(trx, { codigo: "urquiza", nombre: "Urquiza" });
    await darDeAltaLinea(trx, { codigo: "san-martin", nombre: "San Martín" });
    for (const id of ["uc", "u2"]) await darDeAltaRamal(trx, { id, linea: "urquiza", nombre: id });
    for (const id of ["sm45", "sb"]) await darDeAltaRamal(trx, { id, linea: "san-martin", nombre: id });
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
});

afterAll(() => base?.cerrar());

describe("importarPasosANivel", () => {
  it("REQ-RED-013: carga cada PaN con ramal, km, denominación, provincia, tipo, carácter, protección, zona urbana y P.1 y P.3; lo que el anexo no trae queda «sin dato»", async () => {
    const { importacionId, pasosNuevos, informe } = await importarUrquiza();
    expect(importacionId).toMatch(/^\d+$/);
    expect(pasosNuevos).toBe(5);
    // El eje de estación de la p. 41 es una referencia: no se carga ni se cuenta como rechazada.
    expect(informe.filas).toEqual({ leidas: 9, cargadas: 5, observadas: 1, rechazadas: 3, referencias: 1 });

    const paso = await pasoEn("uc", 241.2);
    const sinDato = { sinDato: true, texto: "" };
    expect(paso).toEqual({
      pasoANivelId: expect.stringMatching(/^\d+$/),
      linea: "urquiza",
      ramal: "uc",
      km: 241.2,
      denominacion: "Ruta Nacional 14 (cotejar)",
      provincia: "AR-E",
      // Urquiza imprime «paso a nivel» en la columna tipo y no trae el carácter: quedan para relevar.
      tipo: { sinDato: true, texto: "Paso a nivel" },
      caracter: sinDato,
      origen: { linea: "urquiza", archivo: "urquiza-anexo1-p40-53.csv", pagina: 40, fila: 2 },
      atributos: {
        versionId: expect.stringMatching(/^\d+$/),
        proteccion: sinDato,
        zonaUrbana: sinDato,
        senalP1: sinDato,
        senalP3: sinDato,
        vigenteDesde: "2026-01-01",
        vigenteHasta: null,
        cambio: {
          vigenteDesde: "2026-01-01",
          acto: null,
          actoFecha: null,
          fundamento: `PBCP de urquiza, anexo 1, listado de pasos a nivel (importación ${importacionId})`,
          autor: "usuario:vyo-1",
          retroactivo: false,
        },
      },
    });
    const { rows } = await sql<{ eventos: number; auditorias: number }>`
      select (select count(*)::int from eventos.outbox where tipo = 'red-ferroviaria.pasos-a-nivel-importados'
                and datos->>'importacionId' = ${importacionId}) as eventos,
             (select count(*)::int from auditoria.registro
               where recurso = ${`red-ferroviaria.importacion/${importacionId}`}) as auditorias`.execute(base.db);
    expect(rows[0]).toEqual({ eventos: 1, auditorias: 1 });
  });

  it("REQ-RED-004: el informe trae cada fila rechazada u observada con su página, fila, motivo y texto original", async () => {
    const { informe } = await importarUrquiza();
    expect(informe.entradas.map((e) => [e.pagina, e.fila, e.estado, e.motivo])).toEqual([
      [40, 3, "observada", "provincia-distinta"],
      [40, 5, "rechazada", "sin-ramal"],
      [40, 6, "rechazada", "duplicado"],
      [41, 1, "rechazada", "ramal-desconocido"],
      [41, 2, "rechazada", "eje-de-estacion"],
    ]);
    expect(informe.entradas[4]).toMatchObject({
      archivo: "urquiza-anexo1-p40-53.csv",
      texto: "41;2;UC;270,000;Ver (cotejar);Corrientes;Eje de estación;;;;;",
      detalle: "Eje de estación: se usa como referencia y no se carga como PaN",
    });
  });

  it("REQ-RED-020: un PaN cuya provincia en el anexo no coincide con la jurisdicción del tramo sale en el informe de carga y se carga igual", async () => {
    const { informe } = await importarUrquiza();
    expect(informe.entradas[0]).toMatchObject({
      estado: "observada",
      motivo: "provincia-distinta",
      detalle: "El anexo dice Entre Ríos y el km 262,100 del ramal UC cae en Corrientes",
    });
    expect((await pasoEn("uc", 262.1)).provincia).toBe("AR-E");
  });

  it("REQ-RED-004: volver a importar el mismo archivo no carga nada y da el mismo informe; la fila ya cargada con otros datos se rechaza", async () => {
    const primera = await importarUrquiza();
    const segunda = await importarUrquiza();
    expect(segunda.pasosNuevos).toBe(0);
    expect(segunda.informe).toEqual(primera.informe);
    const otra = await importarPasosANivel(
      base.db,
      {
        linea: "urquiza",
        archivo: "corregido.csv",
        contenido: urquiza.replace("40;2;UC;241,200", "40;2;UC;241,300"),
        vigenteDesde: "2026-01-01",
      },
      ACTOR,
      RELOJ,
    );
    expect(otra.pasosNuevos).toBe(0);
    expect(otra.informe.entradas).toContainEqual(
      expect.objectContaining({ pagina: 40, fila: 2, motivo: "fila-ya-cargada-con-otros-datos" }),
    );
    const { rows } = await sql<{ n: number }>`
      select count(*)::int as n from red_ferroviaria.pasos_a_nivel where linea = 'urquiza'`.execute(base.db);
    expect(rows[0]?.n).toBe(5);
  });

  it("REQ-RED-013: San Martín trae la protección; un ramal de otra línea se rechaza", async () => {
    const { pasosNuevos, informe } = await importarPasosANivel(
      base.db,
      { linea: "san-martin", archivo: "san-martin.csv", contenido: sanMartin, vigenteDesde: "2026-01-01" },
      ACTOR,
      RELOJ,
    );
    expect(pasosNuevos).toBe(5);
    expect(informe.entradas.map((e) => [e.fila, e.motivo, e.detalle])).toEqual([
      [2, "valor-no-reconocido", "protección: «Barrera semiautomática»"],
    ]);
    expect((await pasoEn("sm45", 12.3)).atributos.proteccion).toBe("barrera-automatica");
    const ajeno = await importarPasosANivel(
      base.db,
      {
        linea: "urquiza",
        archivo: "ajeno.csv",
        contenido: `pagina;fila;ramal;km;denominacion;provincia;tipo;caracter;proteccion;zona_urbana;p1;p3\n53;1;SB;1;X;;;;;;;`,
        vigenteDesde: "2026-01-01",
      },
      ACTOR,
      RELOJ,
    );
    expect(ajeno.informe.entradas.map((e) => e.motivo)).toEqual(["ramal-de-otra-linea"]);
  });

  it("rechaza una entrada inválida, un archivo sin el encabezado y una línea que no está en la red", async () => {
    const entrada = { linea: "urquiza", archivo: "x.csv", contenido: urquiza, vigenteDesde: "2026-01-01" };
    expect((await errorDe(importarPasosANivel(base.db, { ...entrada, vigenteDesde: "ayer" }, ACTOR))).codigo).toBe(
      "importacion-invalida",
    );
    expect((await errorDe(importarPasosANivel(base.db, { ...entrada, contenido: "a;b" }, ACTOR))).codigo).toBe(
      "planilla-invalida",
    );
    expect((await errorDe(importarPasosANivel(base.db, { ...entrada, linea: "mitre" }, ACTOR))).estado).toBe(404);
  });
});

describe("pasosANivelALaFecha", () => {
  it("REQ-RED-013: el listado de PaN de un tramo devuelve los que caen entre dos km, en cualquier orden y con los extremos", async () => {
    const entre = await pasosANivelALaFecha(base.db, {
      fecha: "2026-01-01",
      ramal: "uc",
      kmDesde: 262.1,
      kmHasta: 236.45,
    });
    expect(entre.map((p) => p.km)).toEqual([236.45, 241.2, 262.1]);
    expect(await pasosANivelALaFecha(base.db, { fecha: "2025-12-31", ramal: "uc" })).toEqual([]);
    expect((await pasosANivelALaFecha(base.db, { fecha: "2026-01-01", linea: "san-martin" })).length).toBe(5);
  });

  it("rechaza una fecha o un km inválidos", async () => {
    expect((await errorDe(pasosANivelALaFecha(base.db, { fecha: "2026-02-30" }))).codigo).toBe("ubicacion-invalida");
    expect(
      (await errorDe(pasosANivelALaFecha(base.db, { fecha: "2026-01-01", ramal: "uc", kmDesde: "diez", kmHasta: 1 })))
        .codigo,
    ).toBe("km-invalido");
  });
});

describe("cambiarAtributosDePasoANivel", () => {
  it("REQ-RED-013: la protección y la zona urbana se versionan con fecha: cada día rige la versión de ese día, con su cambio", async () => {
    const { pasoANivelId } = await pasoEn("uc", 236.45);
    const nueva = await cambiarAtributosDePasoANivel(
      base.db,
      {
        pasoANivelId,
        proteccion: "barrera-automatica",
        zonaUrbana: true,
        acto: "Relevamiento de PaN 1/2026",
        actoFecha: "2026-03-01",
      },
      ACTOR,
      relojDel("2026-03-01"),
    );
    expect(nueva).toMatchObject({
      proteccion: "barrera-automatica",
      zonaUrbana: true,
      senalP1: { sinDato: true, texto: "" },
      vigenteDesde: "2026-03-01",
      vigenteHasta: null,
      cambio: { acto: "Relevamiento de PaN 1/2026", retroactivo: false },
    });
    await cambiarAtributosDePasoANivel(
      base.db,
      {
        pasoANivelId,
        zonaUrbana: false,
        senalP3: true,
        fundamento: "Ordenanza municipal 12/2026",
        vigenteDesde: "2026-06-01",
      },
      ACTOR,
      relojDel("2026-06-01"),
    );

    expect((await pasoEn("uc", 236.45, "2026-02-28")).atributos.proteccion).toEqual({ sinDato: true, texto: "" });
    expect((await pasoEn("uc", 236.45, "2026-03-01")).atributos).toMatchObject({
      proteccion: "barrera-automatica",
      zonaUrbana: true,
    });
    expect((await pasoEn("uc", 236.45, "2026-06-01")).atributos).toMatchObject({
      proteccion: "barrera-automatica",
      zonaUrbana: false,
      senalP3: true,
    });
    const versiones = await versionesDelPasoANivel(base.db, { pasoANivelId });
    expect(versiones.map((v) => [v.vigenteDesde, v.vigenteHasta])).toEqual([
      ["2026-01-01", "2026-03-01"],
      ["2026-03-01", "2026-06-01"],
      ["2026-06-01", null],
    ]);
    const { rows } = await sql<{ eventos: number; auditorias: number }>`
      select (select count(*)::int from eventos.outbox where tipo = 'red-ferroviaria.atributos-de-paso-a-nivel-cambiados'
                and datos->>'pasoANivelId' = ${pasoANivelId}) as eventos,
             (select count(*)::int from auditoria.registro
               where recurso = ${`red-ferroviaria.paso-a-nivel/${pasoANivelId}`}) as auditorias`.execute(base.db);
    expect(rows[0]).toEqual({ eventos: 2, auditorias: 2 });
  });

  it("REQ-RED-033: rechaza un PaN que no existe, un cambio sin acto ni fundamento, uno que no cambia nada o que rige desde el inicio de la vigente o antes", async () => {
    const { pasoANivelId } = await pasoEn("uc", 241.2);
    const cambio = {
      pasoANivelId,
      proteccion: "barrera-manual" as const,
      fundamento: "Relevamiento",
      vigenteDesde: "2026-04-01",
    };
    expect(
      (await errorDe(cambiarAtributosDePasoANivel(base.db, { ...cambio, pasoANivelId: "999999" }, ACTOR))).estado,
    ).toBe(404);
    expect(
      (
        await errorDe(
          cambiarAtributosDePasoANivel(base.db, { ...cambio, fundamento: null }, ACTOR, relojDel("2026-04-01")),
        )
      ).codigo,
    ).toBe("cambio-invalido");
    expect(
      (
        await errorDe(
          cambiarAtributosDePasoANivel(
            base.db,
            { pasoANivelId, fundamento: "x", vigenteDesde: "2026-04-01" },
            ACTOR,
            relojDel("2026-04-01"),
          ),
        )
      ).codigo,
    ).toBe("paso-a-nivel-invalido");
    expect(
      (
        await errorDe(
          cambiarAtributosDePasoANivel(
            base.db,
            { ...cambio, vigenteDesde: "2026-01-01" },
            ACTOR,
            relojDel("2026-04-01"),
          ),
        )
      ).codigo,
    ).toBe("cambio-invalido");
    await cambiarAtributosDePasoANivel(base.db, cambio, ACTOR, relojDel("2026-04-01"));
    expect(
      (
        await errorDe(
          cambiarAtributosDePasoANivel(
            base.db,
            { ...cambio, vigenteDesde: "2026-05-01" },
            ACTOR,
            relojDel("2026-05-01"),
          ),
        )
      ).codigo,
    ).toBe("cambio-invalido");
  });

  it("REQ-RED-013: dos cambios del mismo PaN en paralelo se ordenan: el segundo parte de la versión que dejó el primero", async () => {
    const { pasoANivelId } = await pasoEn("u2", 5.3);
    const reloj = relojDel("2026-07-01");
    const resultados = await Promise.allSettled([
      cambiarAtributosDePasoANivel(
        base.db,
        { pasoANivelId, senalP1: true, fundamento: "Relevamiento", vigenteDesde: "2026-06-01" },
        ACTOR,
        reloj,
      ),
      cambiarAtributosDePasoANivel(
        base.db,
        { pasoANivelId, senalP3: true, fundamento: "Relevamiento", vigenteDesde: "2026-07-01" },
        ACTOR,
        reloj,
      ),
    ]);
    const confirmados = resultados.filter((r) => r.status === "fulfilled").length;
    for (const r of resultados) {
      if (r.status === "rejected") expect((r.reason as ErrorDeDominio).codigo).toBe("cambio-invalido");
    }
    const versiones = await versionesDelPasoANivel(base.db, { pasoANivelId });
    expect(versiones.filter((v) => v.vigenteHasta === null)).toHaveLength(1);
    expect(versiones).toHaveLength(1 + confirmados);
    // Si se confirmaron los dos, el segundo partió de la versión del primero: la última tiene P.1 y P.3.
    if (confirmados === 2) expect(versiones.at(-1)).toMatchObject({ senalP1: true, senalP3: true });
  });
});

describe("pasosANivelSinDato", () => {
  it("REQ-RED-013: lista para relevar cada PaN con los campos que el anexo no trae, y deja de listar lo ya relevado", async () => {
    // El tipo y el carácter de San Lorenzo ya se relevaron (T1-100): se completan una sola vez, con fundamento.
    await completarDatosFijosDePasoANivel(
      base.db,
      {
        pasoANivelId: (await pasoEn("uc", 236.45)).pasoANivelId,
        tipo: "vehicular",
        caracter: "publico",
        fundamento: "Relevamiento de pasos a nivel",
      },
      ACTOR,
    );
    const listado = await pasosANivelSinDato(base.db, { fecha: "2026-06-01", linea: "urquiza" });
    const deLaRuta = listado.find((p) => p.km === 241.2);
    expect(deLaRuta).toEqual({
      pasoANivelId: expect.stringMatching(/^\d+$/),
      linea: "urquiza",
      ramal: "uc",
      km: 241.2,
      denominacion: "Ruta Nacional 14 (cotejar)",
      campos: [
        { campo: "tipo", texto: "Paso a nivel" },
        { campo: "caracter", texto: "" },
        { campo: "zonaUrbana", texto: "" },
        { campo: "senalP1", texto: "" },
        { campo: "senalP3", texto: "" },
      ],
    });
    const deSanLorenzo = listado.find((p) => p.km === 236.45);
    expect(deSanLorenzo?.campos).toEqual([{ campo: "senalP1", texto: "" }]);
    expect(listado.find((p) => p.km === 270)?.campos[0]).toEqual({ campo: "tipo", texto: "Paso a nivel" });
  });
});

describe("pasosANivelCercanos", () => {
  it("REQ-RED-013: los PaN del ramal a menos de una distancia, del más cercano al más lejano, con la protección de ese día", async () => {
    const cercanos = await pasosANivelCercanos(base.db, {
      ramal: "uc",
      km: 240,
      fecha: "2026-03-01",
      distanciaKm: 3.55,
    });
    expect(cercanos.map((p) => [p.km, p.distanciaKm, p.proteccion])).toEqual([
      [241.2, 1.2, { sinDato: true, texto: "" }],
      [236.45, 3.55, "barrera-automatica"],
    ]);
    expect(cercanos[1]).toMatchObject({ zonaUrbana: true, tipo: "vehicular", caracter: "publico" });
    expect(
      (await errorDe(pasosANivelCercanos(base.db, { ramal: "uc", km: 240, fecha: "2026-03-01", distanciaKm: -1 })))
        .codigo,
    ).toBe("ubicacion-invalida");
  });
});
