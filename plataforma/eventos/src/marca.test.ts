// Una base de pruebas no entrega webhooks (T1-408): sus sucesos son ficticios. Con los roles de producción (ADR 0018):
// migra crm_migrador, publica crm_app y despacha crm_worker, que lee la marca por ser miembro de crm_app. El destino es
// un receptor HTTP local. La credencial dueña solo siembra y mira el resultado.
import { copyFile, mkdtemp, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { inspect } from "node:util";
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

type Pool = ReturnType<typeof crearPool>;
let base: BaseDePrueba<TablasDeEventos>;
let poolWorker: Pool;
let poolMigrador: Pool;
let boss: PgBoss;
let receptor: Awaited<ReturnType<typeof crearReceptor>>;
let avisos: string[] = [];

beforeAll(async () => {
  base = await crearBaseDePrueba<TablasDeEventos>();
  await base.migrar([{ esquema: "eventos", carpeta }]);
  poolWorker = crearPool({ url: base.urlWorker, max: 3 });
  poolMigrador = crearPool({ url: base.urlMigrador, max: 1 });
  boss = new PgBoss({ connectionString: base.urlWorker, max: 4, migrate: false, schedule: false, supervise: false });
  boss.on("error", () => {});
  await boss.start();
  receptor = await crearReceptor();
  await crearSuscripcion(
    crearDb<TablasDeEventos>(poolMigrador),
    { nombre: "Sistema externo", url: receptor.url, tipos: ["sucesos.*"] },
    { permitirHttp: true },
  );
}, 30_000);

afterAll(async () => {
  await boss?.stop({ graceful: false, close: true });
  await receptor?.cerrar();
  await Promise.all([poolWorker?.end(), poolMigrador?.end()]);
  await base?.cerrar();
});

beforeEach(async () => {
  // Cada test arranca sin entregas retenidas ni trabajos de los anteriores.
  await base.pool.query("update eventos.entregas set estado = 'fallida' where estado in ('retenida', 'reencolada')");
  await base.pool.query("delete from pgboss.job where name = $1", [COLA_WEBHOOKS]);
  receptor.recibidos.length = 0;
  avisos = [];
});

afterEach(async () => {
  await base.pool.query("drop schema if exists datos_de_prueba cascade");
});

/**
 * La marca como la deja la carga de datos de prueba, con su permiso (T1-402). El SQL se repite acá porque ningún
 * proceso depende de apps/datos-de-prueba. `unica` y el `check` de `entorno` no están: los casos raros no entrarían.
 */
async function marcar(...entornos: string[]) {
  await base.pool.query(`create schema datos_de_prueba;
    create table datos_de_prueba.marca (entorno text not null);
    grant usage on schema datos_de_prueba to crm_app;
    grant select on table datos_de_prueba.marca to crm_app`);
  for (const entorno of entornos) await base.pool.query("insert into datos_de_prueba.marca values ($1)", [entorno]);
}

const despachadorComoWorker = (opciones: Partial<OpcionesDeDespachador<TablasDeEventos>> = {}) =>
  crearDespachador<TablasDeEventos>({
    ...desarrollo,
    db: crearDb<TablasDeEventos>(poolWorker),
    boss,
    esperaBaseSegundos: 1,
    alFallar: (error) => avisos.push(String(error)),
    ...opciones,
  });

const publicarComoApp = (sucesoId: string) =>
  enTransaccion(base.dbApp, (trx) =>
    publicar(trx, { tipo: "sucesos.suceso-registrado", version: 1, datos: { sucesoId } }),
  );

const entregaDe = (eventoId: string) =>
  base.db.selectFrom("eventos.entregas").selectAll().where("evento_id", "=", eventoId).executeTakeFirstOrThrow();

/** Publica un evento y lo despacha: queda una entrega pendiente. */
async function entregaPendiente(despachador: ReturnType<typeof despachadorComoWorker>) {
  const evento = await publicarComoApp("suc_ficticio");
  await despachador.despacharOutbox();
  return (await entregaDe(evento.id)).id;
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

/** Toma los trabajos de webhooks como el worker, uno por entrega, sin esperar el reintento de pg-boss. */
async function correrEncolados(despachador: ReturnType<typeof despachadorComoWorker>) {
  const resultados = [];
  for (;;) {
    const trabajos = await boss.fetch<TrabajoDeWebhook>(COLA_WEBHOOKS, { batchSize: 50 });
    if (!trabajos.length) return resultados;
    for (const { id, data } of trabajos) {
      resultados.push(await despachador.entregar(data.entregaId, data.intentosPrevios));
      await boss.complete(COLA_WEBHOOKS, id);
    }
  }
}

/** Deja una entrega retenida por una marca vacía, con su trabajo de pg-boss terminado. */
async function entregaRetenida(despachador: ReturnType<typeof despachadorComoWorker>) {
  const id = await entregaPendiente(despachador);
  expect(await correrEncolados(despachador)).toEqual([RETENIDA]);
  return id;
}

const corregirMarca = (entorno = "produccion") =>
  base.pool.query("insert into datos_de_prueba.marca values ($1)", [entorno]);

const RETENIDA = { estado: "retenida", intentos: 0, codigo: null, reintentar: false };
const NO_REALIZADA = { estado: "no_realizada", intentos: 0, codigo: null, reintentar: false };

describe("una base de pruebas no entrega webhooks", () => {
  it("REQ-PLA-003: al marcarla con el worker andando, no sale nada: ni lo nuevo ni un reintento ya encolado, y los suscriptores internos siguen recibiendo", async () => {
    const internos: string[] = [];
    const despachador = despachadorComoWorker({
      suscriptores: [
        {
          nombre: "regulatorio.hechos",
          tipos: ["sucesos.*"],
          async manejar(evento) {
            internos.push(evento.id);
          },
        },
      ],
    });
    try {
      await despachador.iniciar({ cadaMs: 100, sondeoSegundos: 0.5 });
      // Sin la marca sale como siempre: el destino funciona, y el segundo evento queda esperando su reintento.
      const antes = await publicarComoApp("suc_antes");
      await vi.waitFor(async () => expect(await entregaDe(antes.id)).toMatchObject({ estado: "entregada" }), 15_000);
      receptor.responder(503);
      const enReintento = await publicarComoApp("suc_en_reintento");
      await vi.waitFor(async () => expect(await entregaDe(enReintento.id)).toMatchObject({ intentos: 1 }), 15_000);
      expect(receptor.recibidos).toHaveLength(2);

      await marcar("pruebas");
      const nuevo = await publicarComoApp("suc_nuevo");
      for (const { id } of [enReintento, nuevo]) {
        await vi.waitFor(async () => expect(await entregaDe(id)).toMatchObject({ estado: "no_realizada" }), 15_000);
      }
      await vi.waitFor(() => expect(internos).toEqual([antes.id, enReintento.id, nuevo.id]), 15_000);

      expect(receptor.recibidos).toHaveLength(2);
      const motivo = "No se envió: la base está marcada entorno=pruebas";
      expect(await entregaDe(enReintento.id)).toMatchObject({ intentos: 1, ultimo_codigo: 503, ultimo_error: motivo });
      expect(await entregaDe(nuevo.id)).toMatchObject({ intentos: 0, ultimo_codigo: null, ultimo_error: motivo });
      // Nada queda por reintentar.
      await vi.waitFor(async () => {
        const { rows } = await base.pool.query(
          "select state from pgboss.job where name = $1 and state <> 'completed'",
          [COLA_WEBHOOKS],
        );
        expect(rows).toEqual([]);
      }, 15_000);
      // Es lo normal en una base de pruebas: no va al log de errores.
      expect(avisos).toEqual([]);
    } finally {
      await despachador.detener();
    }
  }, 90_000);

  it("REQ-PLA-004: con la marca entorno=produccion entrega", async () => {
    await marcar("produccion");
    const despachador = despachadorComoWorker();
    const id = await entregaPendiente(despachador);
    expect(await despachador.entregar(id)).toMatchObject({ estado: "entregada", codigo: 200 });
    expect(receptor.recibidos).toHaveLength(1);
  });

  it.each<[string, string[], string | null, string]>([
    ["no se puede leer la tabla", ["produccion"], "revoke select on datos_de_prueba.marca from crm_app", "42501"],
    ["no se puede usar el esquema", ["produccion"], "revoke usage on schema datos_de_prueba from crm_app", "42501"],
    ["no tiene la columna", ["produccion"], "alter table datos_de_prueba.marca rename entorno to otra", "42703"],
    ["está vacía", [], null, "está vacía"],
    ["tiene un valor desconocido", ["Pruebas"], null, "no es pruebas ni produccion"],
    ["tiene dos filas, una desconocida", ["produccion", "homologacion"], null, "no es pruebas ni produccion"],
  ])(
    "REQ-PLA-003: si la marca existe y %s, no entrega: queda retenida con el motivo y no se reintenta",
    async (_caso, entornos, sentencia, motivo) => {
      await marcar(...entornos);
      if (sentencia) await base.pool.query(sentencia);
      const despachador = despachadorComoWorker();
      const id = await entregaPendiente(despachador);

      expect(await despachador.entregar(id)).toEqual(RETENIDA);
      expect(await guardada(id)).toEqual({
        estado: "retenida",
        intentos: 0,
        ultimo_codigo: null,
        ultimo_error: expect.stringContaining(motivo),
      });
      expect(receptor.recibidos).toEqual([]);
    },
  );

  it("REQ-PLA-003: si la marca tiene dos filas y una es pruebas, la entrega queda no_realizada", async () => {
    await marcar("produccion", "pruebas");
    const despachador = despachadorComoWorker();
    const id = await entregaPendiente(despachador);
    expect(await despachador.entregar(id)).toEqual(NO_REALIZADA);
    expect((await guardada(id)).ultimo_error).toContain("entorno=pruebas");
    expect(receptor.recibidos).toEqual([]);
  });

  it("REQ-PLA-003: una marca dudosa se avisa una vez, no por cada entrega ni por cada barrido, y dice que quedan retenidas", async () => {
    await marcar();
    const despachador = despachadorComoWorker();
    for (let i = 0; i < 2; i++) await despachador.entregar(await entregaPendiente(despachador));
    for (let i = 0; i < 2; i++) await despachador.reencolarRetenidas();
    expect(avisos).toEqual([
      "AvisoDelDespachador: Los webhooks no se envían: la marca de la base está vacía. Las entregas quedan retenidas y salen cuando la marca vuelva a decir produccion",
    ]);
  });

  it("REQ-PLA-003: con el log caído la entrega queda retenida igual, y el aviso sale por la consola", async () => {
    const consola = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      await marcar();
      const despachador = despachadorComoWorker({
        alFallar: () => {
          throw new Error("DNI 20111222");
        },
      });
      const id = await entregaPendiente(despachador);
      expect(await despachador.entregar(id)).toEqual(RETENIDA);
      expect(consola).toHaveBeenCalledTimes(1);
      expect(consola.mock.calls[0]?.[0]).toBe(
        "Despachador de eventos: Los webhooks no se envían: la marca de la base está vacía. Las entregas quedan retenidas y salen cuando la marca vuelva a decir produccion",
      );
      expect(inspect(consola.mock.calls)).not.toContain("20111222");
    } finally {
      consola.mockRestore();
    }
  });

  it("REQ-PLA-003: si la base no responde al leer la marca no sale nada, y cuenta como un intento que se repite", async () => {
    await marcar("produccion");
    const despachador = despachadorComoWorker();
    const id = await entregaPendiente(despachador);
    const bloqueo = await base.pool.connect();
    try {
      await bloqueo.query("begin; lock table datos_de_prueba.marca in access exclusive mode");
      expect(await despachador.entregar(id)).toEqual({
        estado: "pendiente",
        intentos: 1,
        codigo: null,
        reintentar: true,
      });
    } finally {
      await bloqueo.query("rollback");
      bloqueo.release();
    }
    expect((await guardada(id)).ultimo_error).toBe("No se envió: no se pudo leer la marca de la base (57014)");
    expect(receptor.recibidos).toEqual([]);

    expect(await despachador.entregar(id)).toMatchObject({ estado: "entregada" });
  }, 20_000);

  it.each([
    ["se borra", "drop schema datos_de_prueba cascade", "desapareció"],
    ["pasa a produccion", "update datos_de_prueba.marca set entorno = 'produccion'", "estaba marcada entorno=pruebas"],
    ["queda vacía", "delete from datos_de_prueba.marca", "estaba marcada entorno=pruebas"],
    ["no se puede leer más", "revoke select on datos_de_prueba.marca from crm_app", "estaba marcada entorno=pruebas"],
  ])(
    "REQ-PLA-003: si la marca de pruebas %s con el proceso andando, la entrega es no_realizada, no retenida",
    async (_caso, sentencia, motivo) => {
      await marcar("pruebas");
      const despachador = despachadorComoWorker();
      expect(await despachador.entregar(await entregaPendiente(despachador))).toEqual(NO_REALIZADA);

      await base.pool.query(sentencia);
      const id = await entregaPendiente(despachador);
      expect(await despachador.entregar(id)).toEqual(NO_REALIZADA);
      expect((await guardada(id)).ultimo_error).toContain(motivo);
      expect(receptor.recibidos).toEqual([]);
      // El aviso no promete que salgan después.
      expect(avisos).toEqual([expect.stringContaining("Las entregas quedan no realizadas")]);

      // Una retenida de antes en este proceso tampoco sale: la base era de pruebas.
      await base.pool.query("update eventos.entregas set estado = 'retenida' where id = $1", [id]);
      await despachador.reencolarRetenidas();
      expect(await guardada(id)).toMatchObject({ estado: "no_realizada" });
    },
  );

  it("REQ-PLA-003: si una marca ilegible se borra sigue sin entregar; si se corrige y dice produccion, vuelve a entregar sin reiniciar", async () => {
    await marcar("produccion");
    await base.pool.query("revoke select on datos_de_prueba.marca from crm_app");
    const despachador = despachadorComoWorker();
    await entregaRetenida(despachador);

    await base.pool.query("drop schema datos_de_prueba cascade");
    await entregaRetenida(despachador);
    expect(await despachador.reencolarRetenidas()).toBe(0);

    await marcar("produccion");
    expect(await despachador.entregar(await entregaPendiente(despachador))).toMatchObject({ estado: "entregada" });
    expect(receptor.recibidos).toHaveLength(1);
  });
});

describe("entregas retenidas", () => {
  it("REQ-PLA-004: con el worker andando, salen solas al corregir la marca, sin reiniciar y una sola vez", async () => {
    await marcar();
    const despachador = despachadorComoWorker();
    try {
      await despachador.iniciar({ cadaMs: 100, sondeoSegundos: 0.5 });
      const evento = await publicarComoApp("suc_real");
      await vi.waitFor(async () => expect(await entregaDe(evento.id)).toMatchObject({ estado: "retenida" }), 15_000);
      // Su trabajo termina sin error y sin reintentos.
      await vi.waitFor(async () => expect(await encolados()).toEqual([]), 15_000);

      await corregirMarca();
      await vi.waitFor(async () => expect(await entregaDe(evento.id)).toMatchObject({ estado: "entregada" }), 15_000);
      expect(await entregaDe(evento.id)).toMatchObject({ intentos: 1, ultimo_codigo: 200, ultimo_error: null });
      await vi.waitFor(async () => expect(await encolados()).toEqual([]), 15_000);
      expect(receptor.recibidos).toHaveLength(1);
    } finally {
      await despachador.detener();
    }
  }, 60_000);

  it("REQ-PLA-004: salen también si el proceso se reinició antes de corregir la marca, por lotes y en el orden de los eventos", async () => {
    await marcar();
    const anterior = despachadorComoWorker();
    const ids: string[] = [];
    for (let i = 0; i < 5; i++) ids.push(await entregaRetenida(anterior));
    // El orden es el de los eventos, no el de la retención.
    await base.pool.query("update eventos.entregas set actualizada_en = now() + interval '1 day' where id = $1", [
      ids[0],
    ]);

    await corregirMarca();
    const nuevo = despachadorComoWorker({ lote: 3 });
    // Se mira lo que se manda a pg-boss: los trabajos de un lote comparten la hora de creación.
    const insertar = vi.spyOn(boss, "insert");
    try {
      for (const cantidad of [3, 2, 0]) expect(await nuevo.reencolarRetenidas()).toBe(cantidad);
      const lotes = insertar.mock.calls.map(([, trabajos]) =>
        trabajos.map((t) => (t.data as TrabajoDeWebhook).entregaId),
      );
      expect(lotes).toEqual([ids.slice(0, 3), ids.slice(3)]);
    } finally {
      insertar.mockRestore();
    }
    expect(await encolados()).toHaveLength(5);

    const entregadas = await correrEncolados(nuevo);
    expect(entregadas.map((r) => r.estado)).toEqual(ids.map(() => "entregada"));
    expect(receptor.recibidos.map((r) => r.headers["x-crm-entrega"]).sort()).toEqual([...ids].sort());
  });

  it("REQ-PLA-003: con la marca borrada no sale en un proceso nuevo, ni siquiera ya reencolada, y se avisa", async () => {
    await marcar();
    const id = await entregaRetenida(despachadorComoWorker());
    await base.pool.query("drop schema datos_de_prueba cascade");
    avisos = [];
    const nuevo = despachadorComoWorker();
    for (let i = 0; i < 2; i++) expect(await nuevo.reencolarRetenidas()).toBe(0);
    expect(await nuevo.entregar(id)).toEqual(RETENIDA);
    expect(avisos).toEqual([expect.stringContaining("la marca de la base no está")]);

    // Vuelve a decir produccion, se reencola, y la marca se borra antes de entregar, con otro reinicio en el medio.
    await marcar("produccion");
    expect(await nuevo.reencolarRetenidas()).toBe(1);
    await base.pool.query("drop schema datos_de_prueba cascade");
    expect(await correrEncolados(despachadorComoWorker())).toEqual([RETENIDA]);
    expect((await guardada(id)).ultimo_error).toContain("la marca de la base no está");
    expect(receptor.recibidos).toEqual([]);

    // No se perdió: sale cuando la marca vuelve.
    await marcar("produccion");
    expect(await nuevo.reencolarRetenidas()).toBe(1);
    expect(await correrEncolados(nuevo)).toMatchObject([{ estado: "entregada" }]);
    expect(receptor.recibidos).toHaveLength(1);
  });

  it("REQ-PLA-003: ya reencolada y con un reintento pendiente, tampoco sale si la marca se borra y el proceso se reinicia", async () => {
    await marcar();
    const id = await entregaRetenida(despachadorComoWorker());
    await corregirMarca();
    const despachador = despachadorComoWorker();
    await despachador.reencolarRetenidas();
    receptor.responder(503);
    expect(await despachador.entregar(id, 0)).toMatchObject({ intentos: 1, codigo: 503, reintentar: true });

    await base.pool.query("drop schema datos_de_prueba cascade");
    expect(await despachadorComoWorker().entregar(id, 0)).toMatchObject({ estado: "retenida", intentos: 1 });
    expect(receptor.recibidos).toHaveLength(1);
  });

  it("REQ-PLA-003: si la marca pasa a pruebas quedan no_realizada, retenidas o ya reencoladas, y no salen después", async () => {
    await marcar();
    const despachador = despachadorComoWorker();
    const reencolada = await entregaRetenida(despachador);
    await corregirMarca();
    expect(await despachador.reencolarRetenidas()).toBe(1);
    await base.pool.query("delete from datos_de_prueba.marca");
    const id = await entregaPendiente(despachador);
    expect(await despachador.entregar(id)).toEqual(RETENIDA);

    await corregirMarca("pruebas");
    expect(await despachador.reencolarRetenidas()).toBe(0);
    await correrEncolados(despachador);
    for (const una of [id, reencolada]) {
      expect(await guardada(una)).toEqual({
        estado: "no_realizada",
        intentos: 0,
        ultimo_codigo: null,
        ultimo_error: "No se envió: la base está marcada entorno=pruebas",
      });
    }

    await base.pool.query("update datos_de_prueba.marca set entorno = 'produccion'");
    expect(await despachadorComoWorker().reencolarRetenidas()).toBe(0);
    expect(receptor.recibidos).toEqual([]);
  });

  it("REQ-PLA-004: con intentos previos conserva la cuenta y al reencolarla la política de reintentos arranca completa", async () => {
    await marcar("produccion");
    const despachador = despachadorComoWorker({ maxIntentos: 3 });
    const id = await entregaPendiente(despachador);
    receptor.responder(503, 503);
    for (let i = 0; i < 2; i++) expect(await despachador.entregar(id)).toMatchObject({ reintentar: true });
    await base.pool.query("delete from datos_de_prueba.marca");
    expect(await correrEncolados(despachador)).toEqual([{ ...RETENIDA, intentos: 2, codigo: 503 }]);

    await corregirMarca();
    expect(await despachador.reencolarRetenidas()).toBe(1);
    expect(await encolados()).toEqual([{ entregaId: id, intentosPrevios: 2 }]);
    const { rows } = await base.pool.query("select retry_limit from pgboss.job where name = $1 and state = 'created'", [
      COLA_WEBHOOKS,
    ]);
    expect(rows).toEqual([{ retry_limit: 3 }]);

    receptor.responder(503, 503, 503);
    const resultados = [];
    for (let i = 0; i < 3; i++) resultados.push(await despachador.entregar(id, 2));
    expect(resultados).toMatchObject([
      { intentos: 3, reintentar: true },
      { intentos: 4, reintentar: true },
      { estado: "fallida", intentos: 5, reintentar: false },
    ]);
    receptor.recibidos.length = 0;
  });

  it("REQ-PLA-004: las de una suscripción pausada mientras esperaban no salen, ni ya reencoladas, hasta reactivarla", async () => {
    await marcar();
    const despachador = despachadorComoWorker();
    const id = await entregaRetenida(despachador);
    const { suscripcion_id } = await base.db
      .selectFrom("eventos.entregas")
      .select("suscripcion_id")
      .where("id", "=", id)
      .executeTakeFirstOrThrow();
    try {
      await cambiarActividad(base.db, suscripcion_id, false);
      await corregirMarca();
      expect(await despachador.reencolarRetenidas()).toBe(0);
      expect(await guardada(id)).toMatchObject({ estado: "retenida" });

      // La pausa llega después de reencolar: el trabajo ya encolado tampoco la manda.
      await cambiarActividad(base.db, suscripcion_id, true);
      expect(await despachador.reencolarRetenidas()).toBe(1);
      await cambiarActividad(base.db, suscripcion_id, false);
      expect(await correrEncolados(despachador)).toEqual([RETENIDA]);
      expect(await guardada(id)).toMatchObject({
        estado: "retenida",
        ultimo_error: "No se envió: la suscripción está pausada",
      });
      expect(receptor.recibidos).toHaveLength(0);
    } finally {
      await cambiarActividad(base.db, suscripcion_id, true);
    }
    expect(await despachador.reencolarRetenidas()).toBe(1);
    expect(await correrEncolados(despachador)).toMatchObject([{ estado: "entregada" }]);
    expect(receptor.recibidos).toHaveLength(1);
  });

  it("REQ-PLA-004: dos despachadores a la vez reencolan cada una una sola vez y sale un solo envío", async () => {
    await marcar();
    const uno = despachadorComoWorker();
    const otro = despachadorComoWorker();
    const ids: string[] = [];
    for (let i = 0; i < 6; i++) ids.push(await entregaRetenida(uno));
    await corregirMarca();

    const [a, b] = await Promise.all([uno.reencolarRetenidas(), otro.reencolarRetenidas()]);
    expect(a + b).toBe(6);
    expect((await encolados()).map((t) => t.entregaId).sort()).toEqual([...ids].sort());
    await Promise.all([correrEncolados(uno), correrEncolados(otro)]);
    expect(receptor.recibidos.map((r) => r.headers["x-crm-entrega"]).sort()).toEqual([...ids].sort());
  });

  it("REQ-PLA-004: si el proceso se corta después de retener, el trabajo viejo no envía por segunda vez ni gasta los intentos del nuevo", async () => {
    await marcar();
    const despachador = despachadorComoWorker();
    const id = await entregaPendiente(despachador);
    expect(await despachador.entregar(id)).toEqual(RETENIDA);
    await corregirMarca();
    expect(await despachador.reencolarRetenidas()).toBe(1);
    // El trabajo original nunca se dio por terminado: quedan los dos.
    expect(await encolados()).toEqual([{ entregaId: id }, { entregaId: id, intentosPrevios: 0 }]);

    expect(await despachador.entregar(id)).toMatchObject({ estado: "reencolada", reintentar: false });
    expect(receptor.recibidos).toEqual([]);
    expect(await despachador.entregar(id, 0)).toMatchObject({ estado: "entregada", intentos: 1 });
    expect(receptor.recibidos).toHaveLength(1);
  });

  it("REQ-PLA-004: si se corta mientras reencola, no queda un trabajo suelto: la entrega sigue retenida y sale en el barrido siguiente", async () => {
    await marcar();
    const id = await entregaRetenida(despachadorComoWorker());
    await corregirMarca();
    // Se corta con el trabajo ya escrito y sin confirmar.
    const original = boss.insert.bind(boss);
    const insertar = vi.spyOn(boss, "insert").mockImplementationOnce(async (cola, trabajos, opciones) => {
      await original(cola, trabajos, opciones);
      throw new Error("se cortó");
    });
    await expect(despachadorComoWorker().reencolarRetenidas()).rejects.toThrow("se cortó");
    insertar.mockRestore();
    expect(await encolados()).toEqual([]);
    expect(await guardada(id)).toMatchObject({ estado: "retenida" });
    expect(await despachadorComoWorker().reencolarRetenidas()).toBe(1);
  });

  it("REQ-PLA-003: sin retenidas no se lee la marca; con retenidas y la marca bloqueada, siguen retenidas", async () => {
    await marcar();
    const despachador = despachadorComoWorker();
    const bloqueo = await base.pool.connect();
    const bloquear = () => bloqueo.query("begin; lock table datos_de_prueba.marca in access exclusive mode");
    try {
      await bloquear();
      expect(await despachador.reencolarRetenidas()).toBe(0);
      await bloqueo.query("rollback");

      const id = await entregaRetenida(despachador);
      await bloquear();
      await expect(despachador.reencolarRetenidas()).rejects.toThrow("no se pudo leer la marca de la base (57014)");
      expect(await guardada(id)).toMatchObject({ estado: "retenida" });
    } finally {
      await bloqueo.query("rollback");
      bloqueo.release();
    }
  }, 20_000);
});

describe("migración de los estados nuevos", () => {
  it("REQ-PLA-004: sobre una base con entregas, no borra ni reescribe ninguna, y sigue rechazando un estado desconocido", async () => {
    const anterior = await mkdtemp(path.join(tmpdir(), "crm-eventos-"));
    const vieja = await crearBaseDePrueba<TablasDeEventos>();
    try {
      for (const archivo of (await readdir(carpeta)).filter((a) => a < "0005")) {
        await copyFile(path.join(carpeta, archivo), path.join(anterior, archivo));
      }
      await vieja.migrar([{ esquema: "eventos", carpeta: anterior }]);
      await vieja.pool.query(`
        insert into eventos.suscripciones (id, nombre, url, secreto, tipos) values ('sus', 'n', 'https://x', 'k', '{*}');
        insert into eventos.outbox (id, tipo, version, ocurrido, datos)
          select 'evt_' || n, 'a.b', 1, now(), '{}' from generate_series(1, 4) n;
        insert into eventos.entregas (id, suscripcion_id, evento_id, estado)
          values ('e1', 'sus', 'evt_1', 'pendiente'), ('e2', 'sus', 'evt_2', 'entregada'), ('e3', 'sus', 'evt_3', 'fallida')`);
      // xmin y ctid cambian si una fila se reescribe.
      const filas = async () =>
        (await vieja.pool.query("select xmin, ctid, * from eventos.entregas order by id")).rows as unknown[];
      const antes = await filas();
      expect(antes).toHaveLength(3);

      await vieja.migrar([{ esquema: "eventos", carpeta }]);
      expect(await filas()).toEqual(antes);
      await vieja.pool.query(
        "insert into eventos.entregas (id, suscripcion_id, evento_id) values ('e4', 'sus', 'evt_4')",
      );
      const pasarA = (estado: string) =>
        vieja.pool.query("update eventos.entregas set estado = $1 where id = 'e4'", [estado]);
      await expect(pasarA("otro")).rejects.toMatchObject({ code: "23514" });
      for (const estado of ["retenida", "reencolada", "no_realizada"]) await pasarA(estado);
    } finally {
      await vieja.cerrar();
      await rm(anterior, { recursive: true, force: true });
    }
  }, 30_000);
});
