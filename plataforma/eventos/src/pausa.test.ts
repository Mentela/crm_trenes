// Con la suscripción pausada no sale ningún envío (T1-437). Con los roles de producción (ADR 0018), pg-boss y un receptor
// HTTP local, como marca.test.ts. Salvo donde se crea, la base no tiene la marca `datos_de_prueba.marca`.
import { copyFile, mkdtemp, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { crearDb, crearPool, enTransaccion } from "@crm/db";
import { type BaseDePrueba, crearBaseDePrueba } from "@crm/db/pruebas";
import { PgBoss } from "pg-boss";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { eventoExterno } from "./definicion.ts";
import { COLA_WEBHOOKS, crearDespachador, type OpcionesDeDespachador, type TrabajoDeWebhook } from "./despachador.ts";
import { crearReceptor, desarrollo } from "./pruebas.test-utils.ts";
import { publicar } from "./publicar.ts";
import { cambiarActividad, crearSuscripcion } from "./suscripciones.ts";
import type { TablasDeEventos } from "./tablas.ts";

// Los eventos de estos tests salen por webhook: se declaran externos, como en el contrato de un módulo (T1-550).
eventoExterno({ tipo: "sucesos.suceso-registrado", version: 1, motivo: "Evento de prueba que sale por webhook" });

const carpeta = path.resolve(import.meta.dirname, "../db/migraciones");

let base: BaseDePrueba<TablasDeEventos>;
let poolWorker: ReturnType<typeof crearPool>;
let boss: PgBoss;
let receptor: Awaited<ReturnType<typeof crearReceptor>>;
let suscripcionId: string;
let avisos: string[] = [];

beforeAll(async () => {
  base = await crearBaseDePrueba<TablasDeEventos>();
  await base.migrar([{ esquema: "eventos", carpeta }]);
  poolWorker = crearPool({ url: base.urlWorker, max: 3 });
  boss = new PgBoss({ connectionString: base.urlWorker, max: 4, migrate: false, schedule: false, supervise: false });
  boss.on("error", () => {});
  await boss.start();
  receptor = await crearReceptor();
  const suscripcion = await crearSuscripcion(
    base.db,
    { nombre: "Sistema externo", url: receptor.url, tipos: ["sucesos.*"] },
    { permitirHttp: true },
  );
  suscripcionId = suscripcion.id;
}, 30_000);

afterAll(async () => {
  await boss?.stop({ graceful: false, close: true });
  await receptor?.cerrar();
  await poolWorker?.end();
  await base?.cerrar();
});

beforeEach(async () => {
  await base.pool.query("update eventos.entregas set estado = 'fallida' where estado <> 'fallida'");
  await base.pool.query("delete from pgboss.job where name = $1", [COLA_WEBHOOKS]);
  await activar();
  receptor.recibidos.length = 0;
  avisos = [];
});

afterEach(async () => {
  vi.restoreAllMocks();
  await base.pool.query("drop schema if exists datos_de_prueba cascade");
});

const pausar = () => cambiarActividad(base.db, suscripcionId, false);
const activar = () => cambiarActividad(base.db, suscripcionId, true);

/** La marca con su permiso, como la deja la carga de datos de prueba (T1-402). Sin entorno queda vacía: es dudosa. */
async function marcar(entorno?: string) {
  await base.pool.query(`create schema datos_de_prueba;
    create table datos_de_prueba.marca (entorno text not null);
    grant usage on schema datos_de_prueba to crm_app;
    grant select on table datos_de_prueba.marca to crm_app`);
  if (entorno) await corregirMarca(entorno);
}
const corregirMarca = async (entorno: string) => {
  await base.pool.query("delete from datos_de_prueba.marca");
  await base.pool.query("insert into datos_de_prueba.marca values ($1)", [entorno]);
};
const borrarMarca = () => base.pool.query("drop schema datos_de_prueba cascade");

const crear = (opciones: Partial<OpcionesDeDespachador<TablasDeEventos>> = {}) =>
  crearDespachador<TablasDeEventos>({
    ...desarrollo,
    db: crearDb<TablasDeEventos>(poolWorker),
    boss,
    esperaBaseSegundos: 1,
    alFallar: (error) => avisos.push(String(error)),
    ...opciones,
  });
type Despachador = ReturnType<typeof crear>;

/** Publica un evento y lo despacha: queda una entrega pendiente. */
async function entregaPendiente(despachador: Despachador) {
  const evento = await enTransaccion(base.dbApp, (trx) =>
    publicar(trx, { tipo: "sucesos.suceso-registrado", version: 1, datos: { sucesoId: "suc_1" } }),
  );
  await despachador.despacharOutbox();
  const { id } = await base.db
    .selectFrom("eventos.entregas")
    .select("id")
    .where("evento_id", "=", evento.id)
    .executeTakeFirstOrThrow();
  return id;
}

const guardada = (id: string) =>
  base.db
    .selectFrom("eventos.entregas")
    .select(["estado", "intentos", "ultimo_codigo", "ultimo_error"])
    .where("id", "=", id)
    .executeTakeFirstOrThrow();

/** Los trabajos de webhooks sin terminar, del más viejo al más nuevo. */
const encolados = async () =>
  (
    await base.pool.query<{ data: TrabajoDeWebhook }>(
      "select data from pgboss.job where name = $1 and state < 'completed' order by created_on",
      [COLA_WEBHOOKS],
    )
  ).rows.map((f) => f.data);

const tomar = () => boss.fetch<TrabajoDeWebhook>(COLA_WEBHOOKS, { batchSize: 50 });

/** Toma los trabajos como el worker. `cerrar: false` corta el proceso antes de que pg-boss dé cada uno por terminado. */
async function correrEncolados(despachador: Despachador, { cerrar = true } = {}) {
  const resultados = [];
  for (const { id, data } of await tomar()) {
    resultados.push(await despachador.entregar(data.entregaId, data.intentosPrevios, id));
    if (cerrar) await boss.complete(COLA_WEBHOOKS, id);
  }
  return resultados;
}

/** Deja una entrega esperando por la pausa, con la suscripción pausada. */
async function entregaPausada(despachador: Despachador) {
  const id = await entregaPendiente(despachador);
  await pausar();
  expect(await correrEncolados(despachador)).toEqual([PAUSADA]);
  return id;
}

const enviadas = () => receptor.recibidos.map((r) => r.headers["x-crm-entrega"]);

const PAUSADA = { estado: "pausada", intentos: 0, codigo: null, reintentar: false };
const POR_LA_PAUSA = "No se envió: la suscripción está pausada";

describe("con la suscripción pausada no sale ningún envío", () => {
  it("REQ-PLA-004: con el worker andando y sin marca, un reintento ya encolado espera sin sumar intentos y al reactivar sale una sola vez", async () => {
    const despachador = crear();
    try {
      await despachador.iniciar({ cadaMs: 100, sondeoSegundos: 0.5 });
      receptor.responder(503);
      const id = await entregaPendiente(despachador);
      await vi.waitFor(async () => expect(await guardada(id)).toMatchObject({ intentos: 1 }), 15_000);
      await pausar();
      await vi.waitFor(async () => expect(await guardada(id)).toMatchObject({ estado: "pausada" }), 15_000);
      expect(await guardada(id)).toMatchObject({ intentos: 1, ultimo_codigo: 503, ultimo_error: POR_LA_PAUSA });
      expect(await encolados()).toEqual([]);
      expect(receptor.recibidos).toHaveLength(1);

      await activar();
      await vi.waitFor(async () => expect(await guardada(id)).toMatchObject({ estado: "entregada" }), 15_000);
      expect(await guardada(id)).toMatchObject({ intentos: 2, ultimo_codigo: 200, ultimo_error: null });
      await vi.waitFor(async () => expect(await encolados()).toEqual([]), 15_000);
      expect(receptor.recibidos).toHaveLength(2);
      expect(avisos).toEqual([]);
    } finally {
      await despachador.detener();
    }
  }, 60_000);

  it("REQ-PLA-004: sigue pausada hasta reactivar, sale en una base sin marca también en un proceso nuevo, y se puede volver a pausar", async () => {
    const id = await entregaPausada(crear());
    const nuevo = crear();
    expect(await nuevo.reencolarPausadas()).toBe(0);
    expect(await nuevo.entregar(id)).toEqual(PAUSADA);

    await activar();
    expect(await nuevo.reencolarPausadas()).toBe(1);
    await pausar();
    expect(await correrEncolados(nuevo)).toEqual([PAUSADA]);

    await activar();
    expect(await nuevo.reencolarPausadas()).toBe(1);
    expect(receptor.recibidos).toEqual([]);
    expect(await correrEncolados(crear())).toMatchObject([{ estado: "entregada", intentos: 1 }]);
    expect(enviadas()).toEqual([id]);
  });

  it("REQ-PLA-004: al reactivar, la política de reintentos arranca completa y la cuenta de intentos se conserva", async () => {
    const despachador = crear({ maxIntentos: 3 });
    const id = await entregaPendiente(despachador);
    receptor.responder(503, 503, 503, 503, 503);
    for (let i = 0; i < 2; i++) await despachador.entregar(id);
    await pausar();
    expect(await correrEncolados(despachador)).toEqual([{ ...PAUSADA, intentos: 2, codigo: 503 }]);

    await activar();
    await despachador.reencolarPausadas();
    expect(await encolados()).toEqual([{ entregaId: id, intentosPrevios: 2 }]);
    const { rows } = await base.pool.query("select retry_limit from pgboss.job where name = $1 and state = 'created'", [
      COLA_WEBHOOKS,
    ]);
    expect(rows).toEqual([{ retry_limit: 3 }]);
    const resultados = [];
    for (let i = 0; i < 3; i++) resultados.push(await despachador.entregar(id, 2));
    expect(resultados).toMatchObject([
      { intentos: 3, reintentar: true },
      { intentos: 4, reintentar: true },
      { estado: "fallida", intentos: 5, reintentar: false },
    ]);
  });

  it("REQ-PLA-004: pausada y con la base sin responder al leer la marca, tampoco suma un intento", async () => {
    await marcar("produccion");
    const despachador = crear();
    await entregaPendiente(despachador);
    await pausar();
    const bloqueo = await base.pool.connect();
    try {
      await bloqueo.query("begin; lock table datos_de_prueba.marca in access exclusive mode");
      expect(await correrEncolados(despachador)).toEqual([PAUSADA]);
    } finally {
      await bloqueo.query("rollback");
      bloqueo.release();
    }
  }, 20_000);
});

describe("la pausa y la marca de la base a la vez", () => {
  const RETENIDA = { ...PAUSADA, estado: "retenida" };

  it.each([
    ["primero la marca y después la pausa", true],
    ["primero la pausa y después la marca", false],
  ])("REQ-PLA-004: con las dos, no sale hasta corregir las dos: %s", async (_caso, primeroLaMarca) => {
    await marcar();
    const despachador = crear();
    const id = await entregaPendiente(despachador);
    await pausar();
    expect(await correrEncolados(despachador)).toEqual([RETENIDA]);

    const pasos = [() => corregirMarca("produccion"), activar];
    if (!primeroLaMarca) pasos.reverse();
    await pasos[0]?.();
    const nuevo = crear();
    expect(await nuevo.reencolarRetenidas()).toBe(0);
    expect(await nuevo.reencolarPausadas()).toBe(0);
    expect(await guardada(id)).toMatchObject({ estado: "retenida" });

    await pasos[1]?.();
    expect(await nuevo.reencolarRetenidas()).toBe(1);
    expect(await correrEncolados(nuevo)).toMatchObject([{ estado: "entregada" }]);
    expect(enviadas()).toEqual([id]);
  });

  it("REQ-PLA-003: si la marca queda dudosa mientras esperaba por la pausa, al reactivar queda retenida y desde ahí exige produccion", async () => {
    const id = await entregaPausada(crear());
    await marcar();
    await activar();
    const despachador = crear();
    expect(await despachador.reencolarPausadas()).toBe(1);
    expect(await correrEncolados(despachador)).toEqual([RETENIDA]);

    await borrarMarca();
    const nuevo = crear();
    expect(await nuevo.reencolarRetenidas()).toBe(0);
    await marcar("produccion");
    expect(await nuevo.reencolarRetenidas()).toBe(1);
    expect(await correrEncolados(nuevo)).toMatchObject([{ estado: "entregada" }]);
    expect(enviadas()).toEqual([id]);
  });

  it("REQ-PLA-003: una que estuvo retenida no lo olvida al pasar por una pausa: reactivada en una base sin marca no sale", async () => {
    await marcar();
    const despachador = crear();
    const id = await entregaPendiente(despachador);
    await correrEncolados(despachador);
    await corregirMarca("produccion");
    expect(await despachador.reencolarRetenidas()).toBe(1);
    await pausar();
    expect(await correrEncolados(despachador)).toEqual([RETENIDA]);

    await borrarMarca();
    await activar();
    const nuevo = crear();
    expect(await nuevo.reencolarPausadas()).toBe(0);
    expect(await nuevo.reencolarRetenidas()).toBe(0);
    expect(await guardada(id)).toMatchObject({ estado: "retenida" });
    expect(receptor.recibidos).toEqual([]);
  });

  it("REQ-PLA-003: en una base de pruebas la pausada queda no_realizada, al intentarla o al reactivarla, y no sale después", async () => {
    const reactivada = await entregaPausada(crear());
    await marcar("pruebas");
    await activar();
    const despachador = crear();
    expect(await despachador.reencolarPausadas()).toBe(1);
    const pendiente = await entregaPendiente(despachador);
    await pausar();
    await correrEncolados(despachador);

    await corregirMarca("produccion");
    await activar();
    const nuevo = crear();
    expect(await nuevo.reencolarPausadas()).toBe(0);
    expect(await nuevo.reencolarRetenidas()).toBe(0);
    for (const id of [reactivada, pendiente]) {
      expect(await guardada(id)).toMatchObject({
        estado: "no_realizada",
        intentos: 0,
        ultimo_error: "No se envió: la base está marcada entorno=pruebas",
      });
    }
    expect(receptor.recibidos).toEqual([]);
  });

  it.each(["pausada", "retenida"])(
    "REQ-PLA-003: con solo entregas de una suscripción pausada (%s) la marca se lee una vez por minuto, y si dice pruebas quedan no_realizada",
    async (estado) => {
      const id = await entregaPausada(crear());
      await base.pool.query("update eventos.entregas set estado = $1 where id = $2", [estado, id]);
      await marcar("produccion");
      let ahora = Date.parse("2027-03-01T12:00:00Z");
      const despachador = crear({ reloj: { ahora: () => new Date(ahora) } });
      await despachador.reencolarRetenidas();

      await corregirMarca("pruebas");
      ahora += 59_000;
      await despachador.reencolarRetenidas();
      expect(await guardada(id)).toMatchObject({ estado });
      ahora += 1_000;
      await despachador.reencolarRetenidas();
      expect(await guardada(id)).toMatchObject({ estado: "no_realizada" });
    },
  );

  it("REQ-PLA-003: con solo entregas en pausa, si la base no contesta al leer la marca se avisa una vez y no cada minuto", async () => {
    await entregaPausada(crear());
    await marcar("produccion");
    let ahora = Date.parse("2027-03-01T12:00:00Z");
    const despachador = crear({ reloj: { ahora: () => new Date(ahora) } });
    const leyendo = async () =>
      (
        await base.pool.query(
          "select 1 from pg_locks where not granted and relation = 'datos_de_prueba.marca'::regclass and database = (select oid from pg_database where datname = current_database())",
        )
      ).rowCount;
    const bloqueo = await base.pool.connect();
    try {
      await bloqueo.query("begin; lock table datos_de_prueba.marca in access exclusive mode");
      await despachador.iniciar({ cadaMs: 100, sondeoSegundos: 0.5 });
      await vi.waitFor(() => expect(avisos).toHaveLength(1), 15_000);

      // Varias pasadas dentro del minuto: no leen la marca y no pueden olvidar que ya se avisó.
      await new Promise((listo) => setTimeout(listo, 500));
      ahora += 60_000;
      await vi.waitFor(async () => expect(await leyendo()).toBe(1), 15_000);
      await vi.waitFor(async () => expect(await leyendo()).toBe(0), 15_000);
      await new Promise((listo) => setTimeout(listo, 500));
      expect(avisos).toHaveLength(1);
    } finally {
      await bloqueo.query("rollback");
      bloqueo.release();
      await despachador.detener();
    }
  }, 45_000);

  it("REQ-PLA-003: la espera de un minuto no demora a las retenidas de una suscripción activa", async () => {
    await marcar();
    const despachador = crear();
    await entregaPendiente(despachador);
    await pausar();
    await correrEncolados(despachador);
    expect(await despachador.reencolarRetenidas()).toBe(0);
    await activar();
    await corregirMarca("produccion");
    expect(await despachador.reencolarRetenidas()).toBe(1);
  });
});

describe("reactivar no envía dos veces", () => {
  it("REQ-PLA-004: el trabajo anterior a la pausa no envía: solo el que creó la reactivación", async () => {
    const despachador = crear();
    const id = await entregaPausada(despachador);
    await activar();
    await despachador.reencolarPausadas();
    expect(await despachador.entregar(id)).toMatchObject({ estado: "reanudada", reintentar: false });
    expect(receptor.recibidos).toEqual([]);
    // Con un reintento de por medio sigue igual.
    receptor.responder(503);
    expect(await despachador.entregar(id, 0)).toMatchObject({ estado: "reanudada", reintentar: true });
    expect(await despachador.entregar(id)).toMatchObject({ estado: "reanudada", reintentar: false });
    expect(await despachador.entregar(id, 0)).toMatchObject({ estado: "entregada" });
    expect(receptor.recibidos).toHaveLength(2);
  });

  it("REQ-PLA-004: dos despachadores a la vez reencolan cada una una sola vez y sale un solo envío", async () => {
    const uno = crear();
    const otro = crear();
    const ids: string[] = [];
    for (let i = 0; i < 6; i++) ids.push(await entregaPendiente(uno));
    await pausar();
    await correrEncolados(uno);
    await activar();
    // El segundo corre entero mientras el primero todavía no confirmó.
    const insertar = boss.insert.bind(boss);
    let segundo: Promise<number> | undefined;
    vi.spyOn(boss, "insert").mockImplementationOnce(async (...argumentos) => {
      segundo = otro.reencolarPausadas();
      await Promise.race([segundo, new Promise((listo) => setTimeout(listo, 1000))]);
      return insertar(...argumentos);
    });
    expect(await uno.reencolarPausadas()).toBe(6);
    expect(await segundo).toBe(0);
    expect(await encolados()).toHaveLength(6);
    await Promise.all([correrEncolados(uno), correrEncolados(otro)]);
    expect(enviadas().sort()).toEqual([...ids].sort());
  });

  it.each([
    ["por la pausa", false],
    ["por la marca", true],
  ])(
    "REQ-PLA-004: si se corta después de frenarla %s, no queda el trabajo viejo: tras varias vueltas hay uno solo",
    async (_caso, porLaMarca) => {
      if (porLaMarca) await marcar();
      const despachador = crear();
      const id = await entregaPendiente(despachador);
      for (let vuelta = 0; vuelta < 2; vuelta++) {
        if (porLaMarca) await corregirMarca("").then(() => correrEncolados(despachador, { cerrar: false }));
        else await pausar().then(() => correrEncolados(despachador, { cerrar: false }));
        expect(await encolados()).toEqual([]);
        if (porLaMarca) await corregirMarca("produccion");
        else await activar();
        expect(await (porLaMarca ? despachador.reencolarRetenidas() : despachador.reencolarPausadas())).toBe(1);
        expect(await encolados()).toEqual([{ entregaId: id, intentosPrevios: 0 }]);
      }
      await correrEncolados(despachador);
      expect(enviadas()).toEqual([id]);
    },
  );

  it("REQ-PLA-004: si se corta al frenarla o al reencolarla, no queda a medias y sigue saliendo una sola vez", async () => {
    const despachador = crear();
    const id = await entregaPendiente(despachador);
    await pausar();
    const completar = boss.complete.bind(boss);
    const alCompletar = vi.spyOn(boss, "complete").mockImplementationOnce(async (...argumentos) => {
      await completar(...argumentos);
      throw new Error("se cortó");
    });
    const [trabajo] = await tomar();
    await expect(despachador.entregar(id, undefined, trabajo?.id)).rejects.toThrow("se cortó");
    alCompletar.mockRestore();
    // Ni el estado ni el cierre del trabajo: pg-boss lo vuelve a correr.
    expect(await guardada(id)).toMatchObject({ estado: "pendiente", ultimo_error: null });
    expect(await encolados()).toEqual([{ entregaId: id }]);
    expect(await despachador.entregar(id, undefined, trabajo?.id)).toEqual(PAUSADA);
    expect(await encolados()).toEqual([]);

    await activar();
    const insertar = boss.insert.bind(boss);
    vi.spyOn(boss, "insert").mockImplementationOnce(async (...argumentos) => {
      await insertar(...argumentos);
      throw new Error("se cortó");
    });
    await expect(despachador.reencolarPausadas()).rejects.toThrow("se cortó");
    expect(await encolados()).toEqual([]);
    expect(await guardada(id)).toMatchObject({ estado: "pausada" });
    expect(await crear().reencolarPausadas()).toBe(1);
    await correrEncolados(despachador);
    expect(enviadas()).toEqual([id]);
  });
});

describe("migración de los estados de la pausa", () => {
  it("REQ-PLA-004: sobre una base con entregas, no borra ni reescribe ninguna, y sigue rechazando un estado desconocido", async () => {
    const anterior = await mkdtemp(path.join(tmpdir(), "crm-eventos-"));
    const vieja = await crearBaseDePrueba<TablasDeEventos>();
    try {
      for (const archivo of (await readdir(carpeta)).filter((a) => a < "0006")) {
        await copyFile(path.join(carpeta, archivo), path.join(anterior, archivo));
      }
      await vieja.migrar([{ esquema: "eventos", carpeta: anterior }]);
      await vieja.pool.query(`
        insert into eventos.suscripciones (id, nombre, url, secreto, tipos) values ('sus', 'n', 'https://x', 'k', '{*}');
        insert into eventos.outbox (id, tipo, version, ocurrido, datos)
          select e, 'a.b', 1, now(), '{}'
          from unnest('{pendiente,entregada,fallida,retenida,reencolada,no_realizada}'::text[]) e;
        insert into eventos.entregas (id, suscripcion_id, evento_id, estado) select id, 'sus', id, id from eventos.outbox`);
      // xmin y ctid cambian si una fila se reescribe.
      const filas = async () =>
        (await vieja.pool.query("select xmin, ctid, * from eventos.entregas order by id")).rows as unknown[];
      const antes = await filas();
      expect(antes).toHaveLength(6);

      await vieja.migrar([{ esquema: "eventos", carpeta }]);
      expect(await filas()).toEqual(antes);
      const pasarA = (estado: string) => vieja.pool.query("update eventos.entregas set estado = $1", [estado]);
      await expect(pasarA("otro")).rejects.toMatchObject({ code: "23514" });
      for (const estado of ["pausada", "reanudada"]) await pasarA(estado);
    } finally {
      await vieja.cerrar();
      await rm(anterior, { recursive: true, force: true });
    }
  }, 30_000);
});
