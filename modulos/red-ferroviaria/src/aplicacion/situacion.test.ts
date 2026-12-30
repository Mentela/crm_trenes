// Situación de cada tramo contra una base efímera real (ADR 0006), migrada con todo el monorepo: el cambio registra el
// cambio con su vigencia, le pone la baja a la situación anterior, crea la nueva, audita y publica en la misma
// transacción; la consulta a una fecha pasada devuelve la que regía ese día.
import path from "node:path";
import { sql } from "@crm/db";
import { type BaseDePrueba, crearBaseDePrueba } from "@crm/db/pruebas";
import { ErrorDeDominio, relojFijo } from "@crm/nucleo";
import { darDeAltaLinea, darDeAltaRamal } from "@crm/red";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { DatosDeCambioDeSituacion } from "../dominio/situacion.ts";
import { cambiarSituacion, situacionesALaFecha, situacionesDelTramo } from "./situacion.ts";
import { registrarTramo } from "./tramos.ts";

const RAIZ = path.resolve(import.meta.dirname, "../../../..");
const ACTOR = { actor: "usuario:vyo-1" };
/** Hoy es el 10 de marzo de 2027 en Argentina. */
const RELOJ = relojFijo("2027-03-10T15:00:00Z");

let base: BaseDePrueba;

const alta = async (ramal: string) =>
  (
    await registrarTramo(
      base.db,
      {
        ramal,
        kmDesde: 0,
        kmHasta: 100,
        origen: { tipo: "anexo-i", linea: "belgrano", pagina: 24, fila: 3 },
        vigenteDesde: "2026-01-01",
      },
      ACTOR,
    )
  ).tramoId;

