import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { crearDb, crearPool, enTransaccion, type Kysely, sql } from "./index.ts";
import { type BaseDePrueba, crearBaseDePrueba } from "./pruebas.ts";

type Esquema = { "prueba.cuentas": { id: string; saldo: number } };

let base: BaseDePrueba;
let db: Kysely<Esquema>;

beforeAll(async () => {
  base = await crearBaseDePrueba();
  db = crearDb<Esquema>(base.pool);
  await sql`create schema prueba; create table prueba.cuentas (id text primary key, saldo int not null)`.execute(db);
});

afterAll(async () => {
  await base?.cerrar();
});

const cuentas = async () =>
  (await db.selectFrom("prueba.cuentas").selectAll().orderBy("id").execute()).map((c) => c.id);

describe("enTransaccion", () => {
  it("revierte todo si el callback lanza", async () => {
    const intento = enTransaccion(db, async (trx) => {
      await trx.insertInto("prueba.cuentas").values({ id: "a", saldo: 1 }).execute();
      await trx.insertInto("prueba.cuentas").values({ id: "b", saldo: 2 }).execute();
      throw new Error("falla después de escribir");
    });

    await expect(intento).rejects.toThrow("falla después de escribir");
    expect(await cuentas()).toEqual([]);
  });

  it("confirma lo escrito y devuelve el resultado del callback cuando termina bien", async () => {
    const resultado = await enTransaccion(db, async (trx) => {
      await trx.insertInto("prueba.cuentas").values({ id: "c", saldo: 3 }).execute();
      return "listo";
    });

    expect(resultado).toBe("listo");
    expect(await cuentas()).toEqual(["c"]);
  });

  it("dentro de otra transacción reusa la misma: si la de afuera falla, se revierte también lo de adentro", async () => {
    const intento = enTransaccion(db, async (trx) => {
      await enTransaccion(trx, async (interna) => {
        await interna.insertInto("prueba.cuentas").values({ id: "d", saldo: 4 }).execute();
      });
      throw new Error("falla la de afuera");
    });

    await expect(intento).rejects.toThrow("falla la de afuera");
    expect(await cuentas()).toEqual(["c"]);
  });
});

describe("pool", () => {
  it("sin DATABASE_URL falla con un mensaje claro en lugar de conectarse a cualquier lado", () => {
    expect(() => crearPool({ url: "" })).toThrow(/DATABASE_URL/);
  });

  it("toma DATABASE_URL del entorno por defecto", async () => {
    const pool = crearPool();
    try {
      const { rows } = await pool.query<{ uno: number }>("select 1 as uno");
      expect(rows).toEqual([{ uno: 1 }]);
    } finally {
      await pool.end();
    }
  });
});
