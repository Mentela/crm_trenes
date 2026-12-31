// El tope de espera de la cabeza de la cadena (T1-640; REQ-PLA-003; técnico 9.1.4 y 9.2.2): quien no la consigue a tiempo
// revierte todo y recibe 503 `auditoria-ocupada`; nunca queda algo guardado sin auditar. Contra PostgreSQL real (ADR 0006),
// con la credencial de la aplicación (`crm_app`) y, para el suscriptor, la del worker (`crm_worker`).
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { crearDb, crearPool, enTransaccion, type Kysely, sql, type Transaction } from "@crm/db";
import { type BaseDePrueba, crearBaseDePrueba } from "@crm/db/pruebas";
import { crearDespachador, type Despachador, publicar } from "@crm/eventos";
import { ErrorDeDominio } from "@crm/nucleo";
import { PgBoss } from "pg-boss";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { AuditoriaOcupada, auditar, ESPERA_DE_LA_CABEZA_MS, verificarCadena } from "./index.ts";

type Trx = Transaction<object>;

/** Lo que espera una conexión quien pide una al pool de la API (`apps/api/src/arranque.ts`), y cuántas tiene. */
const ESPERA_DE_UNA_CONEXION_MS = 5_000;
const CONEXIONES_DE_LA_API = 10;
const PACIENCIA_MS = 6_000;

let base: BaseDePrueba<object>;
let carpetaDePrueba: string;

beforeAll(async () => {
  base = await crearBaseDePrueba<object>();
  carpetaDePrueba = await mkdtemp(path.join(tmpdir(), "crm-tope-"));
  await writeFile(
    path.join(carpetaDePrueba, "0001-cosas.sql"),
    `create table cosas (nombre text primary key);
     grant usage on schema prueba to crm_app;
     grant select, insert on cosas to crm_app;`,
  );
  await base.migrar([
    { esquema: "auditoria", carpeta: fileURLToPath(new URL("../db/migraciones", import.meta.url)) },
    { esquema: "eventos", carpeta: fileURLToPath(new URL("../../eventos/db/migraciones", import.meta.url)) },
    { esquema: "prueba", carpeta: carpetaDePrueba },
  ]);
});

afterAll(async () => {
  await base?.cerrar();
  if (carpetaDePrueba) await rm(carpetaDePrueba, { recursive: true, force: true });
});

beforeEach(async () => {
  await base.pool.query("delete from prueba.cosas");
});

const entrada = (nombre: string) => ({ actor: "usuario:ana", accion: "crear", recurso: `prueba.cosa/${nombre}` });
const guardarCosa = (trx: Trx, nombre: string) => sql`insert into prueba.cosas values (${nombre})`.execute(trx);

/** Un caso de uso: escribe lo suyo, publica su evento y audita, en ese orden (ADR 0003). */
async function crearCosa(trx: Trx, nombre: string) {
  await guardarCosa(trx, nombre);
  await publicar(trx, { tipo: "prueba.cosa-creada", version: 1, datos: { nombre } });
  await auditar(trx, entrada(nombre));
}

/** Lo que quedó en la base de una cosa: su fila, su evento y su registro. */
async function loQueQuedoDe(nombre: string) {
  const { rows } = await base.pool.query<{ cosas: number; eventos: number; registros: number }>(
    `select (select count(*)::int from prueba.cosas where nombre = $1) as cosas,
            (select count(*)::int from eventos.outbox where datos->>'nombre' = $1) as eventos,
            (select count(*)::int from auditoria.registro where recurso = 'prueba.cosa/' || $1) as registros`,
    [nombre],
  );
  return rows[0];
}
const NADA = { cosas: 0, eventos: 0, registros: 0 };
const TODO = { cosas: 1, eventos: 1, registros: 1 };

/**
 * Corre `trabajo` mientras otra transacción tiene tomada la cabeza; `soltar` la suelta antes de que termine. A los
 * `PACIENCIA_MS` se suelta sola: sin el tope, el test falla en vez de quedar colgado.
 */
