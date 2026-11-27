// Jurisdicción de la red contra una base efímera real (ADR 0006), migrada con todo el monorepo: el alta escribe, audita
// y publica en la misma transacción; dos provincias para el mismo km se rechazan y los km concesionados sin provincia
// se listan.
import path from "node:path";
import { sql } from "@crm/db";
import { type BaseDePrueba, crearBaseDePrueba } from "@crm/db/pruebas";
import { ErrorDeDominio } from "@crm/nucleo";
import { darDeAltaLinea, darDeAltaRamal } from "@crm/red";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { DatosDeJurisdiccion } from "../dominio/jurisdiccion.ts";
import { huecosDeJurisdiccion, jurisdiccionesALaFecha, registrarJurisdiccion } from "./jurisdicciones.ts";
import { registrarTramo } from "./tramos.ts";

const RAIZ = path.resolve(import.meta.dirname, "../../../..");
const ACTOR = { actor: "usuario:vyo-1" };

let base: BaseDePrueba;

const segmento = (cambios: Partial<DatosDeJurisdiccion> = {}): DatosDeJurisdiccion => ({
  ramal: "c",
  kmDesde: 0,
  kmHasta: 100,
  provincia: "AR-B",
  fuente: "PBCP Belgrano anexo 1, mapa",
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

beforeAll(async () => {
  base = await crearBaseDePrueba();
  await base.migrar(RAIZ);
  await base.db.transaction().execute(async (trx) => {
    await darDeAltaLinea(trx, { codigo: "belgrano", nombre: "Belgrano" });
    for (const id of ["c", "c3", "concurrente"]) await darDeAltaRamal(trx, { id, linea: "belgrano", nombre: id });
  });
});

afterAll(() => base?.cerrar());

describe("registrarJurisdiccion", () => {
  it("REQ-RED-020: guarda el segmento con su provincia y municipio, lo audita y publica el evento", async () => {
    const registrada = await registrarJurisdiccion(base.db, segmento({ municipio: "Pilar" }), ACTOR);
    expect(registrada).toEqual({
      jurisdiccionId: expect.stringMatching(/^\d+$/),
      linea: "belgrano",
      ramal: "c",
      kmDesde: 0,
      kmHasta: 100,
      provincia: { codigo: "AR-B", nombre: "Buenos Aires" },
      departamento: null,
      municipio: "Pilar",
      fuente: "PBCP Belgrano anexo 1, mapa",
      vigenteDesde: "2026-01-01",
      vigenteHasta: null,
    });
    const { rows } = await sql<{ eventos: number; auditorias: number }>`
      select (select count(*)::int from eventos.outbox
               where tipo = 'red-ferroviaria.jurisdiccion-registrada'
                 and datos->>'jurisdiccionId' = ${registrada.jurisdiccionId}) as eventos,
             (select count(*)::int from auditoria.registro
               where recurso = ${`red-ferroviaria.jurisdiccion/${registrada.jurisdiccionId}`}) as auditorias`.execute(
      base.db,
    );
    expect(rows[0]).toEqual({ eventos: 1, auditorias: 1 });
    expect(await jurisdiccionesALaFecha(base.db, { fecha: "2026-06-01", ramal: "c" })).toEqual([registrada]);
  });

  it("REQ-RED-020: rechaza dos provincias para el mismo km y un segmento inválido, sin dejar rastro", async () => {
    const superpuesta = await errorDe(
      registrarJurisdiccion(base.db, segmento({ kmDesde: 150, kmHasta: 99, provincia: "AR-S" }), ACTOR),
    );
    expect(superpuesta).toMatchObject({ codigo: "jurisdiccion-superpuesta", estado: 409 });
    const invalida = await errorDe(registrarJurisdiccion(base.db, segmento({ provincia: "XX" as never }), ACTOR));
    expect(invalida).toMatchObject({ codigo: "jurisdiccion-invalida", estado: 422 });
    expect((await errorDe(registrarJurisdiccion(base.db, segmento({ ramal: "no-existe" }), ACTOR))).estado).toBe(404);
    expect(await jurisdiccionesALaFecha(base.db, { fecha: "2026-06-01", ramal: "c" })).toHaveLength(1);
  });

  it("REQ-RED-020: entre dos altas en paralelo que se superponen, una se rechaza", async () => {
    const resultados = await Promise.allSettled([
      registrarJurisdiccion(base.db, segmento({ ramal: "concurrente" }), ACTOR),
      registrarJurisdiccion(base.db, segmento({ ramal: "concurrente", kmDesde: 50, kmHasta: 150 }), ACTOR),
    ]);
    const rechazos = resultados.filter((r) => r.status === "rejected");
    expect(rechazos).toHaveLength(1);
    expect((rechazos[0] as PromiseRejectedResult).reason).toMatchObject({ codigo: "jurisdiccion-superpuesta" });
  });
});

describe("huecosDeJurisdiccion", () => {
  it("REQ-RED-020: lista los km de la red concesionada sin provincia, y nada cuando cada km cae en una", async () => {
    const tramo = (ramal: string, kmDesde: number, kmHasta: number) =>
      registrarTramo(
        base.db,
        {
          ramal,
          kmDesde,
          kmHasta,
          origen: { tipo: "anexo-i", linea: "belgrano", pagina: 22, fila: 1 },
          vigenteDesde: "2026-01-01",
        },
        ACTOR,
      );
    const { tramoId: enC } = await tramo("c", 0, 200);
    const { tramoId: enC3 } = await tramo("c3", 80, 0);
    await registrarJurisdiccion(base.db, segmento({ ramal: "c3", kmDesde: 0, kmHasta: 80, provincia: "AR-S" }), ACTOR);

    expect(await huecosDeJurisdiccion(base.db, { fecha: "2026-06-01" })).toEqual([
      { tramoId: enC, ramal: "c", kmDesde: 100, kmHasta: 200 },
    ]);
    await registrarJurisdiccion(base.db, segmento({ kmDesde: 100, kmHasta: 200, provincia: "AR-S" }), ACTOR);
    expect(await huecosDeJurisdiccion(base.db, { fecha: "2026-06-01" })).toEqual([]);
    expect(await huecosDeJurisdiccion(base.db, { fecha: "2026-06-01", ramal: "c3" })).toEqual([]);
    expect(enC3).toMatch(/^\d+$/);
  });
});
