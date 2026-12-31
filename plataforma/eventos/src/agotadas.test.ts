// Las entregas que agotaron sus intentos quedan a la vista y se pueden reenviar (T1-656; REQ-PLA-004; ADR 0003). Con
// PostgreSQL y pg-boss reales y los roles de producción (ADR 0018): crm_app publica, lista y pide el reenvío; crm_worker
// despacha, registra y vuelve a encolar. La credencial dueña solo siembra y mira el resultado.
import { copyFile, mkdtemp, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { crearDb, crearPool, enTransaccion, sql } from "@crm/db";
import { type BaseDePrueba, crearBaseDePrueba } from "@crm/db/pruebas";
import { ErrorDeDominio } from "@crm/nucleo";
import { PgBoss } from "pg-boss";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import {
  type EntregaAgotada,
  type FiltroDeAgotadas,
  listarAgotadas,
  pedirReenvio,
  pendientesPorSuscriptor,
} from "./agotadas.ts";
import { eventoExterno } from "./definicion.ts";
import {
  COLA_INTERNA,
  COLA_WEBHOOKS,
  crearDespachador,
  type Despachador,
  type OpcionesDeDespachador,
  type TrabajoDeWebhook,
  type TrabajoInterno,
} from "./despachador.ts";
import { IntentoFallido } from "./fallas.ts";
import { crearReceptor, desarrollo } from "./pruebas.test-utils.ts";
import { publicar } from "./publicar.ts";
import { cambiarActividad, crearSuscripcion } from "./suscripciones.ts";
import type { TablasDeEventos } from "./tablas.ts";

// Un tipo que sale por webhook y otro que solo reciben los suscriptores internos (T1-550).
const EXTERNO = eventoExterno({ tipo: "sucesos.suceso-presentado", version: 1, motivo: "Evento de prueba" });
const INTERNO = { tipo: "sucesos.suceso-registrado", version: 1 } as const;

const carpeta = path.resolve(import.meta.dirname, "../db/migraciones");
const SUSCRIPTOR = "red.baja";
const PERSONA = "Juana Pérez, DNI 20111222";
type Pool = ReturnType<typeof crearPool>;

let base: BaseDePrueba<TablasDeEventos>;
let poolWorker: Pool;
let boss: PgBoss;
let receptor: Awaited<ReturnType<typeof crearReceptor>>;
let suscripcionId: string;
let iniciado: Despachador | undefined;
let avisos: unknown[] = [];
/** Qué hace el suscriptor interno. */
let manejar: () => Promise<void> = async () => {};

beforeAll(async () => {
  base = await crearBaseDePrueba<TablasDeEventos>();
  await base.migrar([{ esquema: "eventos", carpeta }]);
  // Lo que el suscriptor escribe en la transacción de la recepción: el efecto que no se puede repetir.
  await base.pool.query(`create schema prueba;
    create table prueba.efectos (evento_id text not null);
    grant usage on schema prueba to crm_app;
    grant select, insert on prueba.efectos to crm_app`);
  poolWorker = crearPool({ url: base.urlWorker, max: 6 });
  boss = new PgBoss({ connectionString: base.urlWorker, max: 4, migrate: false, schedule: false, supervise: false });
  boss.on("error", () => {});
  await boss.start();
  receptor = await crearReceptor();
  const suscripcion = await crearSuscripcion(
    base.db,
    { nombre: "Sistema externo", url: receptor.url, tipos: [EXTERNO.tipo] },
    { permitirHttp: true },
  );
  suscripcionId = suscripcion.id;
}, 60_000);

beforeEach(() => {
  avisos = [];
  manejar = async () => {};
  receptor.recibidos.length = 0;
});

afterEach(async () => {
  await iniciado?.detener();
  iniciado = undefined;
  await cambiarActividad(base.db, suscripcionId, true);
  await base.pool.query(`drop schema if exists datos_de_prueba cascade;
    drop trigger if exists romper on eventos.entregas;
    drop function if exists public.romper();
    delete from pgboss.job;
    truncate prueba.efectos;
    truncate eventos.entregas, eventos.recepciones, eventos.outbox cascade`);
});

afterAll(async () => {
  await boss?.stop({ graceful: false, close: true });
  await receptor?.cerrar();
  await poolWorker?.end();
  await base?.cerrar();
});

/** Un despachador con la credencial del worker. `maxIntentos: 0`: el primer intento que falla agota la entrega. */
const crear = (opciones: Partial<OpcionesDeDespachador<TablasDeEventos>> = {}) =>
  crearDespachador<TablasDeEventos>({
    ...desarrollo,
    db: crearDb<TablasDeEventos>(poolWorker),
    boss,
    maxIntentos: 0,
    esperaBaseSegundos: 1,
    alFallar: (error) => avisos.push(error),
    suscriptores: [
      {
        nombre: SUSCRIPTOR,
        tipos: [INTERNO.tipo],
        async manejar(evento, trx) {
          await manejar();
          await sql`insert into prueba.efectos (evento_id) values (${evento.id})`.execute(trx);
        },
      },
    ],
    ...opciones,
  });

const publicarComoApp = (definicion: { tipo: string; version: number } = INTERNO) =>
  enTransaccion(base.dbApp, (trx) => publicar(trx, { ...definicion, datos: { victima: PERSONA } }));

const listar = (filtro?: FiltroDeAgotadas) => listarAgotadas(base.dbApp, filtro);

/** La única que hay, con las cerradas. */
async function laUnica(): Promise<EntregaAgotada> {
  const todas = await listar({ conLasCerradas: true });
  expect(todas).toHaveLength(1);
  return todas[0] as EntregaAgotada;
}

/** Pide el reenvío como la API, en su transacción. */
const pedir = (id: string, auditar: (entrega: EntregaAgotada) => Promise<unknown> = async () => {}) =>
  enTransaccion(base.dbApp, (trx) => pedirReenvio(trx, id, auditar));

const trabajosVivos = async (cola: string) =>
  (
    await base.pool.query<{ data: unknown }>(
      "select data from pgboss.job where name = $1 and state < 'completed' order by created_on, id",
      [cola],
    )
  ).rows.map((f) => f.data);

/** Falla del todo los trabajos que esperan, con lo que el despachador le lanza a pg-boss. */
async function agotarTrabajos(cola: string, error: unknown = new TypeError(PERSONA)) {
  const trabajos = await boss.fetch<object>(cola, { batchSize: 50 });
  for (const { id } of trabajos) {
    const { name, message, stack } = new IntentoFallido("algo", error);
    await boss.fail(cola, id, { name, message, stack });
  }
  return trabajos.length;
}

/** Toma los trabajos que esperan y los corre, como el worker. */
async function correrInternos(despachador: Despachador) {
  const trabajos = await boss.fetch<TrabajoInterno>(COLA_INTERNA, { batchSize: 50 });
  const resultados = [];
  for (const { id, data } of trabajos) {
    resultados.push(await despachador.procesarInterno(data));
    await boss.complete(COLA_INTERNA, id);
  }
  return resultados;
}

async function correrWebhooks(despachador: Despachador) {
  const trabajos = await boss.fetch<TrabajoDeWebhook>(COLA_WEBHOOKS, { batchSize: 50 });
  const estados = [];
  for (const { id, data } of trabajos) {
    estados.push((await despachador.entregar(data.entregaId, data.intentosPrevios)).estado);
    await boss.complete(COLA_WEBHOOKS, id);
  }
  return estados;
}

/** Un evento interno que agotó sus intentos y ya está registrado. */
async function internaAgotada(despachador: Despachador) {
  const evento = await publicarComoApp();
  await despachador.despacharOutbox();
  expect(await agotarTrabajos(COLA_INTERNA)).toBe(1);
  expect(await despachador.registrarAgotadas()).toBe(1);
  return { evento, agotada: (await listar()).find((a) => a.eventoId === evento.id) as EntregaAgotada };
}

/** Una entrega externa que quedó `fallida` y ya está registrada. */
async function externaAgotada(despachador: Despachador) {
  const evento = await publicarComoApp(EXTERNO);
  await despachador.despacharOutbox();
  receptor.responder(500);
  expect(await correrWebhooks(despachador)).toEqual(["fallida"]);
  expect(await despachador.registrarAgotadas()).toBe(1);
  receptor.recibidos.length = 0;
  return { evento, agotada: await laUnica() };
}

const efectosDe = async (eventoId: string) =>
  (await base.pool.query("select 1 from prueba.efectos where evento_id = $1", [eventoId])).rowCount;

const estadoDe = async (entregaId: string | null) =>
  (await base.pool.query("select estado from eventos.entregas where id = $1", [entregaId])).rows[0]?.estado;

async function marcar(entorno: string) {
  await base.pool.query(`drop schema if exists datos_de_prueba cascade;
    create schema datos_de_prueba;
    create table datos_de_prueba.marca (entorno text not null);
    grant usage on schema datos_de_prueba to crm_app;
    grant select on table datos_de_prueba.marca to crm_app;
    insert into datos_de_prueba.marca values ('${entorno}')`);
}

/** El mantenimiento de pg-boss, sin esperar su reloj: da por vencido lo que pasó su tiempo y borra lo viejo. */
async function mantenimientoDePgBoss() {
  await base.pool.query("update pgboss.queue set maintain_on = null, monitor_on = null, monitor_claim_on = null");
  await boss.supervise();
}

describe("una entrega agotada queda registrada", () => {
  it("REQ-PLA-004: la interna que agota sus intentos sigue a la vista después de la limpieza de pg-boss, sin los datos del evento ni el mensaje del error", async () => {
    manejar = async () => {
      throw new TypeError(`falló con ${PERSONA}`);
    };
    iniciado = crear({ maxIntentos: 1 });
    const antes = new Date();
    await iniciado.iniciar({ cadaMs: 50, sondeoSegundos: 0.5, revisionMs: 50 });
    const evento = await publicarComoApp();

    await vi.waitFor(async () => expect(await listar()).toHaveLength(1), { timeout: 30_000, interval: 50 });
    await iniciado.detener();
    // Un trabajo terminado dura siete días.
    await base.pool.query("update pgboss.job set completed_on = completed_on - interval '8 days'");
    await mantenimientoDePgBoss();
    expect((await base.pool.query("select 1 from pgboss.job")).rowCount).toBe(0);

    const agotada = await laUnica();
    expect(agotada).toEqual({
      id: expect.stringMatching(/^agt_/),
      clase: "interna",
      suscriptor: SUSCRIPTOR,
      eventoId: evento.id,
      tipo: INTERNO.tipo,
      entregaId: null,
      // Un intento y un reintento.
      intentos: 2,
      codigo: "TypeError",
      primeraVez: agotada.ultimaVez,
      ultimaVez: expect.any(Date),
      situacion: "agotada",
      pendiente: true,
    });
    expect(agotada.ultimaVez.getTime()).toBeGreaterThan(antes.getTime());
    // Ley 25.326, art. 9: ni el dato ni ninguna de sus partes, en ninguna columna.
    const { rows } = await base.pool.query("select to_jsonb(a)::text as fila from eventos.entregas_agotadas a");
    expect(rows).toHaveLength(1);
    for (const parte of ["Juana", "20111222", "falló"]) expect(rows[0].fila).not.toContain(parte);
  });

  it("REQ-PLA-004: si el worker estuvo parado más de siete días, al arrancar la registra antes que nada", async () => {
    const evento = await publicarComoApp();
    await crear().despacharOutbox();
    await agotarTrabajos(COLA_INTERNA);
    await base.pool.query("update pgboss.job set completed_on = completed_on - interval '8 days'");

    // Con el plazo de siempre, un minuto, igual que el mantenimiento de pg-boss: la primera pasada no lo espera.
    iniciado = crear();
    await iniciado.iniciar({ cadaMs: 50 });
    await vi.waitFor(async () => expect((await listar()).map((a) => a.eventoId)).toEqual([evento.id]), {
      timeout: 20_000,
      interval: 50,
    });
  });

  it("REQ-PLA-004: la externa fallida queda registrada con su código HTTP, y la que no tuvo respuesta lo dice", async () => {
    const despachador = crear();
    const { evento, agotada } = await externaAgotada(despachador);
    expect(agotada).toMatchObject({
      clase: "externa",
      suscriptor: suscripcionId,
      eventoId: evento.id,
      tipo: EXTERNO.tipo,
      entregaId: expect.stringMatching(/^ent_/),
      intentos: 1,
      codigo: "HTTP 500",
      situacion: "agotada",
    });
    const { rows } = await base.pool.query("select actualizada_en from eventos.entregas");
    expect(agotada.ultimaVez).toEqual(rows[0].actualizada_en);

    const sinRespuesta = await publicarComoApp(EXTERNO);
    const sinRed = crear({ resolver: () => Promise.reject(new Error(PERSONA)) });
    await base.pool.query("update eventos.suscripciones set url = 'https://receptor.invalid/x'");
    try {
      await sinRed.despacharOutbox();
      expect(await correrWebhooks(sinRed)).toEqual(["fallida"]);
    } finally {
      await base.pool.query("update eventos.suscripciones set url = $1", [receptor.url]);
    }
    await sinRed.registrarAgotadas();
    expect((await listar()).find((a) => a.eventoId === sinRespuesta.id)?.codigo).toBe("SIN_RESPUESTA");
  });

  it("REQ-PLA-004: la externa cuyo trabajo se agota sin poder guardar el resultado también queda, y se puede reenviar", async () => {
    await marcar("produccion");
    await base.pool.query(`create function public.romper() returns trigger language plpgsql as $$
        declare n integer; begin n := '${PERSONA}'::text::integer; return new; end $$;
      create trigger romper before update on eventos.entregas for each row execute function public.romper()`);
    iniciado = crear();
    await iniciado.iniciar({ cadaMs: 50, sondeoSegundos: 0.5, revisionMs: 50 });
    await publicarComoApp(EXTERNO);
    await vi.waitFor(async () => expect(await listar()).toHaveLength(1), { timeout: 30_000, interval: 50 });
    const agotada = await laUnica();
    expect(agotada).toMatchObject({ clase: "externa", intentos: 1, codigo: "DatabaseError 22P02" });
    expect(await estadoDe(agotada.entregaId)).toBe("pendiente");

    await base.pool.query("drop trigger romper on eventos.entregas");
    expect((await pedir(agotada.id)).resultado).toBe("pedida");
    await vi.waitFor(async () => expect((await laUnica()).situacion).toBe("recibida"), {
      timeout: 30_000,
      interval: 50,
    });
    expect(await estadoDe(agotada.entregaId)).toBe("entregada");
  });

  it("REQ-PLA-004: la que pg-boss da por vencida, sin que el suscriptor llegue a fallar, queda con el código VENCIDO", async () => {
    const despachador = crear();
    await publicarComoApp();
    await despachador.despacharOutbox();
    // El worker la tomó y se cortó.
    expect(await boss.fetch(COLA_INTERNA)).toHaveLength(1);
    await base.pool.query("update pgboss.job set started_on = now() - interval '1 day'");
    await mantenimientoDePgBoss();
    expect(await despachador.registrarAgotadas()).toBe(1);
    expect(await laUnica()).toMatchObject({ codigo: "VENCIDO", intentos: 1 });
  });

  it("REQ-PLA-004: no se registra lo que espera un reintento, lo que se recibió ni lo que ya estaba", async () => {
    const despachador = crear({ maxIntentos: 1 });
    await publicarComoApp();
    await despachador.despacharOutbox();
    await agotarTrabajos(COLA_INTERNA);
    // Le queda un reintento.
    expect((await base.pool.query("select state::text from pgboss.job")).rows).toEqual([{ state: "retry" }]);
    expect(await despachador.registrarAgotadas()).toBe(0);

    await base.pool.query("update pgboss.job set start_after = now()");
    await agotarTrabajos(COLA_INTERNA);
    // Falló del todo, pero otro trabajo del mismo evento está en la cola: puede recibirlo.
    const [{ data }] = (await base.pool.query("select data from pgboss.job")).rows;
    const otro = await boss.send(COLA_INTERNA, data);
    expect(await despachador.registrarAgotadas()).toBe(0);
    await boss.cancel(COLA_INTERNA, String(otro));

    expect(await despachador.registrarAgotadas()).toBe(1);
    const antes = await laUnica();
    expect(await despachador.registrarAgotadas()).toBe(0);
    expect(await laUnica()).toEqual(antes);

    // Con la fila borrada y el evento recibido, el trabajo fallido ya no dice nada.
    await base.pool.query("truncate eventos.entregas_agotadas");
    expect(await despachador.procesarInterno(data)).toBe(true);
    expect(await despachador.registrarAgotadas()).toBe(0);
  });

  it("REQ-PLA-004: dos suscriptores del mismo evento que se agotan en momentos distintos dejan una fila cada uno", async () => {
    const nombres = ["ambiente.incidentes", SUSCRIPTOR];
    const despachador = crear({
      suscriptores: nombres.map((nombre) => ({ nombre, tipos: [INTERNO.tipo], manejar: async () => {} })),
    });
    const evento = await publicarComoApp();
    await despachador.despacharOutbox();
    for (const [i, nombre] of nombres.entries()) {
      await base.pool.query(
        "update pgboss.job set state = 'failed', completed_on = now() where data ->> 'suscriptor' = $1",
        [nombre],
      );
      expect(await despachador.registrarAgotadas()).toBe(1);
      expect(await listar()).toHaveLength(i + 1);
    }
    const filas = await listar();
    expect(filas.map((a) => a.suscriptor).sort()).toEqual(nombres);
    expect(filas.map((a) => a.eventoId)).toEqual([evento.id, evento.id]);
  });

  it("REQ-PLA-004: con más agotadas que el lote, las registra todas en varias pasadas", async () => {
    const despachador = crear({ lote: 2 });
    for (let i = 0; i < 3; i++) await publicarComoApp();
    while (await despachador.despacharOutbox()) {
      // de a dos
    }
    await agotarTrabajos(COLA_INTERNA);
    expect(await despachador.registrarAgotadas()).toBe(2);
    expect(await despachador.registrarAgotadas()).toBe(1);
    expect(await despachador.registrarAgotadas()).toBe(0);
    expect(await listar()).toHaveLength(3);
  });
});

/** Un trabajo que falló del todo hace ocho días: el mantenimiento de pg-boss lo borra en su próxima pasada. */
async function internaDeOchoDias() {
  const evento = await publicarComoApp();
  await crear().despacharOutbox();
  expect(await agotarTrabajos(COLA_INTERNA)).toBe(1);
  await base.pool.query("update pgboss.job set completed_on = completed_on - interval '8 days'");
  return evento.id;
}

const trabajosGuardados = async () => (await base.pool.query("select 1 from pgboss.job")).rowCount;

const listadas = async () => (await listar()).map((a) => a.eventoId).sort();

/** Otra sesión toma el candado de la revisión, como otro worker. Devuelve cómo soltarlo. */
async function tomarElCandado() {
  const otro = await poolWorker.connect();
  await otro.query("begin; select pg_advisory_xact_lock(hashtextextended('eventos.entregas_agotadas', 0))");
  return async () => {
    await otro.query("rollback");
    otro.release();
  };
}

/** Hace fallar cada registro de una agotada hasta que se saca. */
async function romperElRegistro() {
  await base.pool.query(`create function public.romper_registro() returns trigger language plpgsql as $$
      begin raise exception 'roto'; end $$;
    create trigger romper_registro before insert on eventos.entregas_agotadas
      for each row execute function public.romper_registro()`);
  return () => base.pool.query("drop function public.romper_registro() cascade");
}

describe("la revisión va antes que la limpieza de pg-boss", () => {
  // El mantenimiento de pg-boss le toca siempre a la cola que nunca lo tuvo.
  beforeEach(() => base.pool.query("update pgboss.queue set maintain_on = null, monitor_on = null"));

  it("REQ-PLA-004: con una pendiente previa y el mantenimiento de pg-boss andando, un trabajo de ocho días queda registrado y después se borra", async () => {
    const { evento: previo } = await internaAgotada(crear());
    await base.pool.query("delete from pgboss.job");
    const viejo = await internaDeOchoDias();

    // El mantenimiento de verdad, con su propio reloj, y los barridos del despachador recién a los cinco segundos.
    const conMantenimiento = new PgBoss({
      connectionString: base.urlWorker,
      max: 4,
      migrate: false,
      schedule: false,
      supervise: true,
      superviseIntervalSeconds: 1,
    });
    conMantenimiento.on("error", (error) => avisos.push(error));
    await conMantenimiento.start();
    try {
      iniciado = crear({ boss: conMantenimiento });
      await iniciado.iniciar({ cadaMs: 5000 });
      await vi.waitFor(async () => expect(await trabajosGuardados()).toBe(0), { timeout: 20_000, interval: 50 });
      expect(await listadas()).toEqual([previo.id, viejo].sort());
      expect(avisos).toEqual([]);
    } finally {
      await iniciado?.detener();
      await conMantenimiento.stop({ graceful: false, close: true });
    }
  }, 40_000);

  it("REQ-PLA-004: si otro tiene el candado en la primera pasada, el worker arranca igual, pg-boss no borra nada y se registra al soltarlo", async () => {
    const { evento: previo } = await internaAgotada(crear());
    const viejo = await internaDeOchoDias();
    const soltar = await tomarElCandado();
    try {
      iniciado = crear();
      // Con el plazo de siempre, un minuto: no puede esperar a la revisión siguiente.
      await iniciado.iniciar({ cadaMs: 50 });
      await new Promise((listo) => setTimeout(listo, 300));
      await boss.supervise();
      expect(await listadas()).toEqual([previo.id]);
    } finally {
      await soltar();
    }
    await vi.waitFor(async () => expect(await listadas()).toEqual([previo.id, viejo].sort()), {
      timeout: 10_000,
      interval: 50,
    });
    expect(avisos.map(String)).toEqual([expect.stringMatching(/^AvisoDelDespachador: .*agotaron sus intentos/)]);
  }, 40_000);

  it("REQ-PLA-004: si el candado se suelta mientras arranca, la primera pasada termina antes de que arranque", async () => {
    const viejo = await internaDeOchoDias();
    const soltar = await tomarElCandado();
    iniciado = crear();
    let arranco = false;
    const arranque = iniciado.iniciar({ cadaMs: 60_000 }).then(() => {
      arranco = true;
    });
    await new Promise((listo) => setTimeout(listo, 1000));
    const antesDeSoltar = arranco;
    await soltar();
    await arranque;
    expect(antesDeSoltar).toBe(false);
    expect(await listadas()).toEqual([viejo]);
    expect(avisos).toEqual([]);
  }, 40_000);

  it("REQ-PLA-004: si lo detienen mientras espera el candado, no queda atendiendo", async () => {
    const soltar = await tomarElCandado();
    const despachador = crear();
    const arranque = despachador.iniciar({ cadaMs: 50 });
    await new Promise((listo) => setTimeout(listo, 300));
    await despachador.detener();
    await arranque;
    await soltar();
    await publicarComoApp();
    await new Promise((listo) => setTimeout(listo, 500));
    expect((await base.pool.query("select despachado_en from eventos.outbox")).rows).toEqual([{ despachado_en: null }]);
    expect(avisos).toEqual([]);
  });

  it("REQ-PLA-004: si la primera pasada falla, el worker arranca igual, pg-boss no borra nada y se registra sin esperar un minuto", async () => {
    const viejo = await internaDeOchoDias();
    const arreglar = await romperElRegistro();
    try {
      iniciado = crear();
      await iniciado.iniciar({ cadaMs: 50 });
      await vi.waitFor(() => expect(avisos.length).toBeGreaterThan(0), { timeout: 10_000, interval: 20 });
      await boss.supervise();
      expect(await trabajosGuardados()).toBe(1);
    } finally {
      await arreglar();
    }
    await vi.waitFor(async () => expect(await listadas()).toEqual([viejo]), { timeout: 20_000, interval: 50 });
  }, 40_000);

  it("REQ-PLA-004: si empieza a fallar con el worker andando, pg-boss tampoco borra lo que no se registró", async () => {
    iniciado = crear();
    await iniciado.iniciar({ cadaMs: 50, revisionMs: 50 });
    const arreglar = await romperElRegistro();
    let viejo: string;
    try {
      const evento = await publicarComoApp();
      viejo = evento.id;
      await vi.waitFor(async () => expect(await trabajosGuardados()).toBe(1), { timeout: 10_000, interval: 20 });
      await base.pool.query("update pgboss.job set state = 'failed', completed_on = now() - interval '8 days'");
      await vi.waitFor(() => expect(avisos.length).toBeGreaterThan(2), { timeout: 10_000, interval: 20 });
      await boss.supervise();
      expect(await trabajosGuardados()).toBe(1);
    } finally {
      await arreglar();
    }
    await vi.waitFor(async () => expect(await listadas()).toEqual([viejo]), { timeout: 20_000, interval: 50 });
  }, 40_000);

  it("REQ-PLA-004: arrancar con más agotadas que el lote las registra todas antes de seguir", async () => {
    for (let i = 0; i < 5; i++) await publicarComoApp();
    await crear().despacharOutbox();
    await agotarTrabajos(COLA_INTERNA);
    iniciado = crear({ lote: 2 });
    await iniciado.iniciar({ cadaMs: 60_000 });
    expect(await listar()).toHaveLength(5);
  });

  it("REQ-PLA-004: detener espera la pasada que está corriendo", async () => {
    iniciado = crear();
    await iniciado.iniciar({ cadaMs: 50, sondeoSegundos: 0.5, revisionMs: 50 });
    const otro = await base.pool.connect();
    let detenido = false;
    let deteniendo: Promise<void>;
    let antesDeSoltar: boolean;
    try {
      await otro.query("begin; lock table eventos.entregas_agotadas in access exclusive mode");
      await vi.waitFor(
        async () => {
          const { rows } = await otro.query(
            "select 1 from pg_stat_activity where datname = current_database() and pg_backend_pid() = any(pg_blocking_pids(pid))",
          );
          expect(rows.length).toBeGreaterThan(0);
        },
        { timeout: 10_000, interval: 20 },
      );
      deteniendo = iniciado.detener().then(() => {
        detenido = true;
      });
      await new Promise((listo) => setTimeout(listo, 3000));
      antesDeSoltar = detenido;
    } finally {
      await otro.query("rollback");
      otro.release();
    }
    await deteniendo;
    expect(antesDeSoltar).toBe(false);
    expect(avisos).toEqual([]);
  }, 40_000);
});

describe("reenviar una entrega interna", () => {
  it("REQ-PLA-004: se recibe una sola vez, deja de figurar como pendiente y no se puede pedir de nuevo", async () => {
    const despachador = crear();
    const { evento, agotada } = await internaAgotada(despachador);
    const auditadas: EntregaAgotada[] = [];

    const pedido = await pedir(agotada.id, async (entrega) => auditadas.push(entrega));
    expect(pedido).toEqual({ resultado: "pedida", entrega: { ...agotada, situacion: "pedida" } });
    expect(auditadas).toEqual([pedido.entrega]);
    // Encolar es del worker: hasta que pasa no hay ningún trabajo.
    expect(await trabajosVivos(COLA_INTERNA)).toEqual([]);

    expect(await despachador.atenderReenvios()).toBe(1);
    expect(await trabajosVivos(COLA_INTERNA)).toEqual([{ suscriptor: SUSCRIPTOR, eventoId: evento.id }]);
    expect(await laUnica()).toMatchObject({ situacion: "reenviada", pendiente: true });
    // Otra pasada y otra revisión no la tocan.
    expect(await despachador.atenderReenvios()).toBe(0);
    expect(await despachador.registrarAgotadas()).toBe(0);
    expect((await pedir(agotada.id, async (e) => auditadas.push(e))).resultado).toBe("ya-reenviada");
    expect(await trabajosVivos(COLA_INTERNA)).toHaveLength(1);

    expect(await correrInternos(despachador)).toEqual([true]);
    await despachador.atenderReenvios();
    expect(await listar()).toEqual([]);
    expect(await laUnica()).toMatchObject({ situacion: "recibida", pendiente: false });
    expect((await pedir(agotada.id, async (e) => auditadas.push(e))).resultado).toBe("ya-recibida");
    expect(auditadas).toHaveLength(1);
    // El trabajo fallido de antes sigue en pg-boss y no la vuelve a abrir.
    expect(await despachador.registrarAgotadas()).toBe(0);
    expect(await efectosDe(evento.id)).toBe(1);
  });

  it("REQ-PLA-004: lleva la política de reintentos completa", async () => {
    const { agotada } = await internaAgotada(crear());
    await pedir(agotada.id);
    await crear({ maxIntentos: 5, esperaBaseSegundos: 7, esperaMaximaSegundos: 70 }).atenderReenvios();
    const { rows } = await base.pool.query(
      "select retry_limit, retry_count, retry_delay, retry_backoff, retry_delay_max from pgboss.job where state = 'created'",
    );
    expect(rows).toEqual([
      { retry_limit: 5, retry_count: 0, retry_delay: 7, retry_backoff: true, retry_delay_max: 70 },
    ]);
  });

  it("REQ-PLA-004: si vuelve a agotar los intentos vuelve a quedar agotada, con todos sus intentos, y se puede pedir otra vez", async () => {
    const despachador = crear();
    const { evento, agotada } = await internaAgotada(despachador);
    await pedir(agotada.id);
    await despachador.atenderReenvios();
    await agotarTrabajos(COLA_INTERNA, new RangeError("otro"));
    expect(await despachador.registrarAgotadas()).toBe(1);

    const otraVez = await laUnica();
    expect(otraVez).toEqual({ ...agotada, intentos: 2, codigo: "RangeError", ultimaVez: expect.any(Date) });
    expect(otraVez.ultimaVez.getTime()).toBeGreaterThan(agotada.ultimaVez.getTime());

    expect((await pedir(agotada.id)).resultado).toBe("pedida");
    await despachador.atenderReenvios();
    expect(await correrInternos(despachador)).toEqual([true]);
    expect(await efectosDe(evento.id)).toBe(1);
  });

  it("REQ-PLA-004: si el suscriptor ya recibió el evento, el pedido no encola nada y la entrega se cierra", async () => {
    const despachador = crear();
    const { evento, agotada } = await internaAgotada(despachador);
    expect(await despachador.procesarInterno({ suscriptor: SUSCRIPTOR, eventoId: evento.id })).toBe(true);
    expect((await pedir(agotada.id)).resultado).toBe("pedida");

    expect(await despachador.atenderReenvios()).toBe(0);
    expect(await trabajosVivos(COLA_INTERNA)).toEqual([]);
    expect((await laUnica()).situacion).toBe("recibida");
    expect(await efectosDe(evento.id)).toBe(1);
  });

  it("REQ-PLA-004: dos pedidos a la vez piden una sola vez: el segundo espera al primero y no audita", async () => {
    const despachador = crear();
    const { evento, agotada } = await internaAgotada(despachador);
    const auditados: string[] = [];
    let confirmar = () => {};
    const abierto = new Promise<void>((listo) => {
      confirmar = listo;
    });
    let primeroTieneLaFila = () => {};
    const tomada = new Promise<void>((listo) => {
      primeroTieneLaFila = listo;
    });
    const primero = pedir(agotada.id, async () => {
      auditados.push("primero");
      primeroTieneLaFila();
      await abierto;
    });
    await tomada;
    const segundo = pedir(agotada.id, async () => auditados.push("segundo"));
    await vi.waitFor(
      async () => {
        const { rows } = await base.pool.query(
          "select 1 from pg_stat_activity where datname = current_database() and cardinality(pg_blocking_pids(pid)) > 0",
        );
        expect(rows).toHaveLength(1);
      },
      { timeout: 20_000, interval: 20 },
    );
    confirmar();

    expect((await primero).resultado).toBe("pedida");
    expect((await segundo).resultado).toBe("ya-pedida");
    expect(auditados).toEqual(["primero"]);

    // Y dos workers a la vez encolan un solo trabajo.
    const atendidas = await Promise.all([crear().atenderReenvios(), crear().atenderReenvios()]);
    expect(atendidas.sort()).toEqual([0, 1]);
    expect(await trabajosVivos(COLA_INTERNA)).toHaveLength(1);
    expect(await correrInternos(despachador)).toEqual([true]);
    expect(await efectosDe(evento.id)).toBe(1);
  });

  it("REQ-PLA-004: mientras otro worker está revisando, este no registra ni encola: lo hace en la pasada siguiente", async () => {
    const despachador = crear();
    const { agotada } = await internaAgotada(despachador);
    await pedir(agotada.id);
    await publicarComoApp();
    await despachador.despacharOutbox();
    await agotarTrabajos(COLA_INTERNA);
    const otro = await poolWorker.connect();
    try {
      await otro.query("begin; select pg_advisory_xact_lock(hashtextextended('eventos.entregas_agotadas', 0))");
      expect(await despachador.registrarAgotadas()).toBe(0);
      expect(await despachador.atenderReenvios()).toBe(0);
      expect(await listar()).toHaveLength(1);
    } finally {
      await otro.query("rollback");
      otro.release();
    }
    expect(await despachador.registrarAgotadas()).toBe(1);
    expect(await despachador.atenderReenvios()).toBe(1);
  });

  it("REQ-PLA-004: aunque el mismo evento quede dos veces en la cola, el efecto se aplica una sola vez", async () => {
    const despachador = crear();
    const { evento, agotada } = await internaAgotada(despachador);
    await pedir(agotada.id);
    await despachador.atenderReenvios();
    const trabajo = { suscriptor: SUSCRIPTOR, eventoId: evento.id };
    const corridas = await Promise.all([despachador.procesarInterno(trabajo), correrInternos(despachador)]);
    expect(corridas.flat().sort()).toEqual([false, true]);
    expect(await efectosDe(evento.id)).toBe(1);
  });

  it("REQ-PLA-003: si la auditoría falla no se pide nada; y sin transacción se rechaza", async () => {
    const despachador = crear();
    const { agotada } = await internaAgotada(despachador);
    const falla = new Error("la auditoría está ocupada");
    await expect(pedir(agotada.id, () => Promise.reject(falla))).rejects.toBe(falla);
    expect(await laUnica()).toEqual(agotada);
    expect(await despachador.atenderReenvios()).toBe(0);

    await expect(pedirReenvio(base.dbApp, agotada.id, async () => {})).rejects.toThrow(/dentro de la transacción/);
    expect(await laUnica()).toEqual(agotada);
  });

  it("REQ-PLA-004: pedir una que no existe da 404", async () => {
    const error = await pedir("agt_nada").catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ErrorDeDominio);
    expect(error).toMatchObject({ estado: 404 });
  });

  it("REQ-PLA-004: si el trabajo del reenvío desaparece de pg-boss, vuelve a quedar agotada", async () => {
    const despachador = crear();
    const { agotada } = await internaAgotada(despachador);
    await pedir(agotada.id);
    await despachador.atenderReenvios();
    await base.pool.query("delete from pgboss.job");
    await despachador.registrarAgotadas();
    expect(await laUnica()).toMatchObject({ situacion: "agotada", codigo: "TRABAJO_PERDIDO", intentos: 1 });
    expect((await pedir(agotada.id)).resultado).toBe("pedida");
  });
});

