// Desvíos particulares contra una base efímera real (ADR 0006), migrada con todo el monorepo (REQ-RED-012; técnico
// 5.5.1 inc. 7 y 8): empalme, titular, habilitación y baja con sus actos, y la consulta de los habilitados a una fecha.
import path from "node:path";
import { sql } from "@crm/db";
import { type BaseDePrueba, crearBaseDePrueba } from "@crm/db/pruebas";
import { ErrorDeDominio, relojFijo } from "@crm/nucleo";
import { darDeAltaLinea, darDeAltaRamal } from "@crm/red";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { darDeBajaDesvioParticular, desviosParticularesHabilitados, registrarDesvioParticular } from "./desvios.ts";

const RAIZ = path.resolve(import.meta.dirname, "../../../..");
const ACTOR = { actor: "usuario:vyo-1" };
const RELOJ = relojFijo("2026-01-01T15:00:00Z");
/** El reloj del día del acto: el acto no puede ser posterior a hoy y así el cambio no es retroactivo. */
const relojDel = (fecha: string) => relojFijo(`${fecha}T15:00:00Z`);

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

const desvio = (cambios: Record<string, unknown> = {}) => ({
  ramal: "c",
  km: "1.234,500",
  titular: "Molinos del Norte SA",
  acto: "Resolución 10/2026",
  actoFecha: "2026-01-01",
  ...cambios,
});

beforeAll(async () => {
  base = await crearBaseDePrueba();
  await base.migrar(RAIZ);
  await base.db.transaction().execute(async (trx) => {
    await darDeAltaLinea(trx, { codigo: "belgrano", nombre: "Belgrano" });
    await darDeAltaRamal(trx, { id: "c", linea: "belgrano", nombre: "C" });
    await darDeAltaRamal(trx, { id: "c14", linea: "belgrano", nombre: "C14" });
  });
});

afterAll(() => base?.cerrar());

describe("registrarDesvioParticular", () => {
  it("REQ-RED-012: un desvío particular tiene empalme (ramal y km), titular y fecha de habilitación; se audita y publica", async () => {
    const registrado = await registrarDesvioParticular(base.db, desvio(), ACTOR, RELOJ);
    expect(registrado).toEqual({
      desvioId: expect.stringMatching(/^\d+$/),
      linea: "belgrano",
      ramal: "c",
      km: 1234.5,
      titular: "Molinos del Norte SA",
      descripcion: null,
      vigenteDesde: "2026-01-01",
      vigenteHasta: null,
      habilitacion: {
        vigenteDesde: "2026-01-01",
        acto: "Resolución 10/2026",
        actoFecha: "2026-01-01",
        fundamento: null,
        autor: "usuario:vyo-1",
        retroactivo: false,
      },
      baja: null,
    });
    const { rows } = await sql<{ eventos: number; auditorias: number }>`
      select (select count(*)::int from eventos.outbox where tipo = 'red-ferroviaria.desvio-particular-registrado'
                and datos->>'desvioId' = ${registrado.desvioId}) as eventos,
             (select count(*)::int from auditoria.registro
               where recurso = ${`red-ferroviaria.desvio-particular/${registrado.desvioId}`}) as auditorias`.execute(
      base.db,
    );
    expect(rows[0]).toEqual({ eventos: 1, auditorias: 1 });
  });

  it("rechaza un desvío inválido, sin acto de habilitación o en un ramal que no está en la red", async () => {
    expect(await errorDe(registrarDesvioParticular(base.db, desvio({ titular: " " }), ACTOR, RELOJ))).toMatchObject({
      codigo: "desvio-invalido",
      estado: 422,
    });
    expect(
      await errorDe(registrarDesvioParticular(base.db, desvio({ acto: null, actoFecha: null }), ACTOR, RELOJ)),
    ).toMatchObject({ codigo: "cambio-invalido", estado: 422 });
    expect(
      await errorDe(registrarDesvioParticular(base.db, desvio({ ramal: "no-existe" }), ACTOR, RELOJ)),
    ).toMatchObject({ estado: 404 });
  });
});

