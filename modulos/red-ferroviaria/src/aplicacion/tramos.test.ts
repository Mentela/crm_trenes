// Alta de un tramo concesionado contra una base efímera real (ADR 0006), migrada con todo el monorepo: el caso de uso
// lee el ramal de `plataforma/red`, escribe el tramo, audita y publica en la misma transacción. Corre con el rol
// administrador de la base de prueba: `crm_app` todavía no tiene USAGE sobre los esquemas `red`, `auditoria` ni
// `eventos` (los otorgamientos de la plataforma son de otras tareas, ADR 0011); lo que ve `crm_app` de la tabla del
// módulo lo prueba `db/migraciones.test.ts`.
import path from "node:path";
import { sql } from "@crm/db";
import { type BaseDePrueba, crearBaseDePrueba } from "@crm/db/pruebas";
import { ErrorDeDominio } from "@crm/nucleo";
import { darDeAltaLinea, darDeAltaRamal } from "@crm/red";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { DatosDeTramo } from "../dominio/tramos.ts";
import { registrarTramo } from "./tramos.ts";

const RAIZ = path.resolve(import.meta.dirname, "../../../..");
const ACTOR = { actor: "usuario:vyo-1" };

let base: BaseDePrueba;
let app: BaseDePrueba["db"];

const datos = (cambios: Partial<DatosDeTramo> = {}): DatosDeTramo => ({
  ramal: "c",
  kmDesde: 0,
  kmHasta: 100,
  origen: { tipo: "anexo-i", linea: "belgrano", pagina: 22, fila: 7 },
  vigenteDesde: "2026-01-01",
  ...cambios,
});

async function errorDe(promesa: Promise<unknown>) {
  try {
    await promesa;
  } catch (error) {
    if (error instanceof ErrorDeDominio) return error;
    throw error;
  }
  throw new Error("se esperaba un ErrorDeDominio");
}

async function contar(ramal: string) {
  const { rows } = await sql<{ tramos: number; eventos: number; auditorias: number }>`
    select (select count(*)::int from red_ferroviaria.tramos where ramal = ${ramal}) as tramos,
           (select count(*)::int from eventos.outbox
             where tipo = 'red-ferroviaria.tramo-registrado' and datos->>'ramal' = ${ramal}) as eventos,
           (select count(*)::int from auditoria.registro
             where recurso like 'red-ferroviaria.tramo/%' and despues->>'ramal' = ${ramal}) as auditorias`.execute(
    base.db,
  );
  return rows[0];
}

beforeAll(async () => {
  base = await crearBaseDePrueba();
  await base.migrar(RAIZ);
  app = base.db;
  await base.db.transaction().execute(async (trx) => {
    await darDeAltaLinea(trx, { codigo: "belgrano", nombre: "Belgrano" });
    await darDeAltaLinea(trx, { codigo: "urquiza", nombre: "Urquiza" });
    for (const id of ["c", "c3", "c12", "f1", "concurrente"]) {
      await darDeAltaRamal(trx, { id, linea: "belgrano", nombre: `Ramal ${id}` });
    }
  });
});

afterAll(() => base?.cerrar());