async function conLaCabezaTomada<R>(trabajo: (soltar: () => Promise<void>) => Promise<R>): Promise<R> {
  const cliente = await base.pool.connect();
  let suelta = false;
  const soltar = async () => {
    if (suelta) return;
    suelta = true;
    await cliente.query("rollback");
  };
  const paciencia = setTimeout(() => void soltar(), PACIENCIA_MS);
  try {
    await cliente.query("begin");
    await cliente.query("select secuencia from auditoria.tomar_cabeza()");
    return await trabajo(soltar);
  } finally {
    clearTimeout(paciencia);
    await soltar();
    cliente.release();
  }
}

/** El error de `promesa` y cuánto tardó en llegar. */
async function falla(promesa: Promise<unknown>) {
  const inicio = performance.now();
  const error = await promesa.then(
    () => {
      throw new Error("se esperaba un error y terminó bien");
    },
    (e: unknown) => e,
  );
  return { error, ms: performance.now() - inicio };
}

const enEspera = async () =>
  (
    await base.pool.query<{ pid: number }>(
      `select pid from pg_stat_activity
        where datname = current_database() and wait_event_type = 'Lock' and query like '%tomar_cabeza%'
        order by query_start`,
    )
  ).rows.map((f) => f.pid);

const pausa = (ms: number) => new Promise((listo) => setTimeout(listo, ms));
const valorDelTope = async (trx: Trx) =>
  (await sql<{ v: string }>`select current_setting('statement_timeout') as v`.execute(trx)).rows[0]?.v;

