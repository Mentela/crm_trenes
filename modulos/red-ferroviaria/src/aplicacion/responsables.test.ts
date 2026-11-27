// Responsables de mantenimiento y de circulación contra una base efímera real (ADR 0006), migrada con todo el
// monorepo: la asignación registra el cambio, guarda, audita y publica en la misma transacción; la base no deja dos
// responsables de la misma función en el mismo km a la vez; los km sin asignación son del concesionario.
import path from "node:path";
import { sql } from "@crm/db";
import { type BaseDePrueba, crearBaseDePrueba } from "@crm/db/pruebas";
import { ErrorDeDominio, relojFijo } from "@crm/nucleo";
import { darDeAltaLinea, darDeAltaRamal } from "@crm/red";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { DatosDeResponsable } from "../dominio/responsables.ts";
import {
  asignarResponsable,
  darDeBajaResponsable,
  ramalesAsignados,
  responsablesALaFecha,
  responsablesDelKm,
} from "./responsables.ts";
import { registrarTramo } from "./tramos.ts";

const RAIZ = path.resolve(import.meta.dirname, "../../../..");
const ACTOR = { actor: "usuario:vyo-1" };
/** Hoy es el 10 de marzo de 2027 en Argentina. */
const RELOJ = relojFijo("2027-03-10T15:00:00Z");
const AUTORIZACION = { acto: "Resolución MT 45/2027", fecha: "2027-03-01" };

let base: BaseDePrueba;

const asignar = (cambios: Partial<DatosDeResponsable> = {}) =>
  asignarResponsable(
    base.db,
    {
      ramal: "p",
      kmDesde: 50,
      kmHasta: 80,
      funcion: "mantenimiento",
      empresa: "via-norte",
      tipo: "subcontratista",
      acto: "Contrato de subcontratación 7/2027",
      actoFecha: "2027-03-10",
      autorizacion: AUTORIZACION,
      ...cambios,
    },
    ACTOR,
    RELOJ,
  );

async function errorDe(promesa: Promise<unknown>) {
  try {
    await promesa;
  } catch (error) {
    if (error instanceof ErrorDeDominio) return error;
    throw error;
  }
  throw new Error("se esperaba un ErrorDeDominio");
}

const tramo = (ramal: string, linea: string, kmDesde: number, kmHasta: number) =>
  registrarTramo(
    base.db,
    {
      ramal,
      kmDesde,
      kmHasta,
      origen: { tipo: "anexo-i", linea, pagina: 24, fila: 1 },
      vigenteDesde: "2026-01-01",
    },
    ACTOR,
  );

beforeAll(async () => {
  base = await crearBaseDePrueba();
  await base.migrar(RAIZ);
  await base.db.transaction().execute(async (trx) => {
    await darDeAltaLinea(trx, { codigo: "san-martin", nombre: "San Martín" });
    await darDeAltaLinea(trx, { codigo: "urquiza", nombre: "Urquiza" });
    for (const id of ["p", "q", "paralelo"]) await darDeAltaRamal(trx, { id, linea: "san-martin", nombre: id });
    await darDeAltaRamal(trx, { id: "u1", linea: "urquiza", nombre: "u1" });
  });
  await tramo("p", "san-martin", 0, 100);
  await tramo("q", "san-martin", 0, 40);
  await tramo("paralelo", "san-martin", 0, 40);
  await tramo("u1", "urquiza", 0, 10);
});

afterAll(() => base?.cerrar());