describe("desviosParticularesHabilitados", () => {
  it("REQ-RED-012: «desvíos particulares habilitados a una fecha» devuelve solo los vigentes ese día", async () => {
    const antes = await registrarDesvioParticular(
      base.db,
      desvio({
        ramal: "c14",
        km: 20,
        titular: "Ingenio SA",
        acto: "Resolución 1/2020",
        actoFecha: "2020-03-01",
        fundamento: "Habilitado antes de la toma de posesión (inventario de inicio)",
      }),
      ACTOR,
      RELOJ,
    );
    const despues = await registrarDesvioParticular(
      base.db,
      desvio({ ramal: "c14", km: 35, titular: "Acopio SA", acto: "Resolución 7/2026", actoFecha: "2026-08-01" }),
      ACTOR,
      relojDel("2026-08-01"),
    );
    const dadoDeBaja = await darDeBajaDesvioParticular(
      base.db,
      { desvioId: antes.desvioId, acto: "Resolución 3/2026", actoFecha: "2026-06-01" },
      ACTOR,
      relojDel("2026-06-01"),
    );
    expect(dadoDeBaja).toMatchObject({
      vigenteHasta: "2026-06-01",
      baja: { acto: "Resolución 3/2026", vigenteDesde: "2026-06-01", retroactivo: false },
    });

    const habilitados = async (fecha: string) =>
      (await desviosParticularesHabilitados(base.db, { fecha, ramal: "c14" })).map((d) => d.titular);
    expect(await habilitados("2019-12-31")).toEqual([]);
    expect(await habilitados("2026-05-31")).toEqual(["Ingenio SA"]);
    expect(await habilitados("2026-06-01")).toEqual([]);
    expect(await habilitados("2026-08-01")).toEqual(["Acopio SA"]);
    expect(
      (await desviosParticularesHabilitados(base.db, { fecha: "2026-08-01", linea: "belgrano" })).map(
        (d) => d.desvioId,
      ),
    ).toEqual([expect.any(String), despues.desvioId]);
    expect(await desviosParticularesHabilitados(base.db, { fecha: "2026-08-01", linea: "urquiza" })).toEqual([]);

    const { rows } = await sql<{ eventos: number }>`
      select count(*)::int as eventos from eventos.outbox
       where tipo = 'red-ferroviaria.desvio-particular-dado-de-baja' and datos->>'desvioId' = ${antes.desvioId}`.execute(
      base.db,
    );
    expect(rows[0]?.eventos).toBe(1);
  });

  it("la baja no se mueve, no rige desde antes de la habilitación y el desvío tiene que existir", async () => {
    const { desvioId } = await registrarDesvioParticular(base.db, desvio({ km: 1300 }), ACTOR, RELOJ);
    const baja = (actoFecha: string, id = desvioId) =>
      darDeBajaDesvioParticular(
        base.db,
        { desvioId: id, acto: "Resolución 9/2026", actoFecha },
        ACTOR,
        relojDel(actoFecha),
      );
    expect(await errorDe(baja("2026-01-01"))).toMatchObject({ codigo: "cambio-invalido", estado: 422 });
    await baja("2026-03-01");
    expect(await errorDe(baja("2026-04-01"))).toMatchObject({ codigo: "cambio-invalido", estado: 422 });
    expect(await errorDe(baja("2026-04-01", "999999"))).toMatchObject({ estado: 404 });
    expect((await errorDe(desviosParticularesHabilitados(base.db, { fecha: "ayer" }))).codigo).toBe(
      "ubicacion-invalida",
    );
  });

  it("la base no deja borrar un desvío ni pisarlo", async () => {
    await expect(base.pool.query("delete from red_ferroviaria.desvios_particulares")).rejects.toMatchObject({
      code: "42501",
    });
    await expect(
      base.pool.query("update red_ferroviaria.desvios_particulares set titular = 'otro'"),
    ).rejects.toMatchObject({ code: "23001" });
  });
});
