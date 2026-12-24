// Una base de pruebas no entrega webhooks (T1-408): sus sucesos son ficticios. Con los roles de producción (ADR 0018):
// migra crm_migrador, publica crm_app y despacha crm_worker, que lee la marca por ser miembro de crm_app. El destino es
// un receptor HTTP local. La credencial dueña solo siembra y mira el resultado.
import { copyFile, mkdtemp, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { crearDb, crearPool, enTransaccion } from "@crm/db";
import { type BaseDePrueba, crearBaseDePrueba } from "@crm/db/pruebas";
import { PgBoss } from "pg-boss";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { COLA_WEBHOOKS, crearDespachador, type OpcionesDeDespachador } from "./despachador.ts";
import { crearReceptor, desarrollo } from "./pruebas.test-utils.ts";
import { publicar } from "./publicar.ts";
import { crearSuscripcion } from "./suscripciones.ts";
import type { TablasDeEventos } from "./tablas.ts";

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
  // Con un tope por sentencia, una marca bloqueada es una lectura que falla sin que falte ningún permiso.
  poolWorker = crearPool({ url: base.urlWorker, max: 3, statement_timeout: 1000 });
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

beforeEach(() => {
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
    ["tiene dos filas, una de pruebas", ["produccion", "pruebas"], null, "entorno=pruebas"],
    ["tiene dos filas, una desconocida", ["produccion", "homologacion"], null, "no es pruebas ni produccion"],
  ])(
    "REQ-PLA-003: si la marca existe y %s, no entrega y queda el motivo",
    async (_caso, entornos, sentencia, motivo) => {
      await marcar(...entornos);
      if (sentencia) await base.pool.query(sentencia);
      const despachador = despachadorComoWorker();
      const id = await entregaPendiente(despachador);

      expect(await despachador.entregar(id)).toEqual(NO_REALIZADA);
      expect(await guardada(id)).toEqual({
        estado: "no_realizada",
        intentos: 0,
        ultimo_codigo: null,
        ultimo_error: expect.stringContaining(motivo),
      });
      expect(receptor.recibidos).toEqual([]);
    },
  );

  it("REQ-PLA-003: una marca dudosa se avisa una vez, no por cada entrega", async () => {
    await marcar();
    const despachador = despachadorComoWorker();
    for (let i = 0; i < 2; i++) await despachador.entregar(await entregaPendiente(despachador));
    expect(avisos).toEqual([expect.stringContaining("está vacía")]);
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
  });

  it.each([
    ["se borra", "drop schema datos_de_prueba cascade", "desapareció"],
    ["pasa a produccion", "update datos_de_prueba.marca set entorno = 'produccion'", "estaba marcada entorno=pruebas"],
  ])(
    "REQ-PLA-003: si la marca de pruebas %s con el proceso andando, sigue sin entregar",
    async (_caso, sentencia, motivo) => {
      await marcar("pruebas");
      const despachador = despachadorComoWorker();
      expect(await despachador.entregar(await entregaPendiente(despachador))).toEqual(NO_REALIZADA);

      await base.pool.query(sentencia);
      const id = await entregaPendiente(despachador);
      expect(await despachador.entregar(id)).toEqual(NO_REALIZADA);
      expect((await guardada(id)).ultimo_error).toContain(motivo);
      expect(receptor.recibidos).toEqual([]);
    },
  );

  it("REQ-PLA-003: si una marca ilegible se borra sigue sin entregar; si se corrige y dice produccion, vuelve a entregar sin reiniciar", async () => {
    await marcar("produccion");
    await base.pool.query("revoke select on datos_de_prueba.marca from crm_app");
    const despachador = despachadorComoWorker();
    const primera = await entregaPendiente(despachador);
    expect(await despachador.entregar(primera)).toEqual(NO_REALIZADA);

    await base.pool.query("drop schema datos_de_prueba cascade");
    expect(await despachador.entregar(await entregaPendiente(despachador))).toEqual(NO_REALIZADA);

    await marcar("produccion");
    expect(await despachador.entregar(await entregaPendiente(despachador))).toMatchObject({ estado: "entregada" });
    // Lo que no se realizó no sale después.
    expect(await despachador.entregar(primera)).toEqual(NO_REALIZADA);
    expect(receptor.recibidos).toHaveLength(1);
  });
});

describe("migración del estado no_realizada", () => {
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
      const insertar = (estado: string) =>
        vieja.pool.query(
          "insert into eventos.entregas (id, suscripcion_id, evento_id, estado) values ('e4', 'sus', 'evt_4', $1)",
          [estado],
        );
      await expect(insertar("otro")).rejects.toMatchObject({ code: "23514" });
      await insertar("no_realizada");
    } finally {
      await vieja.cerrar();
      await rm(anterior, { recursive: true, force: true });
    }
  }, 30_000);
});