describe("registrarTramo", () => {
  it("REQ-RED-001: guarda el tramo con su origen en el anexo I, lo audita y publica el evento en la misma transacción", async () => {
    const tramo = await registrarTramo(app, datos(), ACTOR);

    expect(tramo).toEqual({
      tramoId: expect.stringMatching(/^\d+$/),
      linea: "belgrano",
      ramal: "c",
      kmDesde: 0,
      kmHasta: 100,
      origen: { tipo: "anexo-i", linea: "belgrano", pagina: 22, fila: 7 },
      vigenteDesde: "2026-01-01",
      vigenteHasta: null,
    });
    const { rows } = await sql`
      select linea, ramal, km_desde, km_hasta, origen_tipo, origen_linea, origen_pagina, origen_fila,
             vigente_desde::text as vigente_desde, vigente_hasta
        from red_ferroviaria.tramos where id = ${tramo.tramoId}::bigint`.execute(base.db);
    expect(rows).toEqual([
      {
        linea: "belgrano",
        ramal: "c",
        km_desde: "0.000",
        km_hasta: "100.000",
        origen_tipo: "anexo-i",
        origen_linea: "belgrano",
        origen_pagina: 22,
        origen_fila: 7,
        vigente_desde: "2026-01-01",
        vigente_hasta: null,
      },
    ]);
    const auditoria = await sql<{ actor: string; accion: string; despues: unknown }>`
      select actor, accion, despues from auditoria.registro
       where recurso = ${`red-ferroviaria.tramo/${tramo.tramoId}`}`.execute(base.db);
    expect(auditoria.rows).toEqual([{ actor: "usuario:vyo-1", accion: "crear", despues: tramo }]);
    const eventos = await sql<{ version: number; datos: unknown; reservados: string[] }>`
      select version, datos, reservados from eventos.outbox
       where tipo = 'red-ferroviaria.tramo-registrado' and datos->>'tramoId' = ${tramo.tramoId}`.execute(base.db);
    expect(eventos.rows).toEqual([{ version: 1, datos: tramo, reservados: [] }]);
  });

  it("REQ-RED-001: guarda un tramo afectado después con el acto de afectación y su fecha", async () => {
    const origen = { tipo: "acto-de-afectacion", acto: "Resolución MT 45/2027", fecha: "2027-05-02" } as const;
    const tramo = await registrarTramo(
      app,
      datos({ ramal: "c3", kmDesde: 310.5, kmHasta: 280.25, origen, vigenteDesde: "2027-05-02" }),
      ACTOR,
    );
    expect(tramo).toMatchObject({ ramal: "c3", kmDesde: 310.5, kmHasta: 280.25, origen });
    const { rows } = await sql`
      select origen_tipo, origen_acto, origen_fecha::text as origen_fecha, origen_linea
        from red_ferroviaria.tramos where id = ${tramo.tramoId}::bigint`.execute(base.db);
    expect(rows).toEqual([
      {
        origen_tipo: "acto-de-afectacion",
        origen_acto: "Resolución MT 45/2027",
        origen_fecha: "2027-05-02",
        origen_linea: null,
      },
    ]);
  });

  it("REQ-RED-001: rechaza un tramo sin origen y no deja nada escrito", async () => {
    const sinOrigen = { ...datos({ ramal: "c12" }), origen: undefined } as unknown as DatosDeTramo;
    const error = await errorDe(registrarTramo(app, sinOrigen, ACTOR));
    expect(error).toMatchObject({ codigo: "tramo-invalido", estado: 422 });
    expect(error.errores?.map((e) => e.campo)).toEqual(["origen"]);
    expect(await contar("c12")).toEqual({ tramos: 0, eventos: 0, auditorias: 0 });
  });

  it("REQ-RED-001: rechaza un tramo que se superpone con otro vigente del mismo ramal", async () => {
    await registrarTramo(app, datos({ ramal: "f1", kmDesde: 0, kmHasta: 50 }), ACTOR);
    const error = await errorDe(registrarTramo(app, datos({ ramal: "f1", kmDesde: 60, kmHasta: 40 }), ACTOR));
    expect(error).toMatchObject({ codigo: "tramo-superpuesto", estado: 409 });
    expect(error.message).toContain("km 0 a 50");
    // Uno que ya tenía la baja cuando empieza el nuevo tampoco puede volver a regir en ese lapso.
    const anterior = datos({
      ramal: "f1",
      kmDesde: 10,
      kmHasta: 20,
      vigenteDesde: "2020-01-01",
      vigenteHasta: "2026-02-01",
    });
    expect(await errorDe(registrarTramo(app, anterior, ACTOR))).toMatchObject({ codigo: "tramo-superpuesto" });
    expect(await contar("f1")).toEqual({ tramos: 1, eventos: 1, auditorias: 1 });
  });

  it("REQ-RED-001: acepta el tramo contiguo y el que dejó de regir antes de que empiece el otro", async () => {
    await registrarTramo(app, datos({ ramal: "f1", kmDesde: 50, kmHasta: 75.5 }), ACTOR);
    await registrarTramo(
      app,
      datos({ ramal: "f1", kmDesde: 0, kmHasta: 50, vigenteDesde: "2020-01-01", vigenteHasta: "2026-01-01" }),
      ACTOR,
    );
    expect(await contar("f1")).toEqual({ tramos: 3, eventos: 3, auditorias: 3 });
  });

  it("REQ-RED-001: dos altas superpuestas a la vez dejan una sola; la otra se rechaza como superpuesta", async () => {
    const resultados = await Promise.allSettled([
      registrarTramo(app, datos({ ramal: "concurrente", kmDesde: 0, kmHasta: 10 }), ACTOR),
      registrarTramo(app, datos({ ramal: "concurrente", kmDesde: 5, kmHasta: 15 }), ACTOR),
      registrarTramo(app, datos({ ramal: "concurrente", kmDesde: 8, kmHasta: 12 }), ACTOR),
    ]);
    const rechazos = resultados.filter((r) => r.status === "rejected").map((r) => (r as PromiseRejectedResult).reason);
    expect(resultados.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    for (const rechazo of rechazos) {
      expect(rechazo).toMatchObject({ codigo: "tramo-superpuesto", estado: 409 });
    }
    expect(await contar("concurrente")).toEqual({ tramos: 1, eventos: 1, auditorias: 1 });
  });

  it("REQ-RED-001: el origen del anexo I es el del PBCP de la línea del ramal", async () => {
    const origen = { tipo: "anexo-i", linea: "urquiza", pagina: 21, fila: 3 } as const;
    const error = await errorDe(registrarTramo(app, datos({ ramal: "c12", origen }), ACTOR));
    expect(error).toMatchObject({ codigo: "tramo-invalido", estado: 422 });
    expect(error.errores?.map((e) => e.campo)).toEqual(["origen.linea"]);
  });

  it("un ramal que no está en la red no se encuentra", async () => {
    expect(await errorDe(registrarTramo(app, datos({ ramal: "inexistente" }), ACTOR))).toMatchObject({
      codigo: "no-encontrado",
      estado: 404,
    });
  });

  it("dentro de la transacción de otro caso de uso, si ese se revierte no queda el tramo, ni su auditoría ni su evento", async () => {
    const revertir = new Error("el caso de uso que llama falló después");
    await expect(
      base.db.transaction().execute(async (trx) => {
        await registrarTramo(trx, datos({ ramal: "c12", kmDesde: 0, kmHasta: 5 }), ACTOR);
        throw revertir;
      }),
    ).rejects.toBe(revertir);
    expect(await contar("c12")).toEqual({ tramos: 0, eventos: 0, auditorias: 0 });
  });
});
