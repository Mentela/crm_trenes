// La revisión de las entregas agotadas con cortes, demoras y volumen (T1-679; REQ-PLA-004; ADR 0003): un envío externo no
// sale dos veces, nada se pierde al arrancar, y ni el arranque ni el cierre se demoran de más. Con PostgreSQL y pg-boss
// reales y los roles de producción (ADR 0018). Lo que hace en condiciones normales está en agotadas.test.ts.
import { type ChildProcess, spawn } from "node:child_process";
import { once } from "node:events";
import { createServer, type IncomingHttpHeaders, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import path from "node:path";
import { crearDb, crearPool, enTransaccion } from "@crm/db";
import { type BaseDePrueba, crearBaseDePrueba } from "@crm/db/pruebas";
import { PgBoss } from "pg-boss";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { type EntregaAgotada, listarAgotadas, pedirReenvio } from "./agotadas.ts";
import { eventoExterno } from "./definicion.ts";
import {
  COLA_INTERNA,
  COLA_WEBHOOKS,
  crearDespachador,
  type Despachador,
  type OpcionesDeDespachador,
  type TrabajoDeWebhook,
} from "./despachador.ts";
import { AvisoDelDespachador } from "./fallas.ts";
import { desarrollo } from "./pruebas.test-utils.ts";
import { publicar } from "./publicar.ts";
import { crearSuscripcion } from "./suscripciones.ts";
import type { TablasDeEventos } from "./tablas.ts";

const EXTERNO = eventoExterno({ tipo: "sucesos.suceso-presentado", version: 1, motivo: "Evento de prueba" });
const INTERNO = { tipo: "sucesos.suceso-registrado", version: 1 } as const;
const SUSCRIPTOR = "red.baja";
type Pool = ReturnType<typeof crearPool>;

/** Un receptor que cuenta lo que le llega. Con `retener`, contesta recién cuando el test lo dice. */
async function crearReceptorConEspera() {
  const recibidos: IncomingHttpHeaders[] = [];
  const esperando: ServerResponse[] = [];
  const estado = { retener: false, codigo: 200 };
  const contestar = (respuesta: ServerResponse, codigo: number) => {
    respuesta.statusCode = codigo;
    respuesta.end("ok");
  };
  const servidor = createServer((pedido, respuesta) => {
    pedido.resume();
    pedido.on("end", () => {
      recibidos.push(pedido.headers);
      if (estado.retener) esperando.push(respuesta);
      else contestar(respuesta, estado.codigo);
    });
  });
  servidor.listen(0, "127.0.0.1");
  await once(servidor, "listening");
  return {
    url: `http://127.0.0.1:${(servidor.address() as AddressInfo).port}/webhooks/crm`,
    recibidos,
    estado,
    /** Contesta a todos los que esperan. */
    soltar(codigo: number) {
      for (const respuesta of esperando.splice(0)) contestar(respuesta, codigo);
    },
    async cerrar() {
      servidor.closeAllConnections();
      servidor.close();
      await once(servidor, "close");
    },
  };
}

let base: BaseDePrueba<TablasDeEventos>;
let poolWorker: Pool;
let boss: PgBoss;
let receptor: Awaited<ReturnType<typeof crearReceptorConEspera>>;
let iniciados: Despachador[] = [];
let procesos: ChildProcess[] = [];
let avisos: unknown[] = [];

beforeAll(async () => {
  base = await crearBaseDePrueba<TablasDeEventos>();
  await base.migrar([{ esquema: "eventos", carpeta: path.resolve(import.meta.dirname, "../db/migraciones") }]);
  // Un reenvío externo sale solo con la marca de producción.
  await base.pool.query(`create schema datos_de_prueba;
    create table datos_de_prueba.marca (entorno text not null);
    grant usage on schema datos_de_prueba to crm_app;
    grant select on table datos_de_prueba.marca to crm_app;
    insert into datos_de_prueba.marca values ('produccion')`);
  poolWorker = crearPool({ url: base.urlWorker, max: 10 });
  boss = new PgBoss({ connectionString: base.urlWorker, max: 4, migrate: false, schedule: false, supervise: false });
  boss.on("error", () => {});
  await boss.start();
  receptor = await crearReceptorConEspera();
  await crearSuscripcion(
    base.db,
    { nombre: "Sistema externo", url: receptor.url, tipos: [EXTERNO.tipo] },
    { permitirHttp: true },
  );
}, 60_000);

beforeEach(async () => {
  avisos = [];
  receptor.recibidos.length = 0;
  Object.assign(receptor.estado, { retener: false, codigo: 200 });
  await base.pool.query("update pgboss.queue set maintain_on = null, monitor_on = null");
});

afterEach(async () => {
  receptor.soltar(500);
  for (const proceso of procesos) await matar(proceso);
  procesos = [];
  await Promise.all(iniciados.map((d) => d.detener()));
  iniciados = [];
  await base.pool.query(`delete from pgboss.job;
    truncate eventos.entregas, eventos.recepciones, eventos.outbox cascade`);
});

afterAll(async () => {
  await boss?.stop({ graceful: false, close: true });
  await receptor?.cerrar();
  await poolWorker?.end();
  await base?.cerrar();
});

const crear = (opciones: Partial<OpcionesDeDespachador<TablasDeEventos>> = {}) =>
  crearDespachador<TablasDeEventos>({
    ...desarrollo,
    db: crearDb<TablasDeEventos>(poolWorker),
    boss,
    maxIntentos: 1,
    esperaBaseSegundos: 1,
    alFallar: (error) => avisos.push(error),
    suscriptores: [{ nombre: SUSCRIPTOR, tipos: [INTERNO.tipo], manejar: async () => {} }],
    ...opciones,
  });

async function iniciar(opciones: Parameters<Despachador["iniciar"]>[0], despachador = crear()) {
  iniciados.push(despachador);
  await despachador.iniciar(opciones);
  return despachador;
}

const publicarComoApp = (definicion: { tipo: string; version: number }) =>
  enTransaccion(base.dbApp, (trx) => publicar(trx, { ...definicion, datos: {} }));

const listar = () => listarAgotadas(base.dbApp, { conLasCerradas: true });

async function laUnica(): Promise<EntregaAgotada> {
  const todas = await listar();
  expect(todas).toHaveLength(1);
  return todas[0] as EntregaAgotada;
}

const pedir = (id: string) => enTransaccion(base.dbApp, (trx) => pedirReenvio(trx, id, async () => {}));

/** Una persona que pide el reenvío de todo lo que ve agotado. */
async function pedirTodas() {
  for (const { id, situacion } of await listar()) if (situacion === "agotada") await pedir(id);
}

const estadosDe = async (cola: string) =>
  (
    await base.pool.query<{ state: string }>(
      "select state::text from pgboss.job where name = $1 and state <> 'completed' order by created_on, id",
      [cola],
    )
  ).rows.map((f) => f.state);

const estadoDeLaEntrega = async () => (await base.pool.query("select estado from eventos.entregas")).rows[0]?.estado;

/** Toma los trabajos externos que esperan y los corre, como el worker. */
async function correrWebhooks(despachador: Despachador) {
  const trabajos = await boss.fetch<TrabajoDeWebhook>(COLA_WEBHOOKS, { batchSize: 50 });
  const estados = [];
  for (const { id, data } of trabajos) {
    estados.push((await despachador.entregar(data.entregaId, data.intentosPrevios)).estado);
    await boss.complete(COLA_WEBHOOKS, id);
  }
  return estados;
}

/** Falla del todo los trabajos que esperan, sin correrlos. */
const agotarTrabajos = (cola: string) =>
  base.pool.query(
    "update pgboss.job set state = 'failed', completed_on = now(), retry_count = retry_limit where name = $1 and state = 'created'",
    [cola],
  );

async function internaAgotada(despachador: Despachador) {
  const evento = await publicarComoApp(INTERNO);
  await despachador.despacharOutbox();
  await agotarTrabajos(COLA_INTERNA);
  return evento.id;
}

/** Una entrega externa que quedó `fallida`, se registró, se pidió reenviar y espera en la cola. */
async function externaReenviada(despachador: Despachador) {
  await publicarComoApp(EXTERNO);
  await despachador.despacharOutbox();
  receptor.estado.codigo = 404;
  expect(await correrWebhooks(despachador)).toEqual(["fallida"]);
  expect(await despachador.registrarAgotadas()).toBe(1);
  const agotada = await laUnica();
  await pedir(agotada.id);
  expect(await despachador.atenderReenvios()).toBe(1);
  receptor.recibidos.length = 0;
  receptor.estado.codigo = 200;
  return agotada;
}

const esperarA = (comprobar: () => Promise<void> | void, timeout = 60_000) =>
  vi.waitFor(comprobar, { timeout, interval: 20 });

/** Los trabajos que tenía un worker cortado vencen, como a los quince minutos, y ya les toca el reintento. */
async function vencerLosCortados() {
  await base.pool.query(`update pgboss.job set started_on = now() - interval '1 day' where state = 'active';
    update pgboss.queue set maintain_on = null, monitor_on = null, monitor_claim_on = null`);
  await boss.supervise();
  await base.pool.query("update pgboss.job set start_after = now() where state = 'retry'");
}

/**
 * Un worker en su propio proceso, para matarlo de verdad en el medio de una entrega. Solo atiende las colas. Su log no
 * importa: el test mira la base y el receptor.
 */
const WORKER = `
  import { crearDb, crearPool } from "@crm/db";
  import { PgBoss } from "pg-boss";
  import { crearDespachador } from "./src/despachador.ts";
  const boss = new PgBoss({ connectionString: process.env.DATABASE_URL, max: 2, migrate: false, schedule: false, supervise: false });
  boss.on("error", () => {});
  await boss.start();
  await crearDespachador({
    permitirHttp: true,
    permitirRedPrivada: true,
    db: crearDb(crearPool({ max: 4 })),
    boss,
    maxIntentos: 1,
    alFallar: () => {},
  }).iniciar({ cadaMs: 60_000, sondeoSegundos: 0.5 });`;

function arrancarProceso() {
  const proceso = spawn(process.execPath, ["--input-type=module", "-e", WORKER], {
    // Desde acá se encuentran las dependencias del paquete.
    cwd: path.resolve(import.meta.dirname, ".."),
    env: { ...process.env, DATABASE_URL: base.urlWorker, NODE_ENV: "test" },
    stdio: ["ignore", "ignore", "inherit"],
  });
  procesos.push(proceso);
  return proceso;
}

async function matar(proceso: ChildProcess) {
  if (proceso.exitCode !== null || proceso.signalCode !== null) return;
  const termino = once(proceso, "exit");
  proceso.kill("SIGKILL");
  await termino;
}

/** Otra sesión corre `sentencia` y no suelta lo que tomó. `esperan`: las sesiones que esperan por ella. */
async function bloquear(sentencia: string) {
  const otra = await base.pool.connect();
  const { pid } = (await otra.query("select pg_backend_pid() as pid")).rows[0];
  await otra.query(`begin; ${sentencia}`);
  let suelta = false;
  return {
    // Desde otra conexión: dentro de una transacción, `pg_stat_activity` es la foto de la primera lectura.
    esperan: async (): Promise<number[]> => {
      const { rows } = await base.pool.query(
        "select pid from pg_stat_activity where datname = current_database() and $1 = any(pg_blocking_pids(pid))",
        [pid],
      );
      return rows.map((f) => f.pid);
    },
    async soltar() {
      if (suelta) return;
      suelta = true;
      await otra.query("rollback");
      otra.release();
    },
  };
}

const TOMAR_EL_CANDADO = "select pg_advisory_xact_lock(hashtextextended('eventos.entregas_agotadas', 0))";
const TABLA_BLOQUEADA = "lock table eventos.entregas_agotadas in access exclusive mode";
const delDespachador = () => avisos.filter((a) => a instanceof AvisoDelDespachador).map((a) => a.message);
const dormir = (ms: number) => new Promise((listo) => setTimeout(listo, ms));

describe("un envío externo no sale dos veces", () => {
  /**
   * Un worker en otro proceso toma el reenvío, el receptor le contesta que no, guarda la entrega `fallida` y se muere antes de
   * que pg-boss dé el trabajo por terminado.
   */
  async function cortarEntreLaFallidaYElTrabajo() {
    receptor.estado.retener = true;
    const proceso = arrancarProceso();
    await esperarA(() => expect(receptor.recibidos).toHaveLength(1));
    const cierre = await bloquear("select from pgboss.job where state = 'active' for update");
    try {
      receptor.estado.retener = false;
      receptor.soltar(404);
      await esperarA(async () => expect(await estadoDeLaEntrega()).toBe("fallida"));
      let trabados: number[] = [];
      await esperarA(async () => {
        trabados = await cierre.esperan();
        expect(trabados).toHaveLength(1);
      });
      await matar(proceso);
      // PostgreSQL no nota que el cliente se fue hasta terminar la consulta: sin esto la terminaría igual.
      await base.pool.query("select pg_terminate_backend(pid) from unnest($1::int[]) pid", [trabados]);
      await esperarA(async () => expect(await cierre.esperan()).toEqual([]));
    } finally {
      await cierre.soltar();
    }
    expect(await estadosDe(COLA_WEBHOOKS)).toEqual(["active"]);
    receptor.recibidos.length = 0;
  }

  it("REQ-PLA-004: si el worker se corta entre guardar la fallida y cerrar su trabajo, el reenvío siguiente llega una sola vez con dos workers", async () => {
    const despachador = crear();
    await externaReenviada(despachador);
    await cortarEntreLaFallidaYElTrabajo();

    // Una persona la pide apenas la ve, y el trabajo cortado vuelve a la cola.
    await despachador.registrarAgotadas();
    await pedirTodas();
    await despachador.atenderReenvios();
    await vencerLosCortados();

    receptor.estado.retener = true;
    const rapido = { cadaMs: 50, sondeoSegundos: 0.5, revisionMs: 50 };
    await Promise.all([iniciar(rapido), iniciar(rapido)]);
    await esperarA(async () => {
      await pedirTodas();
      expect(receptor.recibidos.length).toBeGreaterThan(0);
    });
    // Si hubiera otro trabajo, el segundo worker lo tomaría mientras el primero espera la respuesta.
    await dormir(3000);
    expect(receptor.recibidos).toHaveLength(1);
    receptor.estado.retener = false;
    receptor.soltar(200);
    await esperarA(async () => expect((await laUnica()).situacion).toBe("recibida"));
    expect(receptor.recibidos).toHaveLength(1);
  }, 120_000);

  it("REQ-PLA-004: la fallida no se registra mientras su trabajo está activo o espera un reintento, y se registra cuando termina", async () => {
    const despachador = crear();
    await externaReenviada(despachador);
    await cortarEntreLaFallidaYElTrabajo();
    expect(await despachador.registrarAgotadas()).toBe(0);
    expect((await laUnica()).situacion).toBe("reenviada");

    await vencerLosCortados();
    expect(await estadosDe(COLA_WEBHOOKS)).toEqual(["retry"]);
    expect(await despachador.registrarAgotadas()).toBe(0);

    // El reintento encuentra la entrega `fallida` y termina sin enviar.
    expect(await correrWebhooks(despachador)).toEqual(["fallida"]);
    expect(receptor.recibidos).toEqual([]);
    expect(await despachador.registrarAgotadas()).toBe(1);
    expect(await laUnica()).toMatchObject({ situacion: "agotada", codigo: "HTTP 404" });
  }, 120_000);

  it("REQ-PLA-004: el pedido de una que todavía tiene un trabajo vivo espera, sin crear otro ni frenar a los demás", async () => {
    const despachador = crear({ lote: 1 });
    await externaReenviada(despachador);
    receptor.estado.codigo = 404;
    expect(await correrWebhooks(despachador)).toEqual(["fallida"]);
    await despachador.registrarAgotadas();
    const externa = await laUnica();
    // Ya registrada, su trabajo vuelve a estar vivo: así quedaba antes de T1-679.
    const { entregaId } = externa;
    const vivo = await boss.send(COLA_WEBHOOKS, { entregaId, intentosPrevios: 1 });
    await pedir(externa.id);
    // Con un lote de uno, la que espera no le saca el lugar a la siguiente.
    await internaAgotada(despachador);
    await despachador.registrarAgotadas();
    await pedirTodas();

    expect(await despachador.atenderReenvios()).toBe(1);
    expect(await estadosDe(COLA_WEBHOOKS)).toEqual(["created"]);
    expect(await despachador.atenderReenvios()).toBe(0);
    const situacion = async () => (await listar()).find((a) => a.id === externa.id)?.situacion;
    expect(await situacion()).toBe("pedida");

    await boss.cancel(COLA_WEBHOOKS, String(vivo));
    await base.pool.query("delete from pgboss.job where state = 'cancelled'");
    expect(await despachador.atenderReenvios()).toBe(1);
    expect(await estadosDe(COLA_WEBHOOKS)).toEqual(["created"]);
    expect(await situacion()).toBe("reenviada");
  });

  // Lo que no se puede evitar desde acá: la garantía es «al menos una vez» (SPEC.md).
  it("REQ-PLA-004: si el worker se corta con el envío ya recibido y sin el acuse, se repite, y el receptor lo reconoce por x-crm-entrega", async () => {
    const despachador = crear();
    await publicarComoApp(EXTERNO);
    await despachador.despacharOutbox();
    receptor.estado.retener = true;
    const proceso = arrancarProceso();
    await esperarA(() => expect(receptor.recibidos).toHaveLength(1));
    await matar(proceso);
    receptor.estado.retener = false;
    await vencerLosCortados();

    expect(await correrWebhooks(despachador)).toEqual(["entregada"]);
    expect(receptor.recibidos).toHaveLength(2);
    const [primero, segundo] = receptor.recibidos;
    expect(primero?.["x-crm-entrega"]).toMatch(/^ent_/);
    for (const dato of ["x-crm-entrega", "x-crm-evento-id"]) expect(segundo?.[dato]).toBe(primero?.[dato]);
  }, 120_000);
});

describe("nada se pierde ni se demora al arrancar", () => {
  it("REQ-PLA-004: la limpieza de pg-boss se aplaza antes de la primera revisión, y le vuelve a tocar cuando termina", async () => {
    const evento = await internaAgotada(crear());
    await base.pool.query("update pgboss.job set completed_on = completed_on - interval '8 days'");
    // La base está tan lenta que la revisión no terminó cuando pasa el mantenimiento de pg-boss.
    const tabla = await bloquear(TABLA_BLOQUEADA);
    let arranque: Promise<unknown> | undefined;
    try {
      arranque = iniciar({ cadaMs: 60_000 });
      await esperarA(async () => expect((await tabla.esperan()).length).toBeGreaterThan(0));
      await boss.supervise();
      expect(await estadosDe(COLA_INTERNA)).toEqual(["failed"]);
    } finally {
      await tabla.soltar();
      await arranque;
    }
    expect((await listar()).map((a) => a.eventoId)).toEqual([evento]);

    // Registrada, pg-boss la borra en su pasada siguiente: si esperara un día, un worker que se reinicia todos los días no
    // limpiaría nunca.
    await boss.supervise();
    expect(await estadosDe(COLA_INTERNA)).toEqual([]);
  }, 60_000);

  it("REQ-PLA-004: con una tabla bloqueada después de otra, el arranque espera diez segundos en total, y avisa", async () => {
    await internaAgotada(crear());
    const primera = await bloquear(TABLA_BLOQUEADA);
    // La mira la revisión después de la primera.
    const segunda = await bloquear("lock table eventos.outbox in access exclusive mode");
    const reloj = setTimeout(() => void primera.soltar(), 9000);
    try {
      const desde = performance.now();
      await iniciar({ cadaMs: 60_000 });
      // Con diez segundos por consulta serían diecinueve: el margen es para una máquina cargada.
      expect(performance.now() - desde).toBeLessThan(16_000);
      expect(delDespachador()).toEqual([expect.stringMatching(/arranca sin terminar de registrar/)]);
    } finally {
      clearTimeout(reloj);
      await primera.soltar();
      await segunda.soltar();
    }
  }, 60_000);
});

describe("con el worker andando", () => {
  it("REQ-PLA-004: con la tabla bloqueada, la revisión y el reenvío se cortan solos y detener termina", async () => {
    const despachador = await iniciar({ cadaMs: 50, revisionMs: 50 });
    const tabla = await bloquear(TABLA_BLOQUEADA);
    let limite: ReturnType<typeof setTimeout> | undefined;
    try {
      await esperarA(async () => expect((await tabla.esperan()).length).toBe(2));
      // Lo que espera el worker al apagarse (`apagadoMaxMs`).
      const plazo = new Promise<string>((listo) => {
        limite = setTimeout(() => listo("sigue esperando"), 30_000);
      });
      expect(await Promise.race([despachador.detener().then(() => "terminó"), plazo])).toBe("terminó");
    } finally {
      clearTimeout(limite);
      await tabla.soltar();
    }
  }, 90_000);

  it("REQ-PLA-004: con una tabla bloqueada después de otra, una pasada de reenvíos dura diez segundos en total", async () => {
    const despachador = crear();
    await internaAgotada(despachador);
    await despachador.registrarAgotadas();
    // La mira la primera transacción de la pasada, para saber si hay alguna.
    const primera = await bloquear(TABLA_BLOQUEADA);
    // Y esta la mira la segunda.
    const segunda = await bloquear("lock table eventos.entregas in access exclusive mode");
    const reloj = setTimeout(() => void primera.soltar(), 8000);
    try {
      const desde = performance.now();
      await expect(despachador.atenderReenvios()).rejects.toThrow(/statement timeout/);
      const tardo = performance.now() - desde;
      // Llegó a la segunda. Con diez segundos por transacción serían dieciocho.
      expect(tardo).toBeGreaterThan(8000);
      expect(tardo).toBeLessThan(15_000);
    } finally {
      clearTimeout(reloj);
      await primera.soltar();
      await segunda.soltar();
    }
  }, 60_000);

  it("REQ-PLA-004: si otro proceso no suelta el candado avisa una sola vez, y otra si vuelve a pasar", async () => {
    const manejar = () => Promise.reject(new TypeError("no"));
    const queFalla = crear({ maxIntentos: 0, suscriptores: [{ nombre: SUSCRIPTOR, tipos: [INTERNO.tipo], manejar }] });
    await iniciar({ cadaMs: 50, sondeoSegundos: 0.5, revisionMs: 50, avisoDelCandadoMs: 500 }, queFalla);
    for (const veces of [1, 2]) {
      const candado = await bloquear(TOMAR_EL_CANDADO);
      try {
        await esperarA(() => expect(delDespachador()).toHaveLength(veces));
        // Treinta pasadas más.
        await dormir(1500);
        expect(delDespachador()).toHaveLength(veces);
        expect(delDespachador().at(-1)).toMatch(/tomado el candado/);
      } finally {
        await candado.soltar();
      }
      // Lo que se agotó mientras tanto se registra: desde acá el candado está libre otra vez.
      const { id } = await publicarComoApp(INTERNO);
      await esperarA(async () => expect((await listar()).map((a) => a.eventoId)).toContain(id));
    }
    expect(delDespachador()).toHaveLength(2);
  }, 60_000);

  it("REQ-PLA-004: con muchos trabajos terminados y las estadísticas viejas, la revisión no los lee", async () => {
    // Una sola conexión: es la que cuenta lo que leyó.
    const pool = crearPool({ url: base.urlWorker, max: 1 });
    const despachador = crear({ db: crearDb<TablasDeEventos>(pool), lote: 500 });
    await despachador.despacharOutbox();
    const { rows } = await base.pool.query("select id from eventos.suscripciones");
    // Las estadísticas de una base vacía: es lo que hay después de una carga, hasta que pasa el autovacuum.
    const tablas = ["pgboss.job_common", "eventos.outbox", "eventos.entregas", "eventos.entregas_agotadas"];
    for (const tabla of tablas) {
      await base.pool.query(`alter table ${tabla} set (autovacuum_enabled = false)`);
      await base.pool.query(`vacuum analyze ${tabla}`);
    }
    const [terminados, fallidos, vivos] = [50_000, 1000, 1000];
    const total = terminados + fallidos + vivos;
    const estado = `(case when g <= ${terminados} then 'completed' when g <= ${terminados + fallidos} then 'failed' else 'created' end)::pgboss.job_state`;
    try {
      await base.pool.query(`
        insert into eventos.outbox (id, tipo, version, ocurrido, datos, despachado_en, externo)
          select 'evt_' || g, 'a.b', 1, now(), '{}', now(), true from generate_series(1, ${total}) g;
        insert into eventos.entregas (id, suscripcion_id, evento_id, estado, intentos)
          select 'ent_' || g, '${rows[0].id}', 'evt_' || g, 'fallida', 1 from generate_series(${terminados + 1}, ${total}) g;
        insert into pgboss.job (name, data, state, completed_on, policy)
          select '${COLA_INTERNA}', jsonb_build_object('suscriptor', '${SUSCRIPTOR}', 'eventoId', 'evt_' || g), ${estado}, now(), 'standard'
            from generate_series(1, ${total}) g;
        insert into pgboss.job (name, data, state, completed_on, policy)
          select '${COLA_WEBHOOKS}', jsonb_build_object('entregaId', 'ent_' || g), ${estado}, now(), 'standard'
            from generate_series(1, ${total}) g;
        insert into eventos.entregas_agotadas (id, suscriptor, evento_id, tipo, intentos, codigo, primera_vez_en, ultima_vez_en, reenviada_en)
          select 'agt_' || g, '${SUSCRIPTOR}', 'evt_' || g, 'a.b', 1, 'X', now(), now(), now()
            from generate_series(${terminados + 1}, ${total}) g`);
      const leidas = async () => {
        await pool.query("select pg_stat_force_next_flush()");
        const { rows: cuenta } = await base.pool.query(
          "select (seq_tup_read + idx_tup_fetch)::int as leidas from pg_stat_user_tables where relid = 'pgboss.job_common'::regclass",
        );
        return cuenta[0].leidas as number;
      };
      const antes = await leidas();
      expect(await despachador.registrarAgotadas()).toBe(500);
      // Cuenta filas y no segundos: no depende de la máquina. Las consultas leen unas pocas veces las que no terminaron.
      expect((await leidas()) - antes).toBeLessThan(terminados);
    } finally {
      for (const tabla of tablas) await base.pool.query(`alter table ${tabla} reset (autovacuum_enabled)`);
      await base.pool.query("truncate eventos.outbox cascade");
      await pool.end();
    }
  }, 120_000);
});

describe("el tiempo no depende del atraso", () => {
  type Nodo = Record<string, unknown> & { Plans?: Nodo[] };
  /** Las filas que pasaron por un paso del plan y por los de abajo, contando cada vez que se repitió. */
  const filasDe = (nodo: Nodo): number => {
    const descartadas = Object.keys(nodo).filter((k) => k.startsWith("Rows Removed by"));
    const porVuelta = ["Actual Rows", ...descartadas].reduce((suma, k) => suma + Number(nodo[k]), 0);
    return porVuelta * Number(nodo["Actual Loops"]) + (nodo.Plans ?? []).reduce((suma, n) => suma + filasDe(n), 0);
  };

  const CANDIDATAS = 100;
  /**
   * Registra y reenvía con los trabajos que se piden en cada cola, y devuelve las filas que recorrió la consulta que más
   * recorrió. Mira el plan que PostgreSQL usó (`auto_explain`) y no los segundos: no depende de la máquina.
   */
  async function recorridas(terminados: number, vivos: number, estadisticas: "viejas" | "al día") {
    // Crea las colas.
    await crear().despacharOutbox();
    const [nuevas, reenviadas, pedidas] = [1, 2, 3].map(
      (n) => `generate_series(${(n - 1) * CANDIDATAS + 1}, ${n * CANDIDATAS}) g`,
    );
    const bd = (await base.pool.query("select current_database() as bd")).rows[0].bd;
    const tablas = ["pgboss.job_common", "eventos.outbox", "eventos.entregas", "eventos.entregas_agotadas"];
    for (const tabla of tablas) {
      await base.pool.query(`alter table ${tabla} set (autovacuum_enabled = false)`);
      await base.pool.query(`vacuum analyze ${tabla}`);
    }
    // Con poca memoria los vivos dejan de entrar con menos filas que en producción. `notice` es para que el plan llegue acá.
    const ajustes = {
      session_preload_libraries: "auto_explain",
      "auto_explain.log_min_duration": "0",
      "auto_explain.log_analyze": "on",
      "auto_explain.log_timing": "off",
      "auto_explain.log_format": "json",
      "auto_explain.log_level": "notice",
      work_mem: "1MB",
    };
    for (const [clave, valor] of Object.entries(ajustes)) {
      await base.pool.query(`alter database "${bd}" set ${clave} = '${valor}'`);
    }
    const pool = crearPool({ url: base.urlWorker, max: 1 });
    const planes: number[] = [];
    pool.on("connect", (conexion) =>
      conexion.on("notice", ({ message = "" }) => {
        const [, plan] = message.split("plan:\n");
        if (plan) planes.push(filasDe(JSON.parse(plan).Plan));
      }),
    );
    try {
      const trabajos = (cola: string, dato: string, estado: string, serie: string) =>
        base.pool.query(`insert into pgboss.job (name, data, state, completed_on, policy)
          select '${cola}', ${dato}, '${estado}', now(), 'standard' from ${serie}`);
      const { rows } = await base.pool.query("select id from eventos.suscripciones");
      await base.pool.query(`
        insert into eventos.outbox (id, tipo, version, ocurrido, datos, despachado_en, externo)
          select 'evt_' || g, 'a.b', 1, now(), '{}', now(), true from generate_series(1, ${3 * CANDIDATAS}) g;
        insert into eventos.entregas (id, suscripcion_id, evento_id, estado, intentos)
          select 'ent_' || g, '${rows[0].id}', 'evt_' || g, case when g % 2 = 0 then 'fallida' else 'pendiente' end, 1
            from generate_series(1, ${3 * CANDIDATAS}) g;
        insert into eventos.entregas_agotadas (id, suscriptor, evento_id, entrega_id, tipo, intentos, codigo, primera_vez_en, ultima_vez_en, reenviada_en)
          select 'agi_' || g, '${SUSCRIPTOR}', 'evt_' || g, null, 'a.b', 1, 'X', now(), now(), now() from ${reenviadas}
          union all
          select 'age_' || g, '${rows[0].id}', 'evt_' || g, 'ent_' || g, 'a.b', 1, 'X', now(), now(), now() from ${reenviadas};
        insert into eventos.entregas_agotadas (id, suscriptor, evento_id, entrega_id, tipo, intentos, codigo, primera_vez_en, ultima_vez_en, reenvio_pedido_en)
          select 'age_' || g, '${rows[0].id}', 'evt_' || g, 'ent_' || g, 'a.b', 1, 'X', now(), now(), now() from ${pedidas}`);
      const colas = [
        [COLA_INTERNA, `jsonb_build_object('suscriptor', '${SUSCRIPTOR}', 'eventoId', 'evt_' || g)`],
        [COLA_WEBHOOKS, "jsonb_build_object('entregaId', 'ent_' || g)"],
      ] as const;
      for (const [cola, dato] of colas) {
        await trabajos(cola, dato, "failed", nuevas as string);
        await trabajos(cola, dato, "created", reenviadas as string);
        await trabajos(cola, dato, "created", `generate_series(1000001, ${1_000_000 + vivos}) g`);
        await trabajos(cola, dato, "completed", `generate_series(2000001, ${2_000_000 + terminados}) g`);
      }
      if (estadisticas === "al día") for (const tabla of tablas) await base.pool.query(`analyze ${tabla}`);

      const despachador = crear({ db: crearDb<TablasDeEventos>(pool), lote: 500 });
      // Las internas y las externas nuevas. Ninguna de las reenviadas: su trabajo sigue vivo.
      expect(await despachador.registrarAgotadas()).toBe(2 * CANDIDATAS);
      expect(await despachador.atenderReenvios()).toBe(CANDIDATAS);
      // Las cinco búsquedas de la revisión y la de los pedidos, por lo menos.
      expect(planes.length).toBeGreaterThan(6);
      return Math.max(...planes);
    } finally {
      for (const clave of Object.keys(ajustes)) await base.pool.query(`alter database "${bd}" reset ${clave}`);
      for (const tabla of tablas) await base.pool.query(`alter table ${tabla} reset (autovacuum_enabled)`);
      await pool.end();
    }
  }

  it("REQ-PLA-004: con más de 100.000 trabajos vivos, ninguna consulta los vuelve a leer por cada entrega", async () => {
    const vivos = 100_001;
    // Leerlos, juntarlos y agruparlos. Una vez por candidata serían cien.
    expect(await recorridas(0, vivos, "al día")).toBeLessThan(10 * vivos);
  }, 120_000);

  it("REQ-PLA-004: con 50.000 terminados y las estadísticas viejas, ninguna consulta los lee ni repite los vivos", async () => {
    expect(await recorridas(50_000, 1000, "viejas")).toBeLessThan(50_000);
  }, 120_000);
});

describe("reglas que no tenían test propio", () => {
  it("REQ-PLA-004: una reenviada cuyo trabajo está en la cola, corriendo o por reintentarse no vuelve a quedar agotada", async () => {
    const despachador = crear();
    await externaReenviada(despachador);
    await internaAgotada(despachador);
    await despachador.registrarAgotadas();
    await pedirTodas();
    await despachador.atenderReenvios();
    await base.pool.query("delete from pgboss.job where state in ('completed', 'failed')");
    for (const estado of ["created", "active", "retry"]) {
      await base.pool.query(`update pgboss.job set state = '${estado}'`);
      expect(await despachador.registrarAgotadas()).toBe(0);
      expect((await listar()).map((a) => a.situacion)).toEqual(["reenviada", "reenviada"]);
    }
  });

  it("REQ-PLA-004: una reenviada que se recibió y ya no tiene trabajo no figura como perdida", async () => {
    const despachador = crear();
    const eventoId = await internaAgotada(despachador);
    await despachador.registrarAgotadas();
    await pedirTodas();
    await despachador.atenderReenvios();
    expect(await despachador.procesarInterno({ suscriptor: SUSCRIPTOR, eventoId })).toBe(true);
    await base.pool.query("delete from pgboss.job");
    await despachador.registrarAgotadas();
    expect(await laUnica()).toMatchObject({ situacion: "reenviada", codigo: "SIN_CODIGO" });
    await despachador.atenderReenvios();
    expect((await laUnica()).situacion).toBe("recibida");
  });

  it("REQ-PLA-004: el pedido de una externa que espera retenida o pausada no le crea un trabajo ni la saca de la espera", async () => {
    const despachador = crear();
    for (const estado of ["retenida", "pausada"]) {
      await publicarComoApp(EXTERNO);
      await despachador.despacharOutbox();
      // Su trabajo se agotó sin poder guardar el resultado, y quedó registrada.
      await agotarTrabajos(COLA_WEBHOOKS);
      expect(await despachador.registrarAgotadas()).toBe(1);
      await base.pool.query("update eventos.entregas set estado = $1", [estado]);
      await pedirTodas();
      expect(await despachador.atenderReenvios()).toBe(1);
      expect(await estadosDe(COLA_WEBHOOKS)).toEqual(["failed"]);
      expect(await estadoDeLaEntrega()).toBe(estado);
      await base.pool.query("delete from pgboss.job; truncate eventos.outbox cascade");
    }
  });

  it("REQ-PLA-004: una externa con un trabajo agotado y otro vivo no se registra: todavía puede salir", async () => {
    const despachador = crear();
    await publicarComoApp(EXTERNO);
    await despachador.despacharOutbox();
    const [{ data }] = (await base.pool.query("select data from pgboss.job")).rows;
    await agotarTrabajos(COLA_WEBHOOKS);
    const otro = String(await boss.send(COLA_WEBHOOKS, data));
    expect(await despachador.registrarAgotadas()).toBe(0);
    await boss.cancel(COLA_WEBHOOKS, otro);
    expect(await despachador.registrarAgotadas()).toBe(1);
  });
});
