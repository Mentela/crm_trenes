import path from "node:path";
import { crearDb, enTransaccion, type Kysely, migrar, sql } from "@crm/db";
import { type BaseDePrueba, crearBaseDePrueba } from "@crm/db/pruebas";
import { ErrorDeDominio } from "@crm/nucleo";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { publicar } from "./publicar.ts";
import type { TablasDeEventos } from "./tablas.ts";

type Esquema = TablasDeEventos & { "prueba.sucesos": { id: string } };

let base: BaseDePrueba;
let db: Kysely<Esquema>;

beforeAll(async () => {
  base = await crearBaseDePrueba();
  await migrar(base.pool, [{ esquema: "eventos", carpeta: path.resolve(import.meta.dirname, "../db/migraciones") }]);
  db = crearDb<Esquema>(base.pool);
  await sql`create schema prueba; create table prueba.sucesos (id text primary key)`.execute(db);
});

afterAll(async () => {
  await base?.cerrar();
});

const outbox = () => db.selectFrom("eventos.outbox").selectAll().orderBy("seq").execute();

describe("publicar", () => {
  it("REQ-PLA-004: el evento existe si la transacción hace commit, con id, tipo, versión, ocurrido y datos", async () => {
    const ocurrido = new Date("2027-03-01T12:00:00.000Z");
    const evento = await enTransaccion(db, async (trx) => {
      await trx.insertInto("prueba.sucesos").values({ id: "suc_1" }).execute();
      return publicar(trx, { tipo: "sucesos.suceso-registrado", version: 1, ocurrido, datos: { sucesoId: "suc_1" } });
    });

    expect(evento).toEqual({
      id: expect.stringMatching(/^evt_[0-9a-f-]{36}$/),
      tipo: "sucesos.suceso-registrado",
      version: 1,
      ocurrido,
      datos: { sucesoId: "suc_1" },
      reservados: [],
    });
    const filas = await outbox();
    expect(filas).toHaveLength(1);
    expect(filas[0]).toMatchObject({
      id: evento.id,
      tipo: "sucesos.suceso-registrado",
      version: 1,
      ocurrido,
      datos: { sucesoId: "suc_1" },
      reservados: [],
      despachado_en: null,
    });
  });

  it("REQ-PLA-004: si la transacción se revierte, ni el cambio ni el evento existen", async () => {
    const antes = (await outbox()).length;
    const intento = enTransaccion(db, async (trx) => {
      await trx.insertInto("prueba.sucesos").values({ id: "suc_2" }).execute();
      await publicar(trx, { tipo: "sucesos.suceso-registrado", version: 1, datos: { sucesoId: "suc_2" } });
      throw new Error("falla después de publicar");
    });

    await expect(intento).rejects.toThrow("falla después de publicar");
    expect(await outbox()).toHaveLength(antes);
    expect(await db.selectFrom("prueba.sucesos").select("id").where("id", "=", "suc_2").execute()).toEqual([]);
  });

  it("REQ-PLA-004: fuera de una transacción se rechaza, porque el evento quedaría aunque el cambio se revierta", async () => {
    const antes = (await outbox()).length;
    await expect(publicar(db, { tipo: "sucesos.suceso-registrado", version: 1, datos: {} })).rejects.toThrow(
      /transacción/,
    );
    expect(await outbox()).toHaveLength(antes);
  });

  it("guarda las rutas reservadas junto al evento y usa la hora del momento si no se indica", async () => {
    const antes = Date.now();
    const evento = await enTransaccion(db, (trx) =>
      publicar(trx, {
        tipo: "sucesos.testigo-agregado",
        version: 2,
        datos: { sucesoId: "suc_3", testigo: { nombre: "Ana", dni: "30111222" } },
        reservados: ["testigo"],
      }),
    );

    expect(evento.ocurrido.getTime()).toBeGreaterThanOrEqual(antes);
    const fila = await db
      .selectFrom("eventos.outbox")
      .select(["reservados", "version"])
      .where("id", "=", evento.id)
      .executeTakeFirstOrThrow();
    expect(fila).toEqual({ reservados: ["testigo"], version: 2 });
  });

  it.each([
    ["una errata en una clave anidada", ["victima.dnii"]],
    ["una clave que no está", ["testigo"]],
    ["una ruta que atraviesa un valor simple", ["sucesoId.numero"]],
    ["una ruta que atraviesa un nulo", ["vehiculo.patente"]],
    ["una clave que falta en un elemento de la lista", ["testigos.telefono"]],
    ["una ruta válida junto a una con errata", ["victima.dni", "testigos.dnii"]],
  ])("REQ-PLA-004: rechaza con evento-invalido %s entre las rutas reservadas", async (_caso, reservados) => {
    const antes = (await outbox()).length;
    const intento = enTransaccion(db, (trx) =>
      publicar(trx, {
        tipo: "sucesos.victima-registrada",
        version: 1,
        datos: {
          sucesoId: "suc_9",
          victima: { nombre: "Juan", dni: "20111222" },
          vehiculo: null,
          testigos: [{ nombre: "Ana", telefono: "1155556666" }, { nombre: "Luis" }],
        },
        reservados,
      }),
    );

    const error = await intento.catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ErrorDeDominio);
    expect(error).toMatchObject({ codigo: "evento-invalido", estado: 400 });
    const errores = (error as ErrorDeDominio).errores ?? [];
    expect(errores.map((e) => e.campo)).toEqual(["reservados"]);
    const conErrata = reservados.at(-1) as string;
    expect(errores[0]?.mensaje).toContain(conErrata);
    // El mensaje nombra la ruta, nunca el dato.
    expect(errores[0]?.mensaje).not.toContain("20111222");
    expect(await outbox()).toHaveLength(antes);
  });

  it("REQ-PLA-004: acepta rutas reservadas que existen, aunque el valor sea nulo o la lista esté vacía", async () => {
    const evento = await enTransaccion(db, (trx) =>
      publicar(trx, {
        tipo: "sucesos.victima-registrada",
        version: 1,
        datos: {
          victima: { nombre: "Juan", dni: null },
          testigos: [{ dni: "30111222" }, { dni: "31111222" }],
          heridos: [],
        },
        reservados: ["victima.dni", "testigos.dni", "heridos.dni", "victima"],
      }),
    );
    expect(evento.reservados).toEqual(["victima.dni", "testigos.dni", "heridos.dni", "victima"]);
  });

  it("una clave con valor undefined no cuenta como presente: no se guarda en el JSON del evento", async () => {
    const intento = enTransaccion(db, (trx) =>
      publicar(trx, { tipo: "sucesos.alta", version: 1, datos: { dni: undefined }, reservados: ["dni"] }),
    );
    await expect(intento).rejects.toMatchObject({ codigo: "evento-invalido" });
  });

  it.each([
    ["un tipo sin módulo", { tipo: "registrado", version: 1, datos: {} }, "tipo"],
    ["un tipo con mayúsculas", { tipo: "Sucesos.Alta", version: 1, datos: {} }, "tipo"],
    ["una versión cero", { tipo: "sucesos.alta", version: 0, datos: {} }, "version"],
    ["una versión no entera", { tipo: "sucesos.alta", version: 1.5, datos: {} }, "version"],
    ["datos que no son un objeto", { tipo: "sucesos.alta", version: 1, datos: [1, 2] }, "datos"],
    ["datos nulos", { tipo: "sucesos.alta", version: 1, datos: null }, "datos"],
    ["una ruta reservada vacía", { tipo: "sucesos.alta", version: 1, datos: {}, reservados: ["a..b"] }, "reservados"],
    ["una fecha inválida", { tipo: "sucesos.alta", version: 1, datos: {}, ocurrido: new Date("x") }, "ocurrido"],
  ])("rechaza %s con un error de validación por campo", async (_caso, evento, campo) => {
    const antes = (await outbox()).length;
    const intento = enTransaccion(db, (trx) => publicar(trx, evento as Parameters<typeof publicar>[1]));

    const error = await intento.catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ErrorDeDominio);
    expect(error).toMatchObject({ codigo: "evento-invalido", estado: 400 });
    expect((error as ErrorDeDominio).errores?.map((e) => e.campo)).toEqual([campo]);
    expect(await outbox()).toHaveLength(antes);
  });
});