describe("reenviar una entrega externa", () => {
  it("REQ-PLA-004: con la marca de producción sale una vez, con el mismo x-crm-entrega, y se cierra", async () => {
    await marcar("produccion");
    const despachador = crear();
    const { agotada } = await externaAgotada(despachador);
    await pedir(agotada.id);
    expect(await despachador.atenderReenvios()).toBe(1);
    expect(await trabajosVivos(COLA_WEBHOOKS)).toEqual([{ entregaId: agotada.entregaId, intentosPrevios: 1 }]);
    expect(await despachador.registrarAgotadas()).toBe(0);

    expect(await correrWebhooks(despachador)).toEqual(["entregada"]);
    expect(receptor.recibidos.map((r) => r.headers["x-crm-entrega"])).toEqual([agotada.entregaId]);
    await despachador.atenderReenvios();
    expect(await laUnica()).toMatchObject({ situacion: "recibida", pendiente: false });
  });

  it("REQ-PLA-004: si vuelve a fallar vuelve a quedar agotada, con todos sus intentos", async () => {
    await marcar("produccion");
    const despachador = crear();
    const { agotada } = await externaAgotada(despachador);
    await pedir(agotada.id);
    await despachador.atenderReenvios();
    receptor.responder(404);
    expect(await correrWebhooks(despachador)).toEqual(["fallida"]);
    expect(await despachador.registrarAgotadas()).toBe(1);
    expect(await laUnica()).toMatchObject({
      situacion: "agotada",
      intentos: 2,
      codigo: "HTTP 404",
      primeraVez: agotada.primeraVez,
    });
  });

  it("REQ-PLA-004: sin la marca de producción no sale: espera, sin duplicar su trabajo, y sale cuando la marca lo dice", async () => {
    const despachador = crear();
    const { agotada } = await externaAgotada(despachador);
    await pedir(agotada.id);
    await despachador.atenderReenvios();
    expect(await correrWebhooks(despachador)).toEqual(["retenida"]);
    expect(receptor.recibidos).toEqual([]);
    expect(await despachador.registrarAgotadas()).toBe(0);
    expect((await laUnica()).situacion).toBe("reenviada");

    await marcar("produccion");
    expect(await despachador.reencolarRetenidas()).toBe(1);
    expect(await correrWebhooks(despachador)).toEqual(["entregada"]);
    expect(receptor.recibidos).toHaveLength(1);
  });

  it("REQ-PLA-004: con la suscripción pausada no sale: espera a que se reactive", async () => {
    await marcar("produccion");
    const despachador = crear();
    const { agotada } = await externaAgotada(despachador);
    await cambiarActividad(base.db, suscripcionId, false);
    await pedir(agotada.id);
    await despachador.atenderReenvios();
    expect(await correrWebhooks(despachador)).toEqual(["retenida"]);
    expect(await despachador.reencolarRetenidas()).toBe(0);
    expect(receptor.recibidos).toEqual([]);

    await cambiarActividad(base.db, suscripcionId, true);
    expect(await despachador.reencolarRetenidas()).toBe(1);
    expect(await correrWebhooks(despachador)).toEqual(["entregada"]);
    expect(receptor.recibidos).toHaveLength(1);
  });

  it("REQ-PLA-004: en una base de pruebas, o si el evento no es externo, no sale nunca y se cierra como no realizada", async () => {
    await marcar("pruebas");
    const { id: eventoId } = await publicarComoApp();
    await base.pool.query("update eventos.outbox set despachado_en = now()");
    await base.pool.query(
      `insert into eventos.entregas (id, suscripcion_id, evento_id, estado, intentos) values ('ent_vieja', $1, $2, 'fallida', 9)`,
      [suscripcionId, eventoId],
    );
    const { id: externo } = await publicarComoApp(EXTERNO);
    await base.pool.query(
      `insert into eventos.entregas (id, suscripcion_id, evento_id, estado, intentos) values ('ent_externa', $1, $2, 'fallida', 9)`,
      [suscripcionId, externo],
    );
    const despachador = crear();
    expect(await despachador.registrarAgotadas()).toBe(2);
    for (const { id } of await listar()) await pedir(id);
    expect(await despachador.atenderReenvios()).toBe(2);
    expect(await correrWebhooks(despachador)).toEqual(["no_realizada", "no_realizada"]);
    expect(receptor.recibidos).toEqual([]);
    await despachador.atenderReenvios();
    expect(await listar()).toEqual([]);
    const cerradas = await listar({ conLasCerradas: true });
    expect(cerradas.map((a) => a.situacion)).toEqual(["no_realizada", "no_realizada"]);
    expect((await pedir(cerradas[0]?.id ?? "")).resultado).toBe("no-realizada");
  });
});

