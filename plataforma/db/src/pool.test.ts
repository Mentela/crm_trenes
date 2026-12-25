// Una conexión que se corta en uso no tumba el proceso (T1-470; REQ-PLA-010; técnico 9.2.2 y 9.2.3: funcionamiento 24 h).
// Entre el pool y la base real hay un intermediario que corta la conexión cuando pasa una consulta elegida.
import { type AddressInfo, connect, createServer, type Socket } from "node:net";
import { sql } from "kysely";
import type pg from "pg";
import { afterEach, describe, expect, it } from "vitest";
import { crearDb, crearPool, enTransaccion } from "./pool.ts";

type Corte = "cierre normal" | "reinicio";

const alCerrar: (() => Promise<unknown>)[] = [];
afterEach(async () => {
  for (const cerrar of alCerrar.splice(0).reverse()) await cerrar();
});

/** Un intermediario que corta la conexión, una sola vez, cuando pasa `texto`. Devuelve su URL y si cortó. */
async function conCorte(texto: string, corte: Corte) {
  const real = new URL(process.env.DATABASE_URL as string);
  const visto = { cortes: 0 };
  const abiertos = new Set<Socket>();
  const servidor = createServer((cliente) => {
    const base = connect(Number(real.port || 5432), real.hostname);
    for (const s of [cliente, base]) {
      abiertos.add(s);
      s.on("error", () => {});
    }
    cliente.on("data", (datos) => {
      if (visto.cortes || !datos.includes(texto)) return void base.write(datos);
      visto.cortes += 1;
      if (corte === "reinicio") cliente.resetAndDestroy();
      else cliente.end();
    });
    base.on("data", (datos) => cliente.writable && cliente.write(datos));
    cliente.on("close", () => base.destroy());
  });
  await new Promise<void>((listo) => servidor.listen(0, "127.0.0.1", listo));
  alCerrar.push(async () => {
    for (const s of abiertos) s.destroy();
    await new Promise((listo) => servidor.close(listo));
  });
  const url = new URL(real);
  url.hostname = "127.0.0.1";
  url.port = String((servidor.address() as AddressInfo).port);
  return { url: url.toString(), visto };
}

function poolDe(url: string): pg.Pool {
  const pool = crearPool({ url, max: 1 });
  alCerrar.push(() => pool.end());
  return pool;
}

/** Corre `trabajo` y devuelve lo que habría terminado el proceso: Node lo termina por un `error` que nadie atiende. */
async function sinAtender(trabajo: () => Promise<unknown>): Promise<string[]> {
  const deVitest = process.listeners("uncaughtException");
  const vistos: string[] = [];
  const anotar = (error: Error) => void vistos.push(error.message);
  process.removeAllListeners("uncaughtException");
  process.on("uncaughtException", anotar);
  try {
    await trabajo();
    // El `error` puede llegar después de que la consulta ya se rechazó.
    await new Promise((listo) => setTimeout(listo, 50));
  } finally {
    process.off("uncaughtException", anotar);
    for (const oyente of deVitest) process.on("uncaughtException", oyente);
  }
  return vistos;
}

describe("una conexión que se corta en uso", () => {
  const cortes: Corte[] = ["cierre normal", "reinicio"];
  const pasos = [
    ["al empezar la transacción", "begin"],
    ["en una consulta", "select 470"],
    ["al confirmarla", "commit"],
  ] as const;

  it.each(pasos.flatMap(([paso, texto]) => cortes.map((corte) => [paso, corte, texto] as const)))(
    "REQ-PLA-010: %s, con %s: la transacción se rechaza, el proceso sigue y el pool atiende la consulta siguiente",
    async (_paso, corte, texto) => {
      const { url, visto } = await conCorte(texto, corte);
      const pool = poolDe(url);
      pool.on("error", () => {});
      const db = crearDb<object>(pool);
      const caidas = await sinAtender(async () => {
        await expect(enTransaccion(db, (trx) => sql`select 470 as n`.execute(trx))).rejects.toThrow();
      });
      expect(visto.cortes).toBe(1);
      expect(caidas).toEqual([]);
      expect((await pool.query("select 1 as n")).rows).toEqual([{ n: 1 }]);
    },
  );

  it("REQ-PLA-010: la que se corta entre dos consultas de una transacción tampoco, y la segunda se rechaza", async () => {
    const pool = poolDe(process.env.DATABASE_URL as string);
    pool.on("error", () => {});
    const db = crearDb<object>(pool);
    const otro = poolDe(process.env.DATABASE_URL as string);
    const caidas = await sinAtender(async () => {
      const transaccion = enTransaccion(db, async (trx) => {
        const { rows } = await sql<{ pid: number }>`select pg_backend_pid() as pid`.execute(trx);
        await otro.query("select pg_terminate_backend($1)", [rows[0]?.pid]);
        await new Promise((listo) => setTimeout(listo, 50));
        await sql`select 1`.execute(trx);
      });
      await expect(transaccion).rejects.toThrow();
    });
    expect(caidas).toEqual([]);
    expect((await pool.query("select 1 as n")).rows).toEqual([{ n: 1 }]);
  });

  it("REQ-PLA-010: la que se corta libre se sigue avisando una vez por el `error` del pool", async () => {
    const pool = poolDe(process.env.DATABASE_URL as string);
    const avisos: string[] = [];
    const avisado = new Promise<void>((listo) => {
      pool.on("error", (error) => {
        avisos.push((error as Error & { code?: string }).code ?? error.message);
        listo();
      });
    });
    const { rows } = await pool.query<{ pid: number }>("select pg_backend_pid() as pid");
    await poolDe(process.env.DATABASE_URL as string).query("select pg_terminate_backend($1)", [rows[0]?.pid]);
    await avisado;
    await new Promise((listo) => setTimeout(listo, 50));
    // 57P01: la base cerró la conexión.
    expect(avisos).toEqual(["57P01"]);
  });
});