describe("la espera de la cabeza tiene un tope", () => {
  it("REQ-PLA-003: con la cabeza tomada, la escritura falla al vencer el tope con 503 `auditoria-ocupada` y cuánto esperar, y no queda ni el cambio, ni su evento, ni el registro", async () => {
    const { error, ms } = await conLaCabezaTomada(() =>
      falla(enTransaccion(base.dbApp, (trx) => crearCosa(trx, "revertida"))),
    );

    expect(error).toBeInstanceOf(ErrorDeDominio);
    expect(error).toBeInstanceOf(AuditoriaOcupada);
    expect(error).toMatchObject({
      codigo: "auditoria-ocupada",
      estado: 503,
      reintentarEnSegundos: Math.ceil(ESPERA_DE_LA_CABEZA_MS / 1000),
      cause: { code: "57014" },
    });
    expect(ms).toBeGreaterThan(ESPERA_DE_LA_CABEZA_MS * 0.95);
    expect(ms).toBeLessThan(ESPERA_DE_UNA_CONEXION_MS);
    expect(await loQueQuedoDe("revertida")).toEqual(NADA);

    // Con la cabeza libre, el mismo pedido se guarda entero.
    await enTransaccion(base.dbApp, (trx) => crearCosa(trx, "revertida"));
    expect(await loQueQuedoDe("revertida")).toEqual(TODO);
  });

  it("REQ-PLA-003: si quien llama atrapa el error y sigue, tampoco queda nada guardado y se entera al confirmar", async () => {
    await conLaCabezaTomada(async () => {
      let atrapado: unknown;
      const alConfirmar = await falla(
        enTransaccion(base.dbApp, async (trx) => {
          await crearCosa(trx, "atrapada").catch((error: unknown) => {
            atrapado = error;
          });
        }),
      );
      expect(atrapado).toMatchObject({ codigo: "auditoria-ocupada" });
      // La base revierte al confirmar, y quien llama se entera: no lo toma por guardado.
      expect(alConfirmar.error).toMatchObject({ name: "AbortedTransactionError" });

      // Y lo que intente escribir después, en la misma transacción, la base lo rechaza.
      const { error } = await falla(
        enTransaccion(base.dbApp, async (trx) => {
          await auditar(trx, entrada("atrapada")).catch(() => {});
          await guardarCosa(trx, "atrapada");
        }),
      );
      expect(error).toMatchObject({ code: "25P02" });
    });
    expect(await loQueQuedoDe("atrapada")).toEqual(NADA);
  });

  it("REQ-PLA-003: el tope vale para toda la espera y no para cada candado: con dos transacciones encadenadas sobre la cabeza contesta sin pasarse", async () => {
    // La primera suelta la cabeza cuando a la tercera le falta poco, y la segunda la toma y no la suelta: un tope por
    // candado (`lock_timeout`) empezaría a contar de nuevo ahí y daría 3,2 s.
    const dejarTerminar = Promise.withResolvers<void>();
    let segunda: Promise<unknown> | undefined;
    const { error, ms } = await conLaCabezaTomada(async (soltar) => {
      segunda = enTransaccion(base.dbApp, async (trx) => {
        await auditar(trx, entrada("segunda"));
        await Promise.race([dejarTerminar.promise, pausa(PACIENCIA_MS)]);
      });
      segunda.catch(() => {});
      await vi.waitFor(async () => expect(await enEspera()).toHaveLength(1));
      const tercera = falla(auditar(base.dbApp, entrada("tercera")));
      await vi.waitFor(async () => expect(await enEspera()).toHaveLength(2));
      await pausa(ESPERA_DE_LA_CABEZA_MS * 0.6);
      await soltar();
      return tercera;
    }).finally(() => dejarTerminar.resolve());
    await segunda;

    expect(error).toMatchObject({ codigo: "auditoria-ocupada" });
    expect(ms).toBeGreaterThan(ESPERA_DE_LA_CABEZA_MS * 0.95);
    expect(ms).toBeLessThan(ESPERA_DE_LA_CABEZA_MS * 1.5);
    expect(await loQueQuedoDe("segunda")).toMatchObject({ registros: 1 });
    expect(await loQueQuedoDe("tercera")).toEqual(NADA);
  });

  it("REQ-PLA-003: diez escrituras esperando no dejan a la API sin conexiones: una lectura contesta en cuanto vence el tope", async () => {
    const pool = crearPool({
      url: base.urlApp,
      max: CONEXIONES_DE_LA_API,
      connectionTimeoutMillis: ESPERA_DE_UNA_CONEXION_MS,
    });
    const db = crearDb<object>(pool);
    try {
      await conLaCabezaTomada(async () => {
        const escrituras = Array.from({ length: CONEXIONES_DE_LA_API }, (_, i) =>
          falla(enTransaccion(db, (trx) => crearCosa(trx, `cola-${i}`))),
        );
        await vi.waitFor(async () => expect(await enEspera()).toHaveLength(CONEXIONES_DE_LA_API), 10_000);
        expect(pool.idleCount).toBe(0);

        const inicio = performance.now();
        const { rows } = await sql<{ n: number }>`select count(*)::int as n from prueba.cosas`.execute(db);
        const ms = performance.now() - inicio;

        expect(rows).toEqual([{ n: 0 }]);
        expect(ms).toBeLessThan(ESPERA_DE_LA_CABEZA_MS * 1.5);
        for (const { error } of await Promise.all(escrituras)) {
          expect(error).toMatchObject({ codigo: "auditoria-ocupada", estado: 503 });
        }
      });
    } finally {
      await pool.end();
    }
    expect((await base.pool.query("select 1 from prueba.cosas")).rowCount).toBe(0);
  });
});