describe("asignarResponsable", () => {
  it("REQ-RED-006: guarda el responsable con su instrumento, la autorización del Concedente y su vigencia; audita y publica", async () => {
    const asignado = await asignar();
    expect(asignado).toEqual({
      responsableId: expect.stringMatching(/^\d+$/),
      linea: "san-martin",
      ramal: "p",
      kmDesde: 50,
      kmHasta: 80,
      funcion: "mantenimiento",
      empresa: "via-norte",
      tipo: "subcontratista",
      instrumento: { acto: "Contrato de subcontratación 7/2027", fecha: "2027-03-10" },
      autorizacion: AUTORIZACION,
      vigenteDesde: "2027-03-10",
      vigenteHasta: null,
      cambio: {
        vigenteDesde: "2027-03-10",
        acto: "Contrato de subcontratación 7/2027",
        actoFecha: "2027-03-10",
        fundamento: null,
        autor: "usuario:vyo-1",
        retroactivo: false,
      },
    });
    const { rows } = await sql<{ eventos: number; auditorias: number; cambios: number }>`
      select (select count(*)::int from eventos.outbox
               where tipo = 'red-ferroviaria.responsable-asignado'
                 and datos->>'responsableId' = ${asignado.responsableId}) as eventos,
             (select count(*)::int from auditoria.registro
               where recurso = ${`red-ferroviaria.responsable/${asignado.responsableId}`}) as auditorias,
             (select count(*)::int from red_ferroviaria.cambios
               where recurso = 'ramal/p' and tipo = 'responsable') as cambios`.execute(base.db);
    expect(rows[0]).toEqual({ eventos: 1, auditorias: 1, cambios: 1 });
    expect(await responsablesALaFecha(base.db, { fecha: "2027-06-01", ramal: "p" })).toEqual([asignado]);
  });

  it("REQ-RED-006: asignar un subcontratista sin la autorización del Concedente registrada se rechaza, y la base tampoco lo deja", async () => {
    const sin = await errorDe(asignar({ ramal: "q", kmDesde: 0, kmHasta: 10, autorizacion: null }));
    expect(sin).toMatchObject({ codigo: "cambio-invalido", estado: 422 });
    expect(sin.errores?.map((e) => e.campo)).toEqual(["autorizacion"]);
    const directo = sql`
      insert into red_ferroviaria.responsables (linea, ramal, km_desde, km_hasta, funcion, empresa, tipo, cambio_id,
             vigente_desde)
      values ('san-martin', 'q', 0, 10, 'mantenimiento', 'via-norte', 'subcontratista',
              (select min(id) from red_ferroviaria.cambios), '2027-03-10')`.execute(base.db);
    await expect(directo).rejects.toMatchObject({ code: "23514" });
    expect(await responsablesALaFecha(base.db, { fecha: "2027-06-01", ramal: "q" })).toEqual([]);
  });

  it("REQ-RED-006: exactamente un responsable de cada función por km: otro en los mismos km se rechaza, también en paralelo", async () => {
    const superpuesto = await errorDe(asignar({ kmDesde: 70, kmHasta: 100, empresa: "otra" }));
    expect(superpuesto).toMatchObject({ codigo: "responsable-superpuesto", estado: 409 });
    // La circulación de esos mismos km es otra función: vale.
    await asignar({ funcion: "circulacion", tipo: "operador-de-pasajeros", empresa: "sofse", autorizacion: null });

    const resultados = await Promise.allSettled([
      asignar({ ramal: "paralelo", kmDesde: 0, kmHasta: 20 }),
      asignar({ ramal: "paralelo", kmDesde: 10, kmHasta: 30, empresa: "otra" }),
    ]);
    const rechazos = resultados.filter((r) => r.status === "rejected");
    expect(rechazos).toHaveLength(1);
    expect((rechazos[0] as PromiseRejectedResult).reason).toMatchObject({ codigo: "responsable-superpuesto" });
  });

  it("REQ-RED-006: los km fuera de la red concesionada o de un ramal que no existe se rechazan", async () => {
    const fuera = await errorDe(asignar({ ramal: "q", kmDesde: 30, kmHasta: 60 }));
    expect(fuera).toMatchObject({ codigo: "responsable-fuera-de-la-concesion", estado: 422 });
    expect((await errorDe(asignar({ ramal: "no-existe" }))).estado).toBe(404);
  });

  it("REQ-RED-006: la baja devuelve los km al concesionario desde su fecha, con su cambio, y no se repite", async () => {
    const asignado = await asignar({ ramal: "q", kmDesde: 0, kmHasta: 40, empresa: "via-sur" });
    const conBaja = await darDeBajaResponsable(
      base.db,
      {
        responsableId: asignado.responsableId,
        acto: "Rescisión 1/2027",
        actoFecha: "2027-03-10",
        vigenteDesde: "2027-05-01",
      },
      ACTOR,
      RELOJ,
    );
    expect(conBaja).toMatchObject({ vigenteHasta: "2027-05-01", baja: { acto: "Rescisión 1/2027" } });
    expect(await responsablesALaFecha(base.db, { fecha: "2027-04-30", ramal: "q" })).toHaveLength(1);
    expect(await responsablesALaFecha(base.db, { fecha: "2027-05-01", ramal: "q" })).toEqual([]);
    const otraVez = await errorDe(
      darDeBajaResponsable(
        base.db,
        {
          responsableId: asignado.responsableId,
          acto: "Rescisión 1/2027",
          actoFecha: "2027-03-10",
          vigenteDesde: "2027-06-01",
        },
        ACTOR,
        RELOJ,
      ),
    );
    expect(otraVez).toMatchObject({ codigo: "cambio-invalido" });
    const { rows } = await sql<{ n: number }>`
      select count(*)::int as n from eventos.outbox
       where tipo = 'red-ferroviaria.responsable-dado-de-baja'
         and datos->>'responsableId' = ${asignado.responsableId}`.execute(base.db);
    expect(rows[0]?.n).toBe(1);
  });
});

