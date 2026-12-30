// De punta a punta con los roles de producción (ADR 0018, opción B; ADR 0011; T1-248): la base la migra crm_migrador
// (`base.migrar()`), el caso de uso publica como crm_app y el despachador y pg-boss (`migrate: false`, `schedule` y
// `supervise` como en apps/worker/src/worker.ts) corren como crm_worker. La credencial dueña de la base solo se usa
// para leer el resultado.
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { crearDb, crearPool, enTransaccion, type Kysely, sql } from "@crm/db";
import { type BaseDePrueba, crearBaseDePrueba } from "@crm/db/pruebas";
import { PgBoss } from "pg-boss";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { eventoExterno } from "./definicion.ts";
import { crearDespachador, type Despachador } from "./despachador.ts";
import { verificarFirma } from "./firma.ts";
import { crearReceptor, desarrollo, type EsquemaDePrueba } from "./pruebas.test-utils.ts";
import { publicar } from "./publicar.ts";
import { crearSuscripcion } from "./suscripciones.ts";
import type { Evento } from "./tipos.ts";

// Los eventos de estos tests salen por webhook: se declaran externos, como en el contrato de un módulo (T1-550).
eventoExterno({ tipo: "sucesos.suceso-registrado", version: 1, motivo: "Evento de prueba que sale por webhook" });

let base: BaseDePrueba<EsquemaDePrueba>;
let carpetaDePrueba: string;
type Pool = ReturnType<typeof crearPool>;
let poolWorker: Pool;
let poolMigrador: Pool;
let dbWorker: Kysely<EsquemaDePrueba>;
let boss: PgBoss;
let receptor: Awaited<ReturnType<typeof crearReceptor>>;
let despachador: Despachador;
const recibidos: Evento[] = [];
const erroresDePgBoss: unknown[] = [];
const erroresDelBarrido: unknown[] = [];

beforeAll(async () => {
  base = await crearBaseDePrueba<EsquemaDePrueba>();
  // El esquema de un módulo con su handler: su migración le da a crm_app el DML (el worker lo hereda), como cualquier
  // módulo. Corre como crm_migrador, igual que eventos.
  carpetaDePrueba = await mkdtemp(path.join(tmpdir(), "crm-eventos-"));
  await writeFile(
    path.join(carpetaDePrueba, "0001-efectos.sql"),
    `create table efectos (suscriptor text not null, evento_id text not null);
     grant usage on schema prueba to crm_app;
     grant select, insert on efectos to crm_app;`,
  );
  await base.migrar([
    { esquema: "eventos", carpeta: path.resolve(import.meta.dirname, "../db/migraciones") },
    { esquema: "prueba", carpeta: carpetaDePrueba },
  ]);

  poolWorker = crearPool({ url: base.urlWorker, max: 5 });
  dbWorker = crearDb<EsquemaDePrueba>(poolWorker);
  // Dar de alta una suscripción no es de la API ni del worker (hoy no lo hace ninguna app): la siembra el migrador,
  // dueño de las tablas de eventos.
  poolMigrador = crearPool({ url: base.urlMigrador, max: 1 });

  boss = new PgBoss({ connectionString: base.urlWorker, max: 4, migrate: false, schedule: true, supervise: true });
  boss.on("error", (error) => erroresDePgBoss.push(error));
  await boss.start();

  receptor = await crearReceptor();
  despachador = crearDespachador({
    ...desarrollo,
    db: dbWorker,
    boss,
    esperaBaseSegundos: 1,
    maxIntentos: 4,
    alFallar: (error) => erroresDelBarrido.push(error),
    suscriptores: [
      {
        nombre: "regulatorio.hechos-relevantes",
        tipos: ["sucesos.*"],
        async manejar(evento, trx) {
          recibidos.push(evento);
          await sql`insert into prueba.efectos (suscriptor, evento_id) values ('regulatorio', ${evento.id})`.execute(
            trx,
          );
        },
      },
    ],
  });
}, 30_000);

afterAll(async () => {
  await despachador?.detener();
  await boss?.stop({ graceful: false, close: true });
  await receptor?.cerrar();
  await Promise.all([poolWorker?.end(), poolMigrador?.end()]);
  await base?.cerrar();
  if (carpetaDePrueba) await rm(carpetaDePrueba, { recursive: true, force: true });
});

async function suscribir(nombre: string) {
  return crearSuscripcion(
    crearDb<EsquemaDePrueba>(poolMigrador),
    { nombre, url: receptor.url, tipos: ["sucesos.*"] },
    { permitirHttp: true },
  );
}

/** Publica como lo hace un caso de uso de la API: dentro de su transacción y con crm_app. */
const publicarComoApp = (datos: Record<string, unknown>) =>
  enTransaccion(base.dbApp, (trx) => publicar(trx, { tipo: "sucesos.suceso-registrado", version: 1, datos }));

