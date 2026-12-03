// Autoridad vial de cada PaN y señales P.1 y P.3 colocadas por el concesionario contra una base efímera real (ADR
// 0006), migrada con todo el monorepo (REQ-RED-015; técnico 27.10.4). Los PaN salen del extracto del anexo 1 de
// Urquiza (fixtures/pasos-a-nivel/), que no dice si un paso es vehicular o peatonal: el tipo de los que se usan se
// completa como lo relevado (T1-100).
import { readFile } from "node:fs/promises";
import path from "node:path";
import { sql } from "@crm/db";
import { type BaseDePrueba, crearBaseDePrueba } from "@crm/db/pruebas";
import { ErrorDeDominio, relojFijo } from "@crm/nucleo";
import { darDeAltaLinea, darDeAltaRamal } from "@crm/red";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  asignarAutoridadVialDePaso,
  autoridadesVialesALaFecha,
  reclamoPorAutoridadVial,
  registrarSenalColocada,
  versionesDeAutoridadVial,
} from "./autoridadVial.ts";
import { completarDatosFijosDePasoANivel } from "./datosFijosDePaso.ts";
import { importarPasosANivel, pasosANivelALaFecha } from "./pasosANivel.ts";

const RAIZ = path.resolve(import.meta.dirname, "../../../..");
const FIXTURES = path.resolve(import.meta.dirname, "../../fixtures/pasos-a-nivel");
const ACTOR = { actor: "usuario:via-y-obras-1" };
/** El reloj del día del cambio: así no es retroactivo. */
const relojDel = (fecha: string) => relojFijo(`${fecha}T15:00:00Z`);

let base: BaseDePrueba;
let sanLorenzo: string;
let ruta14: string;
let caminoVecinal: string;
let peatonal: string;

async function errorDe(promesa: Promise<unknown>) {
  try {
    await promesa;
  } catch (error) {
    if (error instanceof ErrorDeDominio) return error;
    throw error;
  }
  throw new Error("se esperaba un ErrorDeDominio");
}

const idEn = async (ramal: string, km: number) => {
  const [paso] = await pasosANivelALaFecha(base.db, { fecha: "2026-01-01", ramal, kmDesde: km, kmHasta: km });
  if (!paso) throw new Error(`no hay PaN en ${ramal} km ${km}`);
  return paso.pasoANivelId;
};

const asignar = (pasoANivelId: string, nivel: "nacional" | "provincial" | "municipal", nombre: string, desde: string) =>
  asignarAutoridadVialDePaso(
    base.db,
    { pasoANivelId, nivel, nombre, vigenteDesde: desde, fundamento: "Relevamiento de autoridades viales" },
    ACTOR,
    relojDel(desde),
  );

const colocar = (pasoANivelId: string, senal: "p1" | "p3", fecha: string, constancia = `OT ${senal} ${fecha}`) =>
  registrarSenalColocada(base.db, { pasoANivelId, senal, fecha, constancia }, ACTOR, relojDel(fecha));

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
  sanLorenzo = await idEn("uc", 236.45);
  ruta14 = await idEn("uc", 241.2);
  caminoVecinal = await idEn("uc", 262.1);
  peatonal = await idEn("u2", 5.3);
  // REQ-RED-013: Urquiza imprime «paso a nivel»; el tipo sale del relevamiento. El camino vecinal queda sin relevar.
  for (const [pasoANivelId, tipo] of [
    [sanLorenzo, "vehicular"],
    [ruta14, "vehicular"],
    [peatonal, "peatonal"],
  ] as const) {
    await completarDatosFijosDePasoANivel(
      base.db,
      { pasoANivelId, tipo, fundamento: "Relevamiento de pasos a nivel" },
      ACTOR,
    );
  }
});

afterAll(() => base?.cerrar());