describe("lo que lee quien opera", () => {
  it("REQ-PLA-004: listar pagina sin repetir ni saltear, filtra por suscriptor, y el resumen junta las de cada uno", async () => {
    const despachador = crear({
      suscriptores: ["red.baja", "ambiente.incidentes"].map((nombre) => ({
        nombre,
        tipos: [INTERNO.tipo],
        manejar: async () => {},
      })),
    });
    const eventos: string[] = [];
    for (let i = 0; i < 3; i++) eventos.push((await publicarComoApp()).id);
    await despachador.despacharOutbox();
    await agotarTrabajos(COLA_INTERNA);
    await despachador.registrarAgotadas();
    // Seis filas de solo dos momentos, a microsegundos: una fecha de JavaScript no las distingue.
    await base.pool.query(`update eventos.entregas_agotadas set primera_vez_en = '2026-12-01T10:00:00.000001Z';
      update eventos.entregas_agotadas set primera_vez_en = '2026-12-01T10:00:00.000002Z', codigo = 'RangeError'
       where evento_id = '${eventos[2]}'`);

    const paginas: string[] = [];
    let despuesDe: string | undefined;
    for (;;) {
      const pagina = await listar({ limite: 2, ...(despuesDe ? { despuesDe } : {}) });
      if (!pagina.length) break;
      paginas.push(...pagina.map((a) => a.id));
      despuesDe = pagina.at(-1)?.id;
    }
    const todas = await listar();
    expect(todas).toHaveLength(6);
    expect(paginas).toEqual(todas.map((a) => a.id));
    expect(todas.slice(4).map((a) => a.eventoId)).toEqual([eventos[2], eventos[2]]);
    expect((await listar({ suscriptor: SUSCRIPTOR })).map((a) => a.suscriptor)).toEqual(Array(3).fill(SUSCRIPTOR));
    for (const limite of [0, 501, 1.5]) await expect(listar({ limite })).rejects.toThrow(RangeError);

    const fila = {
      clase: "interna",
      cantidad: 3,
      desde: new Date("2026-12-01T10:00:00.000Z"),
      tipos: [INTERNO.tipo],
      codigos: ["RangeError", "TypeError"],
    };
    const esperado = [
      { suscriptor: "ambiente.incidentes", ...fila },
      { suscriptor: SUSCRIPTOR, ...fila },
    ];
    // Lo leen los dos: la API y el worker, que da el aviso (T1-657).
    expect(await pendientesPorSuscriptor(base.dbApp)).toEqual(esperado);
    expect(await pendientesPorSuscriptor(crearDb<TablasDeEventos>(poolWorker))).toEqual(esperado);

    for (const eventoId of eventos) await despachador.procesarInterno({ suscriptor: SUSCRIPTOR, eventoId });
    await despachador.atenderReenvios();
    expect(await pendientesPorSuscriptor(base.dbApp)).toEqual(esperado.slice(0, 1));
  });
});