const cambiar = (tramoId: string, datos: Partial<DatosDeCambioDeSituacion> = {}) =>
  cambiarSituacion(
    base.db,
    {
      tramoId,
      situacion: "en-operacion",
      causa: "Anexo I: en operación",
      acto: "Acta de toma de posesión",
      actoFecha: "2027-01-01",
      fundamento: "Se carga la situación a la toma de posesión",
      ...datos,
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

beforeAll(async () => {
  base = await crearBaseDePrueba();
  await base.migrar(RAIZ);
  await base.db.transaction().execute(async (trx) => {
    await darDeAltaLinea(trx, { codigo: "belgrano", nombre: "Belgrano" });
    for (const id of ["c", "c3", "c6", "c12", "c14"]) await darDeAltaRamal(trx, { id, linea: "belgrano", nombre: id });
  });
});

afterAll(() => base?.cerrar());

describe("cambiarSituacion", () => {
  it("REQ-RED-005: la situación queda con fecha desde, causa y acto; cada cambio publica el tramo con la anterior y la nueva", async () => {
    const tramoId = await alta("c");
    const primera = await cambiar(tramoId);
    expect(primera).toMatchObject({
      tramoId,
      linea: "belgrano",
      ramal: "c",
      situacion: "en-operacion",
      causa: "Anexo I: en operación",
      habilitacion: null,
      vigenteDesde: "2027-01-01",
      vigenteHasta: null,
      cambio: { acto: "Acta de toma de posesión", actoFecha: "2027-01-01", retroactivo: true, autor: "usuario:vyo-1" },
    });
    const clausura = await cambiar(tramoId, {
      situacion: "clausurado-transitorio",
      causa: "Intrusiones en la zona de vía",
      acto: "Nota AC 9/2027",
      actoFecha: "2027-03-10",
      fundamento: null,
    });

    const { rows } = await sql<{ datos: Record<string, unknown> }>`
      select datos from eventos.outbox
       where tipo = 'red-ferroviaria.situacion-cambiada' and datos->>'tramoId' = ${tramoId}
       order by datos->'nueva'->>'vigenteDesde'`.execute(base.db);
    // T1-422 (Ley 25.326): la causa y el fundamento son textos libres, y el evento no los lleva.
    const enElEvento = (s: typeof primera) => ({
      ...{ ...s, causa: "[reservado]" },
      cambio: { ...s.cambio, fundamento: s.cambio.fundamento && "[reservado]" },
    });
    expect(rows.map((r) => r.datos)).toEqual([
      { tramoId, linea: "belgrano", ramal: "c", anterior: null, nueva: enElEvento(primera) },
      {
        tramoId,
        linea: "belgrano",
        ramal: "c",
        anterior: { ...enElEvento(primera), vigenteHasta: "2027-03-10" },
        nueva: enElEvento(clausura),
      },
    ]);
    const auditorias = await sql<{ n: number }>`
      select count(*)::int as n from auditoria.registro
       where recurso = ${`red-ferroviaria.tramo/${tramoId}`} and accion = 'cambiar-situacion'`.execute(base.db);
    expect(auditorias.rows[0]?.n).toBe(2);
    expect(await situacionesDelTramo(base.db, { tramoId })).toEqual([
      { ...primera, vigenteHasta: "2027-03-10" },
      clausura,
    ]);
  });

  it("REQ-RED-005: la consulta a una fecha pasada devuelve la situación que regía ese día", async () => {
    const tramoId = await alta("c3");
    const enOperacion = await cambiar(tramoId);
    const sinOperacion = await cambiar(tramoId, {
      situacion: "sin-operacion",
      causa: "Puente dañado",
      acto: "Nota AC 2/2027",
      actoFecha: "2027-02-01",
      fundamento: "Se registra tarde",
    });
    const el = (fecha: string) => situacionesALaFecha(base.db, { fecha, tramoIds: [tramoId] });
    expect(await el("2026-12-31")).toEqual([]);
    expect(await el("2027-01-15")).toEqual([{ ...enOperacion, vigenteHasta: "2027-02-01" }]);
    expect(await el("2027-02-01")).toEqual([sinOperacion]);
    expect((await situacionesALaFecha(base.db, { fecha: "2027-01-15" })).map((s) => s.tramoId)).toContain(tramoId);
  });

  it("REQ-RED-005: un tramo no operativo solo pasa a «en operación» con la habilitación de la obra registrada", async () => {
    const tramoId = await alta("c6");
    await cambiar(tramoId, { situacion: "clausurado-definitivo", causa: "Ramal clausurado (anexo I, p. 24)" });
    const sinObra = await errorDe(cambiar(tramoId, { actoFecha: "2027-03-01", causa: "Reapertura" }));
    expect(sinObra).toMatchObject({ codigo: "cambio-invalido", estado: 422 });
    expect(sinObra.errores?.map((e) => e.campo)).toEqual(["habilitacion"]);
    expect(await situacionesDelTramo(base.db, { tramoId })).toHaveLength(1);

    const habilitacion = { obra: "OA-2027-004", acto: "Acta de habilitación 4/2027", fecha: "2027-02-28" };
    const reabierto = await cambiar(tramoId, { actoFecha: "2027-03-01", causa: "Reapertura", habilitacion });
    expect(reabierto).toMatchObject({ situacion: "en-operacion", habilitacion });
    expect(await situacionesDelTramo(base.db, { tramoId })).toEqual([
      expect.objectContaining({ situacion: "clausurado-definitivo", vigenteHasta: "2027-03-01" }),
      reabierto,
    ]);
  });

  it("REQ-RED-005: rechaza un tramo que no existe o que no rige en la fecha, sin dejar rastro", async () => {
    expect((await errorDe(cambiar("999999"))).estado).toBe(404);
    expect((await errorDe(cambiar("no-es-un-id"))).estado).toBe(404);
    const tramoId = await alta("c12");
    const antes = await errorDe(cambiar(tramoId, { actoFecha: "2025-06-01" }));
    expect(antes).toMatchObject({ codigo: "tramo-sin-vigencia", estado: 422 });
    const { rows } = await sql<{ n: number }>`
      select count(*)::int as n from red_ferroviaria.cambios where recurso = ${`tramo/${tramoId}`}`.execute(base.db);
    expect(rows[0]?.n).toBe(0);
  });

  it("REQ-RED-005: una situación no se borra ni se pisa en la base: solo se le pone la baja", async () => {
    await expect(base.pool.query("delete from red_ferroviaria.situaciones")).rejects.toMatchObject({ code: "42501" });
    await expect(base.pool.query("truncate red_ferroviaria.situaciones")).rejects.toMatchObject({ code: "42501" });
    await expect(base.pool.query("truncate red_ferroviaria.responsables")).rejects.toMatchObject({ code: "42501" });
    await expect(
      base.pool.query("update red_ferroviaria.situaciones set causa = 'Otra' where vigente_hasta is not null"),
    ).rejects.toMatchObject({ code: "23001", message: expect.stringContaining("no se pisa") });
  });

  it("REQ-RED-005: entre dos cambios en paralelo de la misma situación, uno se rechaza", async () => {
    const tramoId = await alta("c14");
    const resultados = await Promise.allSettled([
      cambiar(tramoId),
      cambiar(tramoId, { situacion: "sin-operacion", causa: "Sin servicio" }),
    ]);
    expect(resultados.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    expect(await situacionesDelTramo(base.db, { tramoId })).toHaveLength(1);
  });
});