describe("el tope es solo de esa espera", () => {
  it.each([
    { nombre: "sin tope", poner: null, queda: "0" },
    { nombre: "con uno más largo", poner: "90s", queda: "90s" },
    { nombre: "con uno más corto", poner: "1500ms", queda: "1500ms" },
  ])(
    "REQ-PLA-003: quien llama $nombre lo recupera al auditar, también al auditar dos veces",
    async ({ poner, queda }) => {
      await enTransaccion(base.dbApp, async (trx) => {
        const deLaSesion = poner === null ? await valorDelTope(trx) : null;
        if (poner !== null) await sql`select set_config('statement_timeout', ${poner}, true)`.execute(trx);
        await auditar(trx, entrada("uno"));
        expect(await valorDelTope(trx)).toBe(deLaSesion ?? queda);
        await auditar(trx, entrada("dos"));
        expect(await valorDelTope(trx)).toBe(queda);
      });
    },
  );

  it("REQ-PLA-003: después de auditar, una consulta más larga que el tope sigue corriendo", async () => {
    await enTransaccion(base.dbApp, async (trx) => {
      await auditar(trx, entrada("larga"));
      await sql`select pg_sleep(${ESPERA_DE_LA_CABEZA_MS / 1000 + 0.3})`.execute(trx);
    });
    expect(await loQueQuedoDe("larga")).toMatchObject({ registros: 1 });
  });

  it("REQ-PLA-003: el que puso la sesión vuelve después de la transacción, haya auditado o vencido", async () => {
    const pool = crearPool({ url: base.urlApp, max: 1, statement_timeout: 60_000 });
    const db = crearDb<object>(pool);
    const actual = async () => (await pool.query("show statement_timeout")).rows[0].statement_timeout;
    try {
      await auditar(db, entrada("sesion"));
      expect(await actual()).toBe("1min");
      const { error } = await conLaCabezaTomada(() => falla(auditar(db, entrada("sesion"))));
      expect(error).toMatchObject({ codigo: "auditoria-ocupada" });
      expect(await actual()).toBe("1min");
    } finally {
      await pool.end();
    }
  });

  it("REQ-PLA-003: con un savepoint de quien llama, al volver a él también vuelve su tope", async () => {
    await conLaCabezaTomada(() =>
      enTransaccion(base.dbApp, async (trx) => {
        await sql`select set_config('statement_timeout', '700ms', true)`.execute(trx);
        await sql`savepoint antes`.execute(trx);
        await expect(crearCosa(trx, "savepoint")).rejects.toMatchObject({ codigo: "auditoria-ocupada" });
        await sql`rollback to savepoint antes`.execute(trx);
        expect(await valorDelTope(trx)).toBe("700ms");
      }),
    );
    expect(await loQueQuedoDe("savepoint")).toEqual(NADA);
  });

  it("REQ-PLA-003: un tope más corto de quien llama se respeta", async () => {
    const { error, ms } = await conLaCabezaTomada(() =>
      falla(
        enTransaccion(base.dbApp, async (trx) => {
          await sql`select set_config('statement_timeout', '300ms', true)`.execute(trx);
          await crearCosa(trx, "corta");
        }),
      ),
    );
    expect(error).toMatchObject({ codigo: "auditoria-ocupada", estado: 503, reintentarEnSegundos: 1 });
    expect(ms).toBeLessThan(ESPERA_DE_LA_CABEZA_MS * 0.75);
    expect(await loQueQuedoDe("corta")).toEqual(NADA);
  });
});