describe("lo que controla la base", () => {
  it("REQ-PLA-004: mientras la entrega está pendiente no se borran ella ni su evento, tampoco con la dueña", async () => {
    const despachador = crear();
    const { evento, agotada } = await internaAgotada(despachador);
    const borrarEvento = () => base.pool.query("delete from eventos.outbox where id = $1", [evento.id]);
    const borrarFila = () => base.pool.query("delete from eventos.entregas_agotadas where id = $1", [agotada.id]);
    await expect(borrarEvento()).rejects.toMatchObject({
      code: "23503",
      constraint: expect.stringContaining("evento_id"),
    });
    await expect(borrarFila()).rejects.toThrow("sigue pendiente");
    await pedir(agotada.id);
    await expect(borrarFila()).rejects.toThrow("sigue pendiente");
    await despachador.atenderReenvios();
    await expect(borrarFila()).rejects.toThrow("sigue pendiente");

    // Recibida, una limpieza puede sacarla con lo demás del evento.
    await correrInternos(despachador);
    await despachador.atenderReenvios();
    await borrarFila();
    await base.pool.query("delete from eventos.recepciones where evento_id = $1", [evento.id]);
    expect((await borrarEvento()).rowCount).toBe(1);
  });

  it("REQ-PLA-004: con SQL directo, crm_app tampoco puede volver a pedir una reenviada ni una cerrada", async () => {
    const despachador = crear();
    const { agotada } = await internaAgotada(despachador);
    const pedirDirecto = () => base.poolApp.query("update eventos.entregas_agotadas set reenvio_pedido_en = now()");
    await pedir(agotada.id);
    await despachador.atenderReenvios();
    await expect(pedirDirecto()).rejects.toMatchObject({ code: "23514", constraint: "una_sola_situacion" });
    await correrInternos(despachador);
    await despachador.atenderReenvios();
    await expect(pedirDirecto()).rejects.toMatchObject({ code: "23514", constraint: "una_sola_situacion" });
  });

  it("REQ-PLA-003: la columna del código no acepta un mensaje", async () => {
    const { id } = await publicarComoApp();
    const insertar = (codigo: string) =>
      base.pool.query(
        `insert into eventos.entregas_agotadas (id, suscriptor, evento_id, tipo, intentos, codigo, primera_vez_en, ultima_vez_en)
         values ('agt_1', 'a.b', $1, 'a.b', 1, $2, now(), now())`,
        [id, codigo],
      );
    for (const mensaje of [PERSONA, `texto: "x"`, "a\nb", "", "x".repeat(181)]) {
      await expect(insertar(mensaje)).rejects.toMatchObject({ code: "23514" });
    }
  });

  it("REQ-PLA-004: la migración vale con datos cargados, no reescribe ninguna fila, y las fallidas de antes quedan a la vista", async () => {
    const anterior = await mkdtemp(path.join(tmpdir(), "crm-eventos-"));
    const vieja = await crearBaseDePrueba<TablasDeEventos>();
    const pool = crearPool({ url: vieja.urlWorker, max: 3 });
    try {
      for (const archivo of (await readdir(carpeta)).filter((a) => a < "0008")) {
        await copyFile(path.join(carpeta, archivo), path.join(anterior, archivo));
      }
      await vieja.migrar([{ esquema: "eventos", carpeta: anterior }]);
      await vieja.pool.query(
        `insert into eventos.suscripciones (id, nombre, url, secreto, tipos) values ('sus', 'n', 'https://x', 'k', '{*}');
         insert into eventos.outbox (id, tipo, version, ocurrido, datos, despachado_en, externo)
           values ('evt_1', 'a.b', 1, now(), '{}', now(), true), ('evt_2', 'a.b', 1, now(), '{}', now(), true);
         insert into eventos.recepciones (suscriptor, evento_id) values ('x.y', 'evt_1');
         insert into eventos.entregas (id, suscripcion_id, evento_id, estado, intentos, ultimo_codigo, actualizada_en)
           values ('ent_1', 'sus', 'evt_1', 'fallida', 8, 503, '2026-01-02T03:04:05Z'),
                  ('ent_2', 'sus', 'evt_2', 'entregada', 1, 200, now())`,
      );
      // xmin y ctid cambian si una fila se reescribe.
      const filas = async () => {
        const todas = [];
        for (const tabla of ["outbox", "recepciones", "entregas", "suscripciones"]) {
          const { rows } = await vieja.pool.query(`select xmin, ctid, t.* from eventos.${tabla} t order by ctid`);
          todas.push(rows);
        }
        return todas;
      };
      const antes = await filas();
      await vieja.migrar([{ esquema: "eventos", carpeta }]);
      expect(await filas()).toEqual(antes);

      const despachador = crear({ db: crearDb<TablasDeEventos>(pool) });
      expect(await despachador.registrarAgotadas()).toBe(1);
      expect(await listarAgotadas(vieja.dbApp)).toMatchObject([
        { entregaId: "ent_1", intentos: 8, codigo: "HTTP 503", ultimaVez: new Date("2026-01-02T03:04:05Z") },
      ]);
    } finally {
      await pool.end();
      await vieja.cerrar();
      await rm(anterior, { recursive: true, force: true });
    }
  }, 60_000);
});

describe("sin nada agotado", () => {
  it("REQ-PLA-004: las entregas que andan bien no dejan rastro ni avisos", async () => {
    iniciado = crear({ maxIntentos: 3 });
    await iniciado.iniciar({ cadaMs: 50, sondeoSegundos: 0.5, revisionMs: 50 });
    const interno = await publicarComoApp();
    await publicarComoApp(EXTERNO);
    await vi.waitFor(
      async () => {
        expect(await efectosDe(interno.id)).toBe(1);
        expect(receptor.recibidos).toHaveLength(1);
        expect(await trabajosVivos(COLA_WEBHOOKS)).toEqual([]);
      },
      { timeout: 30_000, interval: 50 },
    );
    expect(await iniciado.registrarAgotadas()).toBe(0);
    expect(await listar({ conLasCerradas: true })).toEqual([]);
    expect(avisos).toEqual([]);
  });
});
