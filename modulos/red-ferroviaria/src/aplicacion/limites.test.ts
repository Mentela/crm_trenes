// Límites de la concesión contra una base efímera real (ADR 0006), migrada con todo el monorepo: el alta lee el ramal
// de `plataforma/red`, escribe, audita y publica en la misma transacción, y ningún tramo concesionado cruza un límite,
// ni al dar de alta el límite, ni al dar de alta un tramo, ni al cambiar sus progresivas.
import path from "node:path";
import { sql } from "@crm/db";
import { type BaseDePrueba, crearBaseDePrueba } from "@crm/db/pruebas";
import { ErrorDeDominio, relojFijo } from "@crm/nucleo";
import { darDeAltaLinea, darDeAltaRamal } from "@crm/red";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { DatosDeLimite } from "../dominio/limites.ts";
import type { DatosDeTramo } from "../dominio/tramos.ts";
import { limitesALaFecha, registrarLimite } from "./limites.ts";
import { cambiarProgresivas } from "./progresivas.ts";
import { registrarTramo } from "./tramos.ts";

const RAIZ = path.resolve(import.meta.dirname, "../../../..");
const ACTOR = { actor: "usuario:vyo-1" };

let base: BaseDePrueba;

const limite = (cambios: Partial<DatosDeLimite> = {}): DatosDeLimite => ({
  ramal: "u-troncal",
  km: "582,400",
  tipo: "fin-de-concesion",
  fuente: "PBCP Urquiza anexo 1, p. 22",
  descripcion: "Garupá",
  vigenteDesde: "2026-01-01",
  ...cambios,
});

const tramo = (ramal: string, kmDesde: number, kmHasta: number, cambios: Partial<DatosDeTramo> = {}) =>
  registrarTramo(
    base.db,
    {
      ramal,
      kmDesde,
      kmHasta,
      origen: { tipo: "anexo-i", linea: "urquiza", pagina: 22, fila: 3 },
      vigenteDesde: "2026-01-01",
      ...cambios,
    },
    ACTOR,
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
    await darDeAltaLinea(trx, { codigo: "urquiza", nombre: "Urquiza" });
    for (const id of ["u-troncal", "u-salto", "u-libres", "u-otro"]) {
      await darDeAltaRamal(trx, { id, linea: "urquiza", nombre: `Ramal ${id}` });
    }
  });
});

afterAll(() => base?.cerrar());

