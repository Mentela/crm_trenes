// A un sistema externo sale solo lo que su módulo declaró externo (T1-550). Con los roles de producción (ADR 0018): se
// publica como crm_app, se despacha como crm_worker y lo recibe un receptor HTTP local. La dueña de la base solo siembra
// e inspecciona.
import { copyFile, mkdtemp, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { crearDb, crearPool, enTransaccion } from "@crm/db";
import { type BaseDePrueba, crearBaseDePrueba } from "@crm/db/pruebas";
import { AvisoDelDespachador } from "@crm/eventos";
import { eventoExterno } from "@crm/eventos/definicion";
import { PgBoss } from "pg-boss";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import {
  COLA_INTERNA,
  COLA_WEBHOOKS,
  crearDespachador,
  type OpcionesDeDespachador,
  type TrabajoDeWebhook,
  type TrabajoInterno,
} from "./despachador.ts";
import { crearReceptor, desarrollo } from "./pruebas.test-utils.ts";
import { publicar } from "./publicar.ts";
import { cambiarActividad, crearSuscripcion } from "./suscripciones.ts";
import type { TablasDeEventos } from "./tablas.ts";
import type { NuevoEvento } from "./tipos.ts";

const carpeta = path.resolve(import.meta.dirname, "../db/migraciones");

/** Como en los contratos de un módulo: uno declarado externo y otro que no. */
const EVENTOS = {
  documentoPresentado: eventoExterno({
    tipo: "sucesos.documento-presentado",
    version: 1,
    motivo: "El concesionario ya lo presentó",
  }),
  documentoEmitido: { tipo: "sucesos.documento-emitido", version: 1 },
} as const;

const NO_DECLARADO = "No se envió: el evento no está declarado externo";
const NO_REALIZADA = { estado: "no_realizada", intentos: 0, codigo: null, reintentar: false };

let base: BaseDePrueba<TablasDeEventos>;
let poolWorker: ReturnType<typeof crearPool>;
let boss: PgBoss;
let receptor: Awaited<ReturnType<typeof crearReceptor>>;
let avisos: string[] = [];

beforeAll(async () => {
  base = await crearBaseDePrueba<TablasDeEventos>();
  await base.migrar([{ esquema: "eventos", carpeta }]);
  poolWorker = crearPool({ url: base.urlWorker, max: 3 });
  boss = new PgBoss({ connectionString: base.urlWorker, max: 4, migrate: false, schedule: false, supervise: false });
  boss.on("error", () => {});
  await boss.start();
  receptor = await crearReceptor();
}, 30_000);

afterAll(async () => {
  await boss?.stop({ graceful: false, close: true });
  await receptor?.cerrar();
  await poolWorker?.end();
  await base?.cerrar();
});

beforeEach(() => {
  receptor.recibidos.length = 0;
  avisos = [];
});

afterEach(async () => {
  vi.restoreAllMocks();
  await base.pool.query(`drop schema if exists datos_de_prueba cascade;
    delete from pgboss.job;
    truncate eventos.entregas, eventos.recepciones, eventos.outbox, eventos.suscripciones cascade`);
});

const suscribir = async (...tipos: string[]) =>
  (await crearSuscripcion(base.db, { nombre: "Externo", url: receptor.url, tipos }, { permitirHttp: true })).id;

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

const publicarComoApp = (evento: NuevoEvento) => enTransaccion(base.dbApp, (trx) => publicar(trx, evento));

const guardadoExterno = async (id: string) =>
  (await base.pool.query<{ externo: boolean }>("select externo from eventos.outbox where id = $1", [id])).rows[0]
    ?.externo;

const entregas = async () =>
  (await base.pool.query("select id, estado, intentos, ultimo_error from eventos.entregas order by id")).rows;

const encolados = async (cola: string) =>
  (await base.pool.query("select data from pgboss.job where name = $1 and state < 'completed'", [cola])).rows;

/** Toma los trabajos de webhooks como el worker. */
async function correrEncolados(despachador: Despachador) {
  const resultados = [];
  for (const { id, data } of await boss.fetch<TrabajoDeWebhook>(COLA_WEBHOOKS, { batchSize: 50 })) {
    resultados.push(await despachador.entregar(data.entregaId, data.intentosPrevios, id));
    await boss.complete(COLA_WEBHOOKS, id);
  }
  return resultados;
}

/** Una entrega ya guardada de un evento no declarado, como las que podía haber antes de la 0007. */
async function entregaDeAntes(estado: string) {
  const suscripcionId = await suscribir("*");
  const { id: eventoId } = await publicarComoApp({ ...EVENTOS.documentoEmitido, datos: {} });
  await base.pool.query(
    "insert into eventos.entregas (id, suscripcion_id, evento_id, estado) values ('ent_vieja', $1, $2, $3)",
    [suscripcionId, eventoId, estado],
  );
  return { id: "ent_vieja", suscripcionId };
}

describe("un evento sale por webhook solo si está declarado externo", () => {
  it.each(["*", "sucesos.*", "exacto"])(
    "REQ-PLA-004: con el filtro %s sale el declarado, y el no declarado ni crea una entrega",
    async (filtro) => {
      const filtroDe = (tipo: string) => (filtro === "exacto" ? tipo : filtro);
      await suscribir(filtroDe(EVENTOS.documentoPresentado.tipo), filtroDe(EVENTOS.documentoEmitido.tipo));
      const despachador = crear();
      const emitido = await publicarComoApp({ ...EVENTOS.documentoEmitido, datos: { documentoId: "doc_1" } });
      const presentado = await publicarComoApp({ ...EVENTOS.documentoPresentado, datos: { documentoId: "doc_1" } });

      expect(await despachador.despacharOutbox()).toBe(2);
      expect(await encolados(COLA_WEBHOOKS)).toHaveLength(1);
      expect(await correrEncolados(despachador)).toMatchObject([{ estado: "entregada", codigo: 200 }]);

      expect(receptor.recibidos.map((r) => r.headers["x-crm-evento-id"])).toEqual([presentado.id]);
      expect(await entregas()).toHaveLength(1);
      expect(await guardadoExterno(presentado.id)).toBe(true);
      expect(await guardadoExterno(emitido.id)).toBe(false);
      // Despachado los dos: el no declarado no queda pendiente para después.
      expect(await despachador.despacharOutbox()).toBe(0);
    },
  );

  it("REQ-PLA-004: quien publica no puede contradecir la definición, ni para abrir ni para cerrar", async () => {
    const abierto = {
      ...EVENTOS.documentoEmitido,
      datos: {},
      externo: true,
      motivo: "porque sí",
      [Symbol("externo")]: true,
    };
    expect(await guardadoExterno((await publicarComoApp(abierto)).id)).toBe(false);

    const cerrado = { ...EVENTOS.documentoPresentado, datos: {}, externo: false };
    expect(await guardadoExterno((await publicarComoApp(cerrado)).id)).toBe(true);
    // Escrito a mano, con el mismo tipo y versión, vale lo que dice la definición.
    const aMano = { tipo: "sucesos.documento-presentado", version: 1, datos: {} };
    expect(await guardadoExterno((await publicarComoApp(aMano)).id)).toBe(true);
  });

  it("REQ-PLA-004: la declaración es de una versión: otra versión del mismo tipo no sale", async () => {
    const otra = await publicarComoApp({ ...EVENTOS.documentoPresentado, version: 2, datos: {} });
    expect(await guardadoExterno(otra.id)).toBe(false);
  });

  it("REQ-PLA-004: los suscriptores internos reciben todo, declarado o no", async () => {
    const recibidos: string[] = [];
    const despachador = crear({
      suscriptores: [{ nombre: "seguridad.todo", tipos: ["*"], manejar: async (e) => void recibidos.push(e.id) }],
    });
    const emitido = await publicarComoApp({ ...EVENTOS.documentoEmitido, datos: {} });
    const presentado = await publicarComoApp({ ...EVENTOS.documentoPresentado, datos: {} });

    await despachador.despacharOutbox();
    for (const { data } of await encolados(COLA_INTERNA)) await despachador.procesarInterno(data as TrabajoInterno);
    expect(recibidos.sort()).toEqual([emitido.id, presentado.id].sort());
  });
});

describe("una entrega que ya estaba en la base, de un evento no declarado", () => {
  it.each([
    ["pendiente", undefined],
    ["reencolada", 0],
    ["reanudada", 0],
  ])("REQ-PLA-004: %s y ya encolada, no se manda y queda no_realizada", async (estado, intentosPrevios) => {
    const { id } = await entregaDeAntes(estado);
    // El trabajo dice que es externo: vale lo que dice la base.
    await boss.insert(COLA_WEBHOOKS, [{ data: { entregaId: id, intentosPrevios, externo: true } }]);
    const despachador = crear();

    expect(await correrEncolados(despachador)).toEqual([NO_REALIZADA]);
    expect(await entregas()).toEqual([{ id, estado: "no_realizada", intentos: 0, ultimo_error: NO_DECLARADO }]);
    expect(await encolados(COLA_WEBHOOKS)).toEqual([]);
    // Es final: repetir el trabajo tampoco la manda.
    expect(await despachador.entregar(id, 0)).toEqual(NO_REALIZADA);
    expect(receptor.recibidos).toEqual([]);
  });

  it("REQ-PLA-004: retenida o pausada, no vuelve a la cola ni aunque la marca diga produccion", async () => {
    await base.pool.query(`create schema datos_de_prueba;
      create table datos_de_prueba.marca (entorno text not null);
      insert into datos_de_prueba.marca values ('produccion');
      grant usage on schema datos_de_prueba to crm_app;
      grant select on table datos_de_prueba.marca to crm_app`);
    for (const [estado, pasada] of [
      ["retenida", "reencolarRetenidas"],
      ["pausada", "reencolarPausadas"],
    ] as const) {
      const { id } = await entregaDeAntes(estado);
      expect(await crear()[pasada](), estado).toBe(0);
      expect(await entregas()).toEqual([{ id, estado: "no_realizada", intentos: 0, ultimo_error: NO_DECLARADO }]);
      expect(await encolados(COLA_WEBHOOKS)).toEqual([]);
      await base.pool.query("delete from eventos.entregas");
    }
  });

  it("REQ-PLA-004: con la suscripción pausada tampoco espera: queda no_realizada", async () => {
    const { id, suscripcionId } = await entregaDeAntes("pausada");
    await cambiarActividad(base.db, suscripcionId, false);
    await crear().reencolarPausadas();
    expect(await entregas()).toMatchObject([{ id, estado: "no_realizada" }]);
  });

  it("REQ-PLA-004: si empieza a esperar entre el cierre y el reencolado, tampoco vuelve a la cola", async () => {
    const suscripcionId = await suscribir("*");
    const emitido = await publicarComoApp({ ...EVENTOS.documentoEmitido, datos: {} });
    const presentado = await publicarComoApp({ ...EVENTOS.documentoPresentado, datos: {} });
    // Las colas se aseguran después de cerrar las no externas y antes de elegir las que vuelven: justo ahí otro proceso
    // deja estas dos en pausa.
    vi.spyOn(boss, "createQueue").mockImplementation(async () => {
      await base.pool.query(
        `insert into eventos.entregas (id, suscripcion_id, evento_id, estado)
           values ('ent_interna', $1, $2, 'pausada'), ('ent_externa', $1, $3, 'pausada') on conflict do nothing`,
        [suscripcionId, emitido.id, presentado.id],
      );
    });
    const despachador = crear();

    expect(await despachador.reencolarPausadas()).toBe(1);
    expect(await encolados(COLA_WEBHOOKS)).toEqual([{ data: { entregaId: "ent_externa", intentosPrevios: 0 } }]);
    expect(await entregas()).toMatchObject([
      { id: "ent_externa", estado: "reanudada" },
      { id: "ent_interna", estado: "pausada" },
    ]);
    // La pasada siguiente la cierra.
    expect(await despachador.reencolarPausadas()).toBe(0);
    expect(await entregas()).toMatchObject([{ id: "ent_externa" }, { id: "ent_interna", estado: "no_realizada" }]);
  });
});

describe("aviso de una suscripción que pide por su tipo exacto un evento no externo", () => {
  const emitir = () => publicarComoApp({ ...EVENTOS.documentoEmitido, datos: { dni: "20111222" } });

  it("REQ-PLA-004: avisa una vez con el tipo y el id de la suscripción, sin datos ni la dirección", async () => {
    const id = await suscribir(EVENTOS.documentoEmitido.tipo);
    await suscribir("*");
    await suscribir("sucesos.*");
    const despachador = crear();
    for (let i = 0; i < 3; i++) {
      await emitir();
      await emitir();
      await despachador.despacharOutbox();
    }

    expect(avisos).toHaveLength(1);
    expect(avisos[0]).toContain(id);
    expect(avisos[0]).toContain("sucesos.documento-emitido");
    for (const dato of ["20111222", "127.0.0.1", "webhooks", "evt_"]) expect(avisos[0]).not.toContain(dato);
  });

  it("REQ-PLA-004: avisa por cada suscripción y cada tipo, y no por el declarado", async () => {
    const una = await suscribir(EVENTOS.documentoEmitido.tipo, EVENTOS.documentoPresentado.tipo, "sucesos.otro");
    const otra = await suscribir(EVENTOS.documentoEmitido.tipo);
    const despachador = crear();
    await emitir();
    await publicarComoApp({ ...EVENTOS.documentoPresentado, datos: {} });
    await despachador.despacharOutbox();
    expect(avisos.filter((a) => a.includes(una))).toHaveLength(1);
    expect(avisos.filter((a) => a.includes(otra))).toHaveLength(1);

    await publicarComoApp({ tipo: "sucesos.otro", version: 1, datos: {} });
    await despachador.despacharOutbox();
    expect(avisos).toHaveLength(3);
    expect(avisos[2]).toContain("sucesos.otro");
  });

  it("REQ-PLA-004: una pasada sin eventos en el medio no repite el aviso", async () => {
    await suscribir(EVENTOS.documentoEmitido.tipo);
    const despachador = crear();
    await emitir();
    expect(await despachador.despacharOutbox()).toBe(1);
    expect(await despachador.despacharOutbox()).toBe(0);
    await emitir();
    expect(await despachador.despacharOutbox()).toBe(1);
    expect(avisos).toHaveLength(1);
  });

  it("REQ-PLA-004: una suscripción que deja de estar activa se olvida: si vuelve, avisa otra vez", async () => {
    const id = await suscribir(EVENTOS.documentoEmitido.tipo);
    const despachador = crear();
    const despacharUno = async () => {
      await emitir();
      await despachador.despacharOutbox();
    };
    await despacharUno();
    await cambiarActividad(base.db, id, false);
    await despacharUno();
    expect(avisos).toHaveLength(1);
    await cambiarActividad(base.db, id, true);
    await despacharUno();
    expect(avisos).toHaveLength(2);
    expect(avisos[1]).toBe(avisos[0]);
  });

  it("REQ-PLA-004: si el log falla, el despacho queda hecho igual", async () => {
    const consola = vi.spyOn(console, "error").mockImplementation(() => {});
    await suscribir(EVENTOS.documentoEmitido.tipo);
    await emitir();
    const despachador = crear({
      alFallar: () => {
        throw new Error("el log falla");
      },
    });
    expect(await despachador.despacharOutbox()).toBe(1);
    expect(await despachador.despacharOutbox()).toBe(0);
    expect(consola).toHaveBeenCalledTimes(1);
  });

  it("REQ-PLA-003: el aviso tiene su clase y su texto fijo, y si el log falla sale entero por la consola, sin el error del log", async () => {
    const consola = vi.spyOn(console, "error").mockImplementation(() => {});
    const recibidos: unknown[] = [];
    const id = await suscribir(EVENTOS.documentoEmitido.tipo);
    await emitir();
    const despachador = crear({
      alFallar: (error) => {
        recibidos.push(error);
        throw new Error("no se pudo escribir: Juana Pérez");
      },
    });
    await despachador.despacharOutbox();

    // El worker lo reconoce hoy por este texto, de punta a punta (avisoDelDespachador, T1-582).
    const texto = `La suscripción ${id} pide sucesos.documento-emitido: un evento de ese tipo se guardó sin estar declarado externo y no sale`;
    expect(recibidos).toEqual([expect.any(AvisoDelDespachador)]);
    expect((recibidos[0] as Error).message).toBe(texto);
    expect(consola.mock.calls).toEqual([[`Despachador de eventos: ${texto}`, expect.any(String)]]);
    expect(JSON.parse(consola.mock.calls[0]?.[1])).toEqual({
      falloDelLog: { clase: "Error", pila: expect.any(Array) },
    });
  });
});

describe("la columna externo del outbox", () => {
  it("REQ-PLA-004: nadie cambia el valor de una fila guardada: ni crm_app ni crm_worker ni la dueña", async () => {
    const { id } = await publicarComoApp({ ...EVENTOS.documentoEmitido, datos: {} });
    const { id: externo } = await publicarComoApp({ ...EVENTOS.documentoPresentado, datos: {} });
    const abrir = "update eventos.outbox set externo = true";
    await expect(base.poolApp.query(abrir)).rejects.toMatchObject({ code: "42501" });
    await expect(poolWorker.query(abrir)).rejects.toMatchObject({ code: "42501" });
    await expect(base.pool.query(abrir)).rejects.toThrow("no se cambia");
    await expect(base.pool.query("update eventos.outbox set externo = false")).rejects.toThrow("no se cambia");
    expect([await guardadoExterno(id), await guardadoExterno(externo)]).toEqual([false, true]);
    // Marcar el despacho, que es lo único que se actualiza, sigue andando.
    await poolWorker.query("update eventos.outbox set despachado_en = now()");
  });

  it("REQ-PLA-004: crm_app la escribe y no la lee; crm_worker la lee", async () => {
    await base.poolApp.query(`insert into eventos.outbox (id, tipo, version, ocurrido, datos, reservados, externo)
      values ('evt_directo', 'sucesos.otro', 1, now(), '{}', '{}', false)`);
    const leer = "select externo from eventos.outbox";
    await expect(base.poolApp.query(leer)).rejects.toMatchObject({ code: "42501" });
    expect((await poolWorker.query(leer)).rows).toEqual([{ externo: false }]);
  });

  it("REQ-PLA-004: la migración vale con datos cargados: los eventos de antes cuentan como no declarados y no salen", async () => {
    const anterior = await mkdtemp(path.join(tmpdir(), "crm-eventos-"));
    const vieja = await crearBaseDePrueba<TablasDeEventos>();
    const pool = crearPool({ url: vieja.urlWorker, max: 3 });
    const bossViejo = new PgBoss({ connectionString: vieja.urlWorker, max: 2, migrate: false, supervise: false });
    bossViejo.on("error", () => {});
    try {
      for (const archivo of (await readdir(carpeta)).filter((a) => a < "0007")) {
        await copyFile(path.join(carpeta, archivo), path.join(anterior, archivo));
      }
      await vieja.migrar([{ esquema: "eventos", carpeta: anterior }]);
      const { tipo } = EVENTOS.documentoPresentado;
      await vieja.pool.query(
        `insert into eventos.suscripciones (id, nombre, url, secreto, tipos) values ('sus', 'n', '${receptor.url}', 'k', '{*}');
         insert into eventos.outbox (id, tipo, version, ocurrido, datos, despachado_en)
           values ('evt_1', '${tipo}', 1, now(), '{}', now()), ('evt_2', '${tipo}', 1, now(), '{}', null);
         insert into eventos.entregas (id, suscripcion_id, evento_id) values ('ent_1', 'sus', 'evt_1')`,
      );
      // xmin y ctid cambian si una fila se reescribe.
      const filas = async () =>
        (await vieja.pool.query("select xmin, ctid, id, tipo, datos from eventos.outbox order by id")).rows;
      const antes = await filas();

      await vieja.migrar([{ esquema: "eventos", carpeta }]);
      expect(await filas()).toEqual(antes);
      const { rows } = await vieja.pool.query("select externo from eventos.outbox");
      expect(rows).toEqual([{ externo: false }, { externo: false }]);

      // El tipo hoy está declarado, pero estos se guardaron sin declarar.
      await bossViejo.start();
      const despachador = crear({ db: crearDb<TablasDeEventos>(pool), boss: bossViejo });
      expect(await despachador.despacharOutbox()).toBe(1);
      expect(await despachador.entregar("ent_1")).toEqual(NO_REALIZADA);
      const { rows: guardadas } = await vieja.pool.query("select id, estado from eventos.entregas");
      expect(guardadas).toEqual([{ id: "ent_1", estado: "no_realizada" }]);
      expect(receptor.recibidos).toEqual([]);
    } finally {
      await bossViejo.stop({ graceful: false, close: true }).catch(() => {});
      await pool.end();
      await vieja.cerrar();
      await rm(anterior, { recursive: true, force: true });
    }
  }, 30_000);
});