describe("solo esa espera es `auditoria-ocupada`", () => {
  it("REQ-PLA-003: una cancelación pedida mientras espera la cabeza sale como la dio la base", async () => {
    const { error, ms } = await conLaCabezaTomada(async () => {
      const cancelada = falla(enTransaccion(base.dbApp, (trx) => crearCosa(trx, "cancelada")));
      const pid = await vi.waitFor(async () => {
        const [primero] = await enEspera();
        expect(primero).toBeDefined();
        return primero;
      });
      await base.pool.query("select pg_cancel_backend($1)", [pid]);
      return cancelada;
    });
    expect(ms).toBeLessThan(ESPERA_DE_LA_CABEZA_MS);
    expect(error).not.toBeInstanceOf(ErrorDeDominio);
    expect(error).toMatchObject({ code: "57014" });
    expect(await loQueQuedoDe("cancelada")).toEqual(NADA);
  });

  // Los dos que siguen prueban por separado las dos condiciones de `vencioLaEspera` (T1-671). En la cancelación de arriba
  // fallan las dos juntas, y con una sola alcanza para no traducirla: sacar la otra no se notaba. El corte lo da la base
  // de verdad; lo único que se simula es el reloj con el que `auditar()` mide la espera.
  it("REQ-PLA-003: por el mensaje: una cancelación pedida sale como la dio la base aunque el tiempo del tope haya pasado", async () => {
    const deVerdad = performance.now.bind(performance);
    let salto = 0;
    const reloj = vi.spyOn(performance, "now").mockImplementation(() => deVerdad() + salto);
    try {
      const { error } = await conLaCabezaTomada(async () => {
        const cancelada = falla(enTransaccion(base.dbApp, (trx) => crearCosa(trx, "cancelada-tarde")));
        const pid = await vi.waitFor(async () => {
          const [primero] = await enEspera();
          expect(primero).toBeDefined();
          return primero;
        });
        // Desde acá, para `auditar()` ya pasó el tope: lo único que distingue esta cancelación es el mensaje.
        salto = ESPERA_DE_LA_CABEZA_MS * 2;
        await base.pool.query("select pg_cancel_backend($1)", [pid]);
        return cancelada;
      });
      expect(error).not.toBeInstanceOf(ErrorDeDominio);
      expect(error).toMatchObject({ code: "57014", message: expect.stringMatching(/user request/) });
    } finally {
      reloj.mockRestore();
    }
    expect(await loQueQuedoDe("cancelada-tarde")).toEqual(NADA);
  });

  it("REQ-PLA-003: por el tiempo: un corte por `statement_timeout` antes de que pase el tope sale como lo dio la base", async () => {
    // El reloj quieto: para `auditar()` no pasó nada de tiempo. Es lo que se ve si salta el reloj de la base (SPEC).
    const reloj = vi.spyOn(performance, "now").mockReturnValue(performance.now());
    try {
      const { error } = await conLaCabezaTomada(() =>
        falla(
          enTransaccion(base.dbApp, async (trx) => {
            await sql`select set_config('statement_timeout', '300ms', true)`.execute(trx);
            await crearCosa(trx, "corte-temprano");
          }),
        ),
      );
      expect(error).not.toBeInstanceOf(ErrorDeDominio);
      expect(error).toMatchObject({ code: "57014", message: expect.stringMatching(/statement timeout/) });
    } finally {
      reloj.mockRestore();
    }
    expect(await loQueQuedoDe("corte-temprano")).toEqual(NADA);
  });

  it("REQ-PLA-003: un corte por el tope de quien llama con la cabeza ya tomada sale como lo dio la base", async () => {
    await base.pool.query(`
      create function prueba.demorar() returns trigger language plpgsql as
        $$ begin perform pg_sleep(1); return new; end $$;
      create trigger a_demorar before insert on auditoria.registro
        for each row when (new.recurso = 'prueba.cosa/lenta') execute function prueba.demorar()`);
    try {
      const { error } = await falla(
        enTransaccion(base.dbApp, async (trx) => {
          await sql`select set_config('statement_timeout', '400ms', true)`.execute(trx);
          await crearCosa(trx, "lenta");
        }),
      );
      expect(error).not.toBeInstanceOf(ErrorDeDominio);
      expect(error).toMatchObject({ code: "57014" });
    } finally {
      await base.pool.query("drop trigger a_demorar on auditoria.registro; drop function prueba.demorar()");
    }
    expect(await loQueQuedoDe("lenta")).toEqual(NADA);
  });

  it("REQ-PLA-003: el `lock_timeout` de quien llama sigue dando 55P03, que ya sabe traducir", async () => {
    const { error } = await conLaCabezaTomada(() =>
      falla(
        enTransaccion(base.dbApp, async (trx) => {
          await sql`select set_config('lock_timeout', '300ms', true)`.execute(trx);
          await crearCosa(trx, "candado");
        }),
      ),
    );
    expect(error).not.toBeInstanceOf(ErrorDeDominio);
    expect(error).toMatchObject({ code: "55P03" });
    expect(await loQueQuedoDe("candado")).toEqual(NADA);
  });
});