describe("autoridad vial de los PaN", () => {
  it("REQ-RED-015: cada PaN vehicular tiene su autoridad vial o «sin dato»; un paso peatonal no la tiene", async () => {
    const version = await asignar(ruta14, "nacional", "Dirección Nacional de Vialidad", "2026-02-01");
    expect(version).toEqual({
      versionId: expect.stringMatching(/^\d+$/),
      nivel: "nacional",
      nombre: "Dirección Nacional de Vialidad",
      vigenteDesde: "2026-02-01",
      vigenteHasta: null,
      cambio: {
        vigenteDesde: "2026-02-01",
        acto: null,
        actoFecha: null,
        fundamento: "Relevamiento de autoridades viales",
        autor: "usuario:via-y-obras-1",
        retroactivo: false,
      },
    });

    const pasos = await autoridadesVialesALaFecha(base.db, { fecha: "2026-02-01", linea: "urquiza" });
    // El peatonal de U2 no entra; los de tipo sin dato (el camino vecinal y la calle Belgrano), sí: pueden ser
    // vehiculares y quedan para relevar.
    expect(pasos.map((p) => [p.ramal, p.km, "nivel" in p.autoridadVial ? p.autoridadVial.nombre : "sin dato"])).toEqual(
      [
        ["uc", 236.45, "sin dato"],
        ["uc", 241.2, "Dirección Nacional de Vialidad"],
        ["uc", 262.1, "sin dato"],
        ["uc", 270, "sin dato"],
      ],
    );
    expect(pasos[3]?.tipo).toEqual({ sinDato: true, texto: "Paso a nivel" });
    expect(pasos[0]?.autoridadVial).toEqual({ sinDato: true, texto: "" });

    const error = await errorDe(asignar(peatonal, "municipal", "Municipalidad de Concordia", "2026-02-01"));
    expect([error.codigo, error.estado]).toEqual(["paso-a-nivel-invalido", 422]);

    const { rows } = await sql<{ eventos: number; auditorias: number }>`
      select (select count(*)::int from eventos.outbox where tipo = 'red-ferroviaria.autoridad-vial-de-paso-asignada'
                and datos->>'pasoANivelId' = ${ruta14}) as eventos,
             (select count(*)::int from auditoria.registro
               where recurso = ${`red-ferroviaria.paso-a-nivel/${ruta14}`}
                 and accion = 'asignar-autoridad-vial-de-paso-a-nivel') as auditorias`.execute(base.db);
    expect(rows[0]).toEqual({ eventos: 1, auditorias: 1 });
  });

  it("REQ-RED-015: el listado por autoridad vial devuelve los PaN con P.1 y P.3 colocadas por el concesionario y la fecha de colocación", async () => {
    await asignar(sanLorenzo, "municipal", "Municipalidad de Concordia", "2026-02-01");
    const p3 = await colocar(ruta14, "p3", "2026-02-10", "Acta de colocación 12/2026");
    expect(p3).toEqual({
      colocacionId: expect.stringMatching(/^\d+$/),
      pasoANivelId: ruta14,
      senal: "p3",
      fecha: "2026-02-10",
      constancia: "Acta de colocación 12/2026",
      autor: "usuario:via-y-obras-1",
    });
    await colocar(ruta14, "p1", "2026-02-12");
    await colocar(sanLorenzo, "p3", "2026-02-11");
    await colocar(caminoVecinal, "p1", "2026-02-11");
    // Una colocación posterior a la fecha consultada todavía no se reclama.
    await colocar(sanLorenzo, "p1", "2026-03-05");

    const listado = await reclamoPorAutoridadVial(base.db, { fecha: "2026-03-01", linea: "urquiza" });
    expect(
      listado.map((g) => [
        "nivel" in g.autoridadVial ? `${g.autoridadVial.nivel}: ${g.autoridadVial.nombre}` : "sin dato",
        g.pasos.map((p) => [p.km, p.senales.map((s) => `${s.senal} ${s.fecha}`)]),
      ]),
    ).toEqual([
      ["nacional: Dirección Nacional de Vialidad", [[241.2, ["p3 2026-02-10", "p1 2026-02-12"]]]],
      ["municipal: Municipalidad de Concordia", [[236.45, ["p3 2026-02-11"]]]],
      ["sin dato", [[262.1, ["p1 2026-02-11"]]]],
    ]);
    expect(listado[0]?.pasos[0]).toMatchObject({
      pasoANivelId: ruta14,
      linea: "urquiza",
      ramal: "uc",
      denominacion: "Ruta Nacional 14 (cotejar)",
      tipo: "vehicular",
    });
    expect(listado[0]?.pasos[0]?.senales[0]).toEqual(p3);

    const municipal = await reclamoPorAutoridadVial(base.db, { fecha: "2026-03-10", nivel: "municipal" });
    expect(municipal.map((g) => g.pasos.map((p) => p.senales.map((s) => `${s.senal} ${s.fecha}`)))).toEqual([
      [["p3 2026-02-11", "p1 2026-03-05"]],
    ]);
    const porNombre = await reclamoPorAutoridadVial(base.db, {
      fecha: "2026-03-10",
      nombre: "municipalidad de concordia",
    });
    expect(porNombre).toHaveLength(1);
  });

  it("REQ-RED-015: la autoridad vial cambia con fecha y el listado usa la del día consultado", async () => {
    await asignar(caminoVecinal, "provincial", "Dirección Provincial de Vialidad de Entre Ríos", "2026-02-01");
    await asignar(caminoVecinal, "municipal", "Municipalidad de Concordia", "2026-04-01");
    expect(
      (await versionesDeAutoridadVial(base.db, { pasoANivelId: caminoVecinal })).map((v) => [v.nivel, v.vigenteHasta]),
    ).toEqual([
      ["provincial", "2026-04-01"],
      ["municipal", null],
    ]);
    const nivelEn = async (fecha: string) =>
      (await reclamoPorAutoridadVial(base.db, { fecha })).flatMap((g) =>
        g.pasos
          .filter((p) => p.pasoANivelId === caminoVecinal)
          .map(() => ("nivel" in g.autoridadVial ? g.autoridadVial.nivel : null)),
      );
    expect(await nivelEn("2026-03-31")).toEqual(["provincial"]);
    expect(await nivelEn("2026-04-01")).toEqual(["municipal"]);

    const igual = await errorDe(asignar(caminoVecinal, "municipal", "Municipalidad de Concordia", "2026-05-01"));
    expect(igual.codigo).toBe("cambio-invalido");
    const antes = await errorDe(asignar(caminoVecinal, "nacional", "Dirección Nacional de Vialidad", "2026-03-01"));
    expect(antes.codigo).toBe("cambio-invalido");
  });

  it("REQ-RED-015: rechaza una colocación futura, repetida o de un PaN que no existe", async () => {
    const futura = await errorDe(
      registrarSenalColocada(
        base.db,
        { pasoANivelId: ruta14, senal: "p1", fecha: "2026-06-01", constancia: "OT 9" },
        ACTOR,
        relojDel("2026-05-01"),
      ),
    );
    expect([futura.codigo, futura.estado]).toEqual(["paso-a-nivel-invalido", 422]);
    const repetida = await errorDe(colocar(ruta14, "p3", "2026-02-10"));
    expect(repetida.codigo).toBe("cambio-invalido");
    const inexistente = await errorDe(colocar("999999", "p3", "2026-02-10"));
    expect(inexistente.estado).toBe(404);
  });
});
