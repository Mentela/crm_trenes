// Completar los campos fijos «sin dato» de un paso a nivel contra una base efímera real (ADR 0006), migrada con todo el
// monorepo (REQ-RED-013, T1-100): una sola vez, con fundamento, auditado y con su evento; un valor cargado no se pisa,
// y lo completado deja de salir en el listado para relevar. Los PaN salen del extracto de Urquiza
// (fixtures/pasos-a-nivel/), cuya columna tipo trae «paso a nivel» como la fuente.
import { readFile } from "node:fs/promises";
import path from "node:path";
import { sql } from "@crm/db";
import { type BaseDePrueba, crearBaseDePrueba } from "@crm/db/pruebas";
import { ErrorDeDominio, relojFijo } from "@crm/nucleo";
import { darDeAltaLinea, darDeAltaRamal } from "@crm/red";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { asignarAutoridadVialDePaso } from "./autoridadVial.ts";
import { darDeBajaPasoANivel } from "./bajaDePasoANivel.ts";
import { completarDatosFijosDePasoANivel, datosFijosCompletadosDelPasoANivel } from "./datosFijosDePaso.ts";
import {
  cambiarAtributosDePasoANivel,
  importarPasosANivel,
  pasosANivelALaFecha,
  pasosANivelSinDato,
} from "./pasosANivel.ts";

const RAIZ = path.resolve(import.meta.dirname, "../../../..");
const FIXTURES = path.resolve(import.meta.dirname, "../../fixtures/pasos-a-nivel");
const ACTOR = { actor: "usuario:via-y-obras-1" };
const relojDel = (fecha: string) => relojFijo(`${fecha}T15:00:00Z`);
const FUNDAMENTO = "Relevamiento de pasos a nivel, acta 4/2026";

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

const pasoEn = async (ramal: string, km: number, fecha = "2026-01-01") => {
  const [paso] = await pasosANivelALaFecha(base.db, { fecha, ramal, kmDesde: km, kmHasta: km });
  if (!paso) throw new Error(`no hay PaN en ${ramal} km ${km}`);
  return paso;
};

const completados = async () =>
  (
    await sql<{ n: number }>`select count(*)::int as n from red_ferroviaria.datos_fijos_completados_de_pasos`.execute(
      base.db,
    )
  ).rows[0]?.n;

beforeAll(async () => {
  base = await crearBaseDePrueba();
  await base.migrar(RAIZ);
  await base.db.transaction().execute(async (trx) => {
    await darDeAltaLinea(trx, { codigo: "urquiza", nombre: "Urquiza" });
    for (const id of ["uc", "u2"]) await darDeAltaRamal(trx, { id, linea: "urquiza", nombre: id });
  });
  const contenido = await readFile(path.join(FIXTURES, "urquiza-anexo1-p40-53.csv"), "utf8");
  await importarPasosANivel(
    base.db,
    { linea: "urquiza", archivo: "urquiza-anexo1-p40-53.csv", contenido, vigenteDesde: "2026-01-01" },
    ACTOR,
    relojDel("2026-01-01"),
  );
});

afterAll(() => base?.cerrar());