describe("un trabajo del worker", () => {
  let boss: PgBoss;
  let dbWorker: Kysely<object>;
  let poolWorker: ReturnType<typeof crearPool>;
  let despachador: Despachador;
  const fallas: unknown[] = [];

  beforeAll(async () => {
    poolWorker = crearPool({ url: base.urlWorker, max: 5 });
    dbWorker = crearDb<object>(poolWorker);
    boss = new PgBoss({ connectionString: base.urlWorker, max: 4, migrate: false, schedule: false, supervise: false });
    boss.on("error", () => {});
    await boss.start();
    despachador = crearDespachador({
      db: dbWorker as never,
      boss,
      esperaBaseSegundos: 1,
      maxIntentos: 5,
      alFallar: (error) => fallas.push(error),
      suscriptores: [
        {
          nombre: "prueba.copiar-cosas",
          tipos: ["prueba.cosa-pedida"],
          async manejar(evento, trx) {
            const nombre = String(evento.datos.nombre);
            await guardarCosa(trx, nombre);
            await auditar(trx, { ...entrada(nombre), actor: "sistema:prueba" });
          },
        },
      ],
    });
  });

  afterAll(async () => {
    await despachador?.detener();
    await boss?.stop({ graceful: false, close: true });
    await poolWorker?.end();
  });

  it("REQ-PLA-003: un suscriptor que no consigue la cabeza falla, no se da por hecho y se reintenta con las reglas de su cola", async () => {
    const evento = await enTransaccion(base.dbApp, (trx) =>
      publicar(trx, { tipo: "prueba.cosa-pedida", version: 1, datos: { nombre: "pedida" } }),
    );
    const recepciones = async () =>
      (await base.pool.query("select 1 from eventos.recepciones where evento_id = $1", [evento.id])).rowCount;
    const trabajo = async () =>
      (
        await base.pool.query<{ state: string; retry_count: number }>(
          "select state, retry_count from pgboss.job where data->>'eventoId' = $1",
          [evento.id],
        )
      ).rows;

    await conLaCabezaTomada(async (soltar) => {
      await despachador.iniciar({ cadaMs: 200, sondeoSegundos: 0.5 });
      await vi.waitFor(async () => expect(await trabajo()).toMatchObject([{ state: "retry" }]), {
        timeout: 20_000,
        interval: 20,
      });
      expect(await recepciones()).toBe(0);
      expect((await loQueQuedoDe("pedida"))?.cosas).toBe(0);
      expect(fallas.map((f) => (f as AggregateError).errors[0]?.codigo)).toEqual(["auditoria-ocupada"]);
      await soltar();
    });

    await vi.waitFor(async () => expect(await trabajo()).toMatchObject([{ state: "completed" }]), {
      timeout: 30_000,
      interval: 100,
    });
    expect((await trabajo())[0]?.retry_count).toBeGreaterThanOrEqual(1);
    expect(await recepciones()).toBe(1);
    expect(await loQueQuedoDe("pedida")).toMatchObject({ cosas: 1, registros: 1 });
  });
});

describe("la cadena", () => {
  it("REQ-PLA-003: después de esperas vencidas y escrituras a la vez sigue íntegra y sin huecos", async () => {
    await Promise.all(Array.from({ length: 5 }, (_, i) => auditar(base.dbApp, entrada(`junta-${i}`))));
    expect(await verificarCadena(base.db)).toMatchObject({ integra: true });
  });
});
