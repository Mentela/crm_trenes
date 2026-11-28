// La migración de cambios y versiones de tramos contra una base efímera real (ADR 0006), migrada con todo el monorepo
// como crm_migrador (ADR 0011): la base es la última línea de defensa de REQ-RED-033 y REQ-RED-003.
import path from "node:path";
import { type BaseDePrueba, crearBaseDePrueba } from "@crm/db/pruebas";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const RAIZ = path.resolve(import.meta.dirname, "../../../..");

let base: BaseDePrueba;

function insertarCambio(valores: {
  acto?: string | null;
  actoFecha?: string | null;
  fundamento?: string | null;
  autor?: string;
  retroactivo?: boolean;
}) {
  const {
    acto = "Nota AC 1/2027",
    actoFecha = "2027-01-01",
    fundamento = null,
    autor = "usuario:x",
    retroactivo = false,
  } = valores;
  return base.pool.query<{ id: string }>(
    `insert into red_ferroviaria.cambios (recurso, tipo, vigente_desde, acto, acto_fecha, fundamento, autor, retroactivo)
     values ('tramo/1', 'progresivas', '2027-02-01', $1, $2, $3, $4, $5) returning id::text as id`,
    [acto, actoFecha, fundamento, autor, retroactivo],
  );
}

function insertarVersion(valores: {
  ramal: string;
  desde: string;
  hasta?: string | null;
  tramoId?: string | null;
  cambioId?: string | null;
  km?: [number, number];
}) {
  const { ramal, desde, hasta = null, tramoId = null, cambioId = null, km = [0, 10] } = valores;
  return base.pool.query<{ id: string; tramo_id: string }>(
    `insert into red_ferroviaria.tramos (linea, ramal, km_desde, km_hasta, origen_tipo, origen_linea, origen_pagina,
       origen_fila, vigente_desde, vigente_hasta, tramo_id, cambio_id)
     values ('belgrano', $1, $2, $3, 'anexo-i', 'belgrano', 1, 1, $4, $5, $6, $7)
     returning id::text as id, tramo_id::text as tramo_id`,
    [ramal, km[0], km[1], desde, hasta, tramoId, cambioId],
  );
}

beforeAll(async () => {
  base = await crearBaseDePrueba();
  await base.migrar(RAIZ);
});

afterAll(() => base?.cerrar());

describe("cambios de la red", () => {
  it("REQ-RED-033: la base rechaza un cambio sin acto ni fundamento, un acto sin fecha, sin autor o retroactivo sin fundamento", async () => {
    for (const valores of [
      { acto: null, actoFecha: null },
      { acto: " ", actoFecha: "2027-01-01", fundamento: " " },
      { actoFecha: null },
      { autor: " " },
      { retroactivo: true },
      { retroactivo: true, fundamento: "  " },
    ]) {
      await expect(insertarCambio(valores), JSON.stringify(valores)).rejects.toMatchObject({ code: "23514" });
    }
    await insertarCambio({ acto: null, actoFecha: null, fundamento: "Relevamiento" });
    await insertarCambio({ retroactivo: true, fundamento: "La AC lo ordena desde antes" });
  });

  it("REQ-RED-033: un cambio registrado no se edita ni se borra", async () => {
    const { rows } = await insertarCambio({});
    const id = rows[0]?.id;
    await expect(
      base.pool.query("update red_ferroviaria.cambios set autor = 'otro' where id = $1", [id]),
    ).rejects.toMatchObject({ code: "23001" });
    await expect(base.pool.query("delete from red_ferroviaria.cambios")).rejects.toMatchObject({ code: "42501" });
    // Junto con los tramos que lo referencian (si no, la clave foránea ya lo impide): lo rechaza el trigger.
    await expect(base.pool.query("truncate red_ferroviaria.cambios, red_ferroviaria.tramos")).rejects.toMatchObject({
      code: "42501",
      message: expect.stringContaining("cambios no admite TRUNCATE"),
    });
  });

  it("la aplicación (crm_app) lee y agrega cambios, pero no los edita ni los borra", async () => {
    const { rows } = await base.poolApp.query(`
      select has_table_privilege('red_ferroviaria.cambios', 'select') as leer,
             has_table_privilege('red_ferroviaria.cambios', 'insert') as agregar,
             has_table_privilege('red_ferroviaria.cambios', 'update') as editar,
             has_table_privilege('red_ferroviaria.cambios', 'delete') as borrar`);
    expect(rows[0]).toEqual({ leer: true, agregar: true, editar: false, borrar: false });
  });
});

describe("versiones de un tramo", () => {
  it("REQ-RED-003: la primera versión es su propio tramo; una versión nueva necesita el cambio que la crea", async () => {
    const { rows } = await insertarVersion({ ramal: "v1", desde: "2026-01-01", hasta: "2027-02-01" });
    const primera = rows[0] as { id: string; tramo_id: string };
    expect(primera.tramo_id).toBe(primera.id);
    await expect(insertarVersion({ ramal: "v1", desde: "2027-02-01", tramoId: primera.id })).rejects.toMatchObject({
      code: "23514",
      message: expect.stringContaining("necesita el cambio"),
    });
    const cambio = await insertarCambio({});
    const segunda = await insertarVersion({
      ramal: "v1",
      desde: "2027-02-01",
      tramoId: primera.id,
      cambioId: cambio.rows[0]?.id,
      km: [100, 110],
    });
    expect(segunda.rows[0]?.tramo_id).toBe(primera.id);
  });

  it("REQ-RED-003: dos versiones del mismo tramo no rigen a la vez, aunque no compartan km", async () => {
    const { rows } = await insertarVersion({ ramal: "v2", desde: "2026-01-01" });
    const primera = rows[0] as { id: string };
    const cambio = await insertarCambio({});
    await expect(
      insertarVersion({
        ramal: "v2",
        desde: "2027-01-01",
        tramoId: primera.id,
        cambioId: cambio.rows[0]?.id,
        km: [50, 60],
      }),
    ).rejects.toMatchObject({ code: "23P01" });
  });

  it("REQ-RED-003: una versión no cambia de tramo ni de cambio", async () => {
    const { rows } = await insertarVersion({ ramal: "v3", desde: "2026-01-01" });
    const cambio = await insertarCambio({});
    await expect(
      base.pool.query("update red_ferroviaria.tramos set cambio_id = $1 where id = $2", [
        cambio.rows[0]?.id,
        rows[0]?.id,
      ]),
    ).rejects.toMatchObject({ code: "23001" });
    await expect(
      base.pool.query("update red_ferroviaria.tramos set tramo_id = 1 where id = $1", [rows[0]?.id]),
    ).rejects.toMatchObject({ code: "23001" });
  });
});