describe("completarDatosFijosDePasoANivel", () => {
  it("REQ-RED-013: completa una sola vez los campos fijos «sin dato» con un caso de uso auditado que registra el fundamento; después el paso deja de salir en el listado para relevar", async () => {
    const { pasoANivelId } = await pasoEn("uc", 241.2);
    // Los atributos versionados se relevan aparte (REQ-RED-033): así solo quedan por relevar los fijos.
    await cambiarAtributosDePasoANivel(
      base.db,
      {
        pasoANivelId,
        proteccion: "barrera-automatica",
        zonaUrbana: false,
        senalP1: true,
        senalP3: true,
        vigenteDesde: "2026-02-01",
        fundamento: FUNDAMENTO,
      },
      ACTOR,
      relojDel("2026-02-01"),
    );
    const paraRelevar = async () =>
      (await pasosANivelSinDato(base.db, { fecha: "2026-02-01", linea: "urquiza" })).find(
        (p) => p.pasoANivelId === pasoANivelId,
      );
    expect((await paraRelevar())?.campos).toEqual([
      { campo: "tipo", texto: "Paso a nivel" },
      { campo: "caracter", texto: "" },
    ]);

    const resultado = await completarDatosFijosDePasoANivel(
      base.db,
      { pasoANivelId, tipo: "vehicular", caracter: "publico", fundamento: FUNDAMENTO },
      ACTOR,
    );
    expect(resultado).toEqual({
      pasoANivelId,
      linea: "urquiza",
      ramal: "uc",
      km: 241.2,
      completados: [
        { campo: "tipo", valor: "vehicular", textoDelAnexo: "Paso a nivel" },
        { campo: "caracter", valor: "publico", textoDelAnexo: "" },
      ],
      fundamento: FUNDAMENTO,
    });
    // Rige para toda la vida del PaN: es un dato fijo, no una versión.
    expect(await pasoEn("uc", 241.2)).toMatchObject({
      denominacion: "Ruta Nacional 14 (cotejar)",
      provincia: "AR-E",
      tipo: "vehicular",
      caracter: "publico",
    });
    expect(await paraRelevar()).toBeUndefined();
    expect(await datosFijosCompletadosDelPasoANivel(base.db, { pasoANivelId })).toEqual([
      {
        campo: "tipo",
        valor: "vehicular",
        textoDelAnexo: "Paso a nivel",
        fundamento: FUNDAMENTO,
        autor: "usuario:via-y-obras-1",
      },
      {
        campo: "caracter",
        valor: "publico",
        textoDelAnexo: "",
        fundamento: FUNDAMENTO,
        autor: "usuario:via-y-obras-1",
      },
    ]);

    // La fila del anexo no cambió: reimportar el mismo archivo no carga nada ni rechaza el PaN completado.
    const contenido = await readFile(path.join(FIXTURES, "urquiza-anexo1-p40-53.csv"), "utf8");
    const otraVez = await importarPasosANivel(
      base.db,
      { linea: "urquiza", archivo: "urquiza-anexo1-p40-53.csv", contenido, vigenteDesde: "2026-01-01" },
      ACTOR,
      relojDel("2026-02-01"),
    );
    expect(otraVez.pasosNuevos).toBe(0);
    expect(otraVez.informe.filas).toEqual({ leidas: 9, cargadas: 5, observadas: 0, rechazadas: 3, referencias: 1 });

    const { rows } = await sql<{ eventos: number; auditorias: number }>`
      select (select count(*)::int from eventos.outbox
               where tipo = 'red-ferroviaria.datos-fijos-de-paso-a-nivel-completados'
                 and datos->>'pasoANivelId' = ${pasoANivelId}) as eventos,
             (select count(*)::int from auditoria.registro
               where recurso = ${`red-ferroviaria.paso-a-nivel/${pasoANivelId}`}
                 and accion = 'completar-datos-fijos-de-paso-a-nivel') as auditorias`.execute(base.db);
    expect(rows[0]).toEqual({ eventos: 1, auditorias: 1 });
  });

  it("REQ-RED-013: un valor ya cargado no se pisa, ni el del anexo ni uno completado; no queda nada escrito", async () => {
    const { pasoANivelId } = await pasoEn("uc", 236.45);
    await completarDatosFijosDePasoANivel(base.db, { pasoANivelId, tipo: "vehicular", fundamento: FUNDAMENTO }, ACTOR);
    const antes = await completados();

    const otraVez = await errorDe(
      completarDatosFijosDePasoANivel(base.db, { pasoANivelId, tipo: "peatonal", fundamento: FUNDAMENTO }, ACTOR),
    );
    expect([otraVez.codigo, otraVez.estado]).toEqual(["paso-a-nivel-invalido", 422]);
    expect(otraVez.errores?.map((e) => e.campo)).toEqual(["tipo"]);
    // La provincia la trae el anexo: tampoco se pisa, y el carácter que venía con ella no se completa.
    const delAnexo = await errorDe(
      completarDatosFijosDePasoANivel(
        base.db,
        { pasoANivelId, provincia: "Corrientes", caracter: "particular", fundamento: FUNDAMENTO },
        ACTOR,
      ),
    );
    expect(delAnexo.errores?.map((e) => e.campo)).toEqual(["provincia"]);
    expect(await completados()).toBe(antes);
    expect(await pasoEn("uc", 236.45)).toMatchObject({
      provincia: "AR-E",
      tipo: "vehicular",
      caracter: { sinDato: true, texto: "" },
    });
  });

  it("REQ-RED-013: rechaza un PaN que no existe o dado de baja y un completado sin fundamento o con valores que no son del pliego", async () => {
    const { pasoANivelId } = await pasoEn("uc", 262.1);
    const completar = (entrada: Record<string, unknown>) =>
      errorDe(completarDatosFijosDePasoANivel(base.db, { pasoANivelId, ...entrada } as never, ACTOR));
    expect((await completar({ pasoANivelId: "999999", tipo: "vehicular", fundamento: FUNDAMENTO })).estado).toBe(404);
    expect((await completar({ pasoANivelId: "x", tipo: "vehicular", fundamento: FUNDAMENTO })).estado).toBe(404);
    expect((await completar({ tipo: "vehicular" })).errores?.map((e) => e.campo)).toEqual(["fundamento"]);
    expect((await completar({ tipo: "ferroviario", fundamento: FUNDAMENTO })).codigo).toBe("paso-a-nivel-invalido");
    expect((await completar({ fundamento: FUNDAMENTO })).codigo).toBe("paso-a-nivel-invalido");

    const { pasoANivelId: deBaja } = await pasoEn("uc", 270);
    await darDeBajaPasoANivel(
      base.db,
      { pasoANivelId: deBaja, vigenteDesde: "2026-03-01", fundamento: "Cierre del paso" },
      ACTOR,
      relojDel("2026-03-01"),
    );
    const error = await errorDe(
      completarDatosFijosDePasoANivel(
        base.db,
        { pasoANivelId: deBaja, tipo: "vehicular", fundamento: FUNDAMENTO },
        ACTOR,
      ),
    );
    expect([error.codigo, error.estado]).toEqual(["cambio-invalido", 422]);
    expect(await datosFijosCompletadosDelPasoANivel(base.db, { pasoANivelId: deBaja })).toEqual([]);
  });
});