describe("responsablesDelKm y ramalesAsignados", () => {
  it("REQ-RED-006: cada km tiene un responsable de mantenimiento y uno de circulación; por defecto, el concesionario", async () => {
    const tramoP = { ramal: "p", kmDesde: 0, kmHasta: 100, vigenteDesde: "2026-01-01", vigenteHasta: null };
    const asignaciones = await responsablesALaFecha(base.db, { fecha: "2027-06-01", ramal: "p" });
    const en60 = responsablesDelKm(asignaciones, tramoP, { km: 60, fecha: "2027-06-01" });
    expect(en60.mantenimiento).toMatchObject({ porDefecto: false, empresa: "via-norte", tipo: "subcontratista" });
    expect(en60.circulacion).toMatchObject({ porDefecto: false, empresa: "sofse", tipo: "operador-de-pasajeros" });
    const en10 = responsablesDelKm(asignaciones, tramoP, { km: 10, fecha: "2027-06-01" });
    expect(en10).toEqual({
      mantenimiento: {
        porDefecto: true,
        responsableId: null,
        empresa: "concesionaria",
        tipo: "concesionario",
        instrumento: { acto: "Contrato de concesión, art. 21", fecha: null },
        autorizacion: null,
        kmDesde: 0,
        kmHasta: 100,
        vigenteDesde: "2026-01-01",
        vigenteHasta: null,
      },
      circulacion: expect.objectContaining({ porDefecto: true, empresa: "concesionaria" }),
    });
  });

  it("REQ-RED-006: ramalesAsignados devuelve los { linea, ramal } que una empresa mantiene u opera a esa fecha", async () => {
    expect(await ramalesAsignados(base.db, { empresa: "via-norte", fecha: "2027-06-01" })).toEqual([
      { linea: "san-martin", ramal: "p" },
      { linea: "san-martin", ramal: "paralelo" },
    ]);
    expect(await ramalesAsignados(base.db, { empresa: "via-norte", fecha: "2027-01-01" })).toEqual([]);
    expect(await ramalesAsignados(base.db, { empresa: "via-sur", fecha: "2027-04-01" })).toEqual([
      { linea: "san-martin", ramal: "q" },
    ]);
    // q lo mantiene via-sur, pero su circulación sigue siendo del concesionario, por defecto.
    expect(await ramalesAsignados(base.db, { empresa: "concesionaria", fecha: "2027-04-01" })).toEqual([
      { linea: "san-martin", ramal: "p" },
      { linea: "san-martin", ramal: "paralelo" },
      { linea: "san-martin", ramal: "q" },
      { linea: "urquiza", ramal: "u1" },
    ]);
    expect(await ramalesAsignados(base.db, { empresa: "Nadie", fecha: "2027-04-01" })).toEqual([]);
    await expect(ramalesAsignados(base.db, { empresa: "via-norte", fecha: "ayer" })).rejects.toMatchObject({
      codigo: "ubicacion-invalida",
    });
  });
});