const entregaDe = (eventoId: string) =>
  base.db.selectFrom("eventos.entregas").selectAll().where("evento_id", "=", eventoId).executeTakeFirstOrThrow();

const despachadoEn = async (eventoId: string) =>
  (
    await base.db
      .selectFrom("eventos.outbox")
      .select("despachado_en")
      .where("id", "=", eventoId)
      .executeTakeFirstOrThrow()
  ).despachado_en;

describe("despacho como crm_worker", () => {
  it("REQ-PLA-004: como crm_worker, el handler interno corre una vez y escribe en la transacción de la recepción, el webhook llega firmado y el outbox queda despachado", async () => {
    const suscripcion = await suscribir("Sistema de la CNRT");
    const evento = await publicarComoApp({ sucesoId: "suc_worker_1" });

    await despachador.iniciar({ cadaMs: 200, sondeoSegundos: 0.5 });
    await vi.waitFor(async () => expect(await entregaDe(evento.id)).toMatchObject({ estado: "entregada" }), {
      timeout: 20_000,
      interval: 250,
    });
    await vi.waitFor(() => expect(recibidos.map((e) => e.id)).toEqual([evento.id]), { timeout: 10_000 });
    await despachador.detener();

    expect(await entregaDe(evento.id)).toMatchObject({ estado: "entregada", intentos: 1, ultimo_codigo: 200 });
    expect(await despachadoEn(evento.id)).toBeInstanceOf(Date);
    expect(receptor.recibidos).toHaveLength(1);
    const [recibido] = receptor.recibidos;
    expect(JSON.parse(recibido?.cuerpo ?? "")).toMatchObject({ id: evento.id, datos: { sucesoId: "suc_worker_1" } });
    expect(
      verificarFirma({
        secreto: suscripcion.secreto,
        timestamp: String(recibido?.headers["x-crm-timestamp"]),
        cuerpo: recibido?.cuerpo ?? "",
        firma: String(recibido?.headers["x-crm-firma"]),
      }),
    ).toBe(true);
    // El efecto del handler y la marca de recepción quedaron juntos, una sola vez.
    expect(await base.db.selectFrom("prueba.efectos").selectAll().execute()).toEqual([
      { suscriptor: "regulatorio", evento_id: evento.id },
    ]);
    expect(await base.db.selectFrom("eventos.recepciones").select(["suscriptor", "evento_id"]).execute()).toEqual([
      { suscriptor: "regulatorio.hechos-relevantes", evento_id: evento.id },
    ]);
    // Repetir el trabajo interno no vuelve a correr el handler.
    expect(
      await despachador.procesarInterno({ suscriptor: "regulatorio.hechos-relevantes", eventoId: evento.id }),
    ).toBe(false);

    // Un pase de mantenimiento de pg-boss como crm_worker tampoco pide más permisos.
    await boss.supervise();
    expect(erroresDelBarrido).toEqual([]);
    expect(erroresDePgBoss).toEqual([]);
  }, 40_000);

  it("REQ-PLA-004: como crm_worker, un receptor que responde 503 deja la entrega pendiente con un intento y el reintento la completa", async () => {
    receptor.recibidos.length = 0;
    // La suscripción del caso anterior sigue activa: este evento va a las dos.
    await suscribir("Sistema de la autoridad de aplicación");
    receptor.responder(503, 503);
    const evento = await publicarComoApp({ sucesoId: "suc_worker_2" });

    expect(await despachador.despacharOutbox()).toBe(1);
    const entregas = await base.db
      .selectFrom("eventos.entregas")
      .select("id")
      .where("evento_id", "=", evento.id)
      .execute();
    expect(entregas).toHaveLength(2);

    for (const { id } of entregas) {
      expect(await despachador.entregar(id)).toEqual({
        estado: "pendiente",
        intentos: 1,
        codigo: 503,
        reintentar: true,
      });
    }
    expect(
      await base.db
        .selectFrom("eventos.entregas")
        .select(["estado", "intentos", "ultimo_codigo", "ultimo_error"])
        .where("evento_id", "=", evento.id)
        .execute(),
    ).toEqual([
      { estado: "pendiente", intentos: 1, ultimo_codigo: 503, ultimo_error: "HTTP 503" },
      { estado: "pendiente", intentos: 1, ultimo_codigo: 503, ultimo_error: "HTTP 503" },
    ]);

    for (const { id } of entregas) {
      expect(await despachador.entregar(id)).toEqual({
        estado: "entregada",
        intentos: 2,
        codigo: 200,
        reintentar: false,
      });
    }
    expect(await despachadoEn(evento.id)).toBeInstanceOf(Date);
    expect(receptor.recibidos).toHaveLength(4);
    expect(erroresDePgBoss).toEqual([]);
  }, 30_000);
});