// Un extracto armado para estos casos, con páginas que el de Urquiza no usa: cuatro PaN de tipo «sin dato» para la
// autoridad vial y uno sin denominación para la detección de duplicados (T1-162).
const EXTRACTO = [
  "pagina;fila;ramal;km;denominacion;provincia;tipo;caracter;proteccion;zona_urbana;p1;p3",
  "60;1;U2;20,000;Calle Ituzaingó;Entre Ríos;Paso a nivel;;;;;",
  "60;2;U2;21,000;Calle Pellegrini;Entre Ríos;Paso a nivel;;;;;",
  "60;3;U2;22,000;Calle Mitre;Entre Ríos;Paso a nivel;;;;;",
  "60;4;U2;23,000;Calle Rivadavia;Entre Ríos;Paso a nivel;;;;;",
  "60;5;U2;24,000;;Entre Ríos;Paso a nivel;;;;;",
].join("\n");

const importarExtracto = (contenido: string, archivo = "u2-extracto.csv") =>
  importarPasosANivel(
    base.db,
    { linea: "urquiza", archivo, contenido, vigenteDesde: "2026-01-01" },
    ACTOR,
    relojDel("2026-01-01"),
  );

const asignarAutoridad = (pasoANivelId: string) =>
  asignarAutoridadVialDePaso(
    base.db,
    {
      pasoANivelId,
      nivel: "municipal",
      nombre: "Municipalidad de Concordia",
      vigenteDesde: "2026-02-01",
      fundamento: "Relevamiento de autoridades viales",
    },
    ACTOR,
    relojDel("2026-02-01"),
  );