describe("registrarLimite", () => {
  it("REQ-RED-007: guarda el límite (ramal + km, tipo y fuente), lo audita y publica el evento en la misma transacción", async () => {
    const registrado = await registrarLimite(base.db, limite(), ACTOR);
    expect(registrado).toEqual({
      limiteId: expect.stringMatching(/^\d+$/),
      linea: "urquiza",
      ramal: "u-troncal",
      km: 582.4,
      tipo: "fin-de-concesion",
      fuente: "PBCP Urquiza anexo 1, p. 22",
      descripcion: "Garupá",
      vigenteDesde: "2026-01-01",
      vigenteHasta: null,
    });
    const { rows } = await sql<{ eventos: number; auditorias: number }>`
      select (select count(*)::int from eventos.outbox
               where tipo = 'red-ferroviaria.limite-registrado' and datos->>'limiteId' = ${registrado.limiteId}) as eventos,
             (select count(*)::int from auditoria.registro
               where recurso = ${`red-ferroviaria.limite/${registrado.limiteId}`}) as auditorias`.execute(base.db);
    expect(rows[0]).toEqual({ eventos: 1, auditorias: 1 });
    expect(await limitesALaFecha(base.db, { fecha: "2026-06-01", ramal: "u-troncal" })).toEqual([registrado]);
    expect(await limitesALaFecha(base.db, { fecha: "2025-12-31", ramal: "u-troncal" })).toEqual([]);
  });

  it("REQ-RED-007: registra los tres tipos: fin de concesión, empalme con otra red y frontera", async () => {
    await registrarLimite(base.db, limite({ ramal: "u-salto", km: 10, tipo: "empalme", descripcion: null }), ACTOR);
    await registrarLimite(
      base.db,
      limite({ ramal: "u-libres", km: 5, tipo: "frontera", fuente: "PBCP Urquiza anexo 1, p. 28" }),
      ACTOR,
    );
    const tipos = (await limitesALaFecha(base.db, { fecha: "2026-06-01" })).map((l) => l.tipo).sort();
    expect(tipos).toEqual(["empalme", "fin-de-concesion", "frontera"]);
  });

  it("REQ-RED-007: rechaza un límite sin fuente, en un ramal que no existe o repetido en el mismo punto", async () => {
    expect((await errorDe(registrarLimite(base.db, limite({ fuente: "" }), ACTOR))).codigo).toBe("limite-invalido");
    expect((await errorDe(registrarLimite(base.db, limite({ ramal: "no-existe" }), ACTOR))).estado).toBe(404);
    const repetido = await errorDe(registrarLimite(base.db, limite({ tipo: "frontera" }), ACTOR));
    expect(repetido).toMatchObject({ codigo: "limite-repetido", estado: 409 });
  });

  it("REQ-RED-007: rechaza un límite que queda dentro de un tramo concesionado vigente y no deja rastro", async () => {
    await tramo("u-otro", 0, 100);
    const error = await errorDe(registrarLimite(base.db, limite({ ramal: "u-otro", km: 50 }), ACTOR));
    expect(error).toMatchObject({ codigo: "tramo-cruza-limite", estado: 409 });
    expect(await limitesALaFecha(base.db, { fecha: "2026-06-01", ramal: "u-otro" })).toEqual([]);
    // En el extremo del tramo, sí.
    await registrarLimite(base.db, limite({ ramal: "u-otro", km: 100 }), ACTOR);
  });
});

describe("ningún tramo concesionado cruza un límite", () => {
  it("REQ-RED-007: rechaza el alta de un tramo que sigue más allá de Garupá km 582,400; uno que termina ahí vale", async () => {
    const error = await errorDe(tramo("u-troncal", 500, 598.199));
    expect(error).toMatchObject({ codigo: "tramo-cruza-limite", estado: 409 });
    expect(error.message).toContain("582.4");
    await tramo("u-troncal", 598.199, 582.4, {
      origen: { tipo: "acto-de-afectacion", acto: "Res. 1/2027", fecha: "2027-01-01" },
      vigenteDesde: "2027-01-01",
    });
    await tramo("u-troncal", 500, 582.4);
  });

  it("REQ-RED-007: rechaza un cambio de progresivas que haría cruzar el límite", async () => {
    const { tramoId } = await tramo("u-salto", 0, 10);
    const error = await errorDe(
      cambiarProgresivas(
        base.db,
        { tramoId, kmDesde: 0, kmHasta: 12, acto: "Nota AC 4/2027", actoFecha: "2027-03-01" },
        ACTOR,
        relojFijo("2027-03-01T15:00:00Z"),
      ),
    );
    expect(error).toMatchObject({ codigo: "tramo-cruza-limite", estado: 409 });
  });

  it("REQ-RED-007: entre un tramo y un límite cargados en paralelo, uno de los dos se rechaza", async () => {
    await base.db.transaction().execute(async (trx) => {
      await darDeAltaRamal(trx, { id: "u-paralelo", linea: "urquiza", nombre: "Paralelo" });
    });
    const resultados = await Promise.allSettled([
      tramo("u-paralelo", 0, 100),
      registrarLimite(base.db, limite({ ramal: "u-paralelo", km: 50 }), ACTOR),
    ]);
    const rechazos = resultados.filter((r) => r.status === "rejected");
    expect(rechazos).toHaveLength(1);
    expect((rechazos[0] as PromiseRejectedResult).reason).toMatchObject({ codigo: "tramo-cruza-limite" });
  });
});