describe("completarDatosFijosDePasoANivel con la autoridad vial y la nueva carga del anexo (T1-162)", () => {
  beforeAll(async () => {
    await importarExtracto(EXTRACTO);
  });

  it("REQ-RED-013: rechaza completar como peatonal un PaN con autoridad vial vigente (técnico 27.10.4); el tipo sigue «sin dato» y no queda nada escrito", async () => {
    const { pasoANivelId } = await pasoEn("u2", 20);
    await asignarAutoridad(pasoANivelId);
    const antes = await completados();

    const error = await errorDe(
      completarDatosFijosDePasoANivel(base.db, { pasoANivelId, tipo: "peatonal", fundamento: FUNDAMENTO }, ACTOR),
    );
    expect([error.codigo, error.estado]).toEqual(["paso-a-nivel-invalido", 422]);
    expect(error.errores?.map((e) => e.campo)).toEqual(["tipo"]);
    expect(error.errores?.[0]?.mensaje).toMatch(/autoridad vial vigente/);
    expect(await completados()).toBe(antes);
    expect((await pasoEn("u2", 20)).tipo).toEqual({ sinDato: true, texto: "Paso a nivel" });
  });

  it("REQ-RED-013: completa como vehicular un PaN con autoridad vial vigente", async () => {
    const { pasoANivelId } = await pasoEn("u2", 21);
    await asignarAutoridad(pasoANivelId);
    await completarDatosFijosDePasoANivel(base.db, { pasoANivelId, tipo: "vehicular", fundamento: FUNDAMENTO }, ACTOR);
    expect((await pasoEn("u2", 21)).tipo).toBe("vehicular");
  });

  it("REQ-RED-013: completa como peatonal un PaN sin autoridad vial o con la autoridad vial ya cerrada", async () => {
    const { pasoANivelId: sinAutoridad } = await pasoEn("u2", 22);
    await completarDatosFijosDePasoANivel(
      base.db,
      { pasoANivelId: sinAutoridad, tipo: "peatonal", fundamento: FUNDAMENTO },
      ACTOR,
    );
    expect((await pasoEn("u2", 22)).tipo).toBe("peatonal");

    // Una autoridad que rigió y ya no rige (la historia que puede traer una migración): no impide el tipo peatonal.
    // Ningún caso de uso cierra la autoridad de un PaN vivo, por eso se inserta directo.
    const { pasoANivelId: cerrada } = await pasoEn("u2", 23);
    await sql`
      insert into red_ferroviaria.autoridades_viales_de_pasos (paso_a_nivel_id, nivel, nombre, cambio_id, vigente_desde,
             vigente_hasta)
      values (${cerrada}::bigint, 'municipal', 'Municipalidad de Concordia', 1, '2026-01-01', '2026-02-01')`.execute(
      base.db,
    );
    await completarDatosFijosDePasoANivel(
      base.db,
      { pasoANivelId: cerrada, tipo: "peatonal", fundamento: FUNDAMENTO },
      ACTOR,
    );
    expect((await pasoEn("u2", 23)).tipo).toBe("peatonal");
  });

  it("REQ-RED-013: completada la denominación «sin dato» de un PaN, una nueva carga del mismo anexo lo sigue dando por duplicado (por el texto que imprimió el anexo)", async () => {
    const { pasoANivelId } = await pasoEn("u2", 24);
    await completarDatosFijosDePasoANivel(
      base.db,
      { pasoANivelId, denominacion: "Calle Urquiza", fundamento: FUNDAMENTO },
      ACTOR,
    );

    // El mismo anexo en otra edición que numera las páginas distinto: las filas no coinciden y decide la clave.
    const otraEdicion = EXTRACTO.replaceAll(/^60;/gm, "61;");
    const { pasosNuevos, informe } = await importarExtracto(otraEdicion, "u2-extracto-2.csv");
    expect(pasosNuevos).toBe(0);
    expect(informe.entradas.map((e) => [e.pagina, e.fila, e.motivo])).toEqual([
      [61, 1, "duplicado"],
      [61, 2, "duplicado"],
      [61, 3, "duplicado"],
      [61, 4, "duplicado"],
      [61, 5, "duplicado"],
    ]);
    const { rows } = await sql<{ n: number }>`
      select count(*)::int as n from red_ferroviaria.pasos_a_nivel where ramal = 'u2' and km = 24`.execute(base.db);
    expect(rows[0]?.n).toBe(1);

    // Y el mismo archivo otra vez no carga nada.
    expect((await importarExtracto(EXTRACTO)).pasosNuevos).toBe(0);
  });
});
