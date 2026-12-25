// Un pedido `aprobado` cuyo trabajo ya no existe pasa a `fallido` (T1-462; REQ-PLA-011; técnico 9.2.6; ADR 0009 §2 y
// 0016), contra PostgreSQL y pg-boss 12.38.1 reales (ADR 0006): pg-boss borra a los 14 días un trabajo que nadie tomó, y
// el pedido quedaba `aprobado` para siempre. El puerto de estos tests lee con `findJobs`, como el adaptador de
// `apps/worker` (T1-267).
import { crearDb, crearPool, type Kysely, sql } from "@crm/db";
import { relojFijo } from "@crm/nucleo";
import { PgBoss } from "pg-boss";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { TablasDeExportacion } from "../db/esquema.ts";
import {
  type EstadoDelTrabajo,
  MOTIVO_APROBADO_SIN_TRABAJO,
  TIEMPO_MAXIMO_APROBADO_SIN_TRABAJO_MS,
} from "../dominio/avance.ts";
import { TRABAJO_DE_EXPORTACION_COMPLETA } from "../dominio/eventos.ts";
import { type Entorno, prepararEntorno, SIN_TRABAJOS_EN_LA_COLA, USUARIOS } from "../entorno.test-utils.ts";
import { crearTareaDeVencimiento } from "../worker.ts";
import {
  ACTOR_DEL_VENCIMIENTO,
  aprobarPedido,
  fallarAprobadoSinTrabajo,
  fallarAprobadosSinTrabajo,
  marcarEnCurso,
  pedirExportacion,
  rechazarPedido,
  type TrabajosDeExportacion,
} from "./index.ts";

const COLA = TRABAJO_DE_EXPORTACION_COMPLETA;
/** Un trabajo que nadie debe tomar durante el test: empieza (o se reintenta) dentro de una hora. */
const MAS_TARDE_SEGUNDOS = 3600;
const PLAZO = TIEMPO_MAXIMO_APROBADO_SIN_TRABAJO_MS;

let entorno: Entorno;
let boss: PgBoss;
/** La otra conexión: el worker que toma el trabajo, con su credencial (`crm_worker`, ADR 0018). */
let dbDelWorker: Kysely<TablasDeExportacion>;

beforeAll(async () => {
  entorno = await prepararEntorno();
  dbDelWorker = crearDb<TablasDeExportacion>(crearPool({ url: entorno.base.urlWorker, max: 3 }));
  boss = new PgBoss({ connectionString: entorno.base.url, max: 2, schedule: false, supervise: false });
  boss.on("error", () => {});
  await boss.start();
  await boss.createQueue(COLA, { policy: "exclusive" });
});

afterAll(async () => {
  await boss?.stop({ graceful: false, close: true });
  await dbDelWorker?.destroy();
  await entorno?.cerrar();
});

const conPgBoss: TrabajosDeExportacion = {
  async estadosDelPedido(pedidoId) {
    return (await boss.findJobs(COLA, { key: pedidoId })).map((t) => t.state);
  },
};

const fila = (id: string) =>
  entorno.db.selectFrom("exportacion.pedidos").selectAll().where("id", "=", id).executeTakeFirstOrThrow();

/** Un pedido aprobado por otra persona, y cuándo lo aprobó (el `now()` de la base). */
async function aprobado(): Promise<{ id: string; resueltoEn: Date }> {
  const { id } = await pedirExportacion(entorno.dependencias, USUARIOS.ana, {
    incluyeReservados: true,
    motivo: "Fin de la concesión",
  });
  await aprobarPedido(entorno.dependencias, USUARIOS.beto, id);
  return { id, resueltoEn: (await fila(id)).resuelto_en as Date };
}

const a = (fecha: Date, ms: number) => relojFijo(new Date(fecha.getTime() + ms));

async function fallas(id: string) {
  const { rows } = await sql<{ actor: string; antes: unknown; despues: unknown }>`
    select actor, antes, despues from auditoria.registro
     where recurso = ${`exportacion.pedido/${id}`} and accion = 'fallar' order by secuencia`.execute(entorno.db);
  return rows;
}

/** Los eventos del pedido, además del de su aprobación. */
async function eventos(id: string) {
  const { rows } = await sql<{ tipo: string; version: number; datos: unknown }>`
    select tipo, version, datos from eventos.outbox
     where datos->>'pedidoId' = ${id} and tipo <> 'exportacion.pedido-aprobado' order by seq`.execute(entorno.dbDuena);
  return rows;
}

async function trabajoEn(pedidoId: string, estado: EstadoDelTrabajo): Promise<string> {
  const tarde = estado === "created" || estado === "cancelled";
  const id = await boss.send(
    COLA,
    { pedidoId },
    {
      singletonKey: pedidoId,
      retryLimit: estado === "retry" ? 1 : 0,
      retryDelay: MAS_TARDE_SEGUNDOS,
      ...(tarde ? { startAfter: MAS_TARDE_SEGUNDOS } : {}),
    },
  );
  if (id === null) throw new Error(`pg-boss no encoló el trabajo de ${pedidoId}`);
  if (estado === "cancelled") await boss.cancel(COLA, id);
  if (["active", "retry", "completed", "failed"].includes(estado)) {
    const [tomado] = await boss.fetch(COLA);
    expect(tomado?.id).toBe(id);
  }
  if (estado === "completed") await boss.complete(COLA, id);
  if (estado === "retry" || estado === "failed") await boss.fail(COLA, id);
  expect((await boss.findJobs(COLA, { id }))[0]?.state).toBe(estado);
  return id;
}

async function sigueAprobado(id: string) {
  expect(await fila(id)).toMatchObject({ estado: "aprobado", motivo_de_falla: null, fallido_en: null, intentos: 0 });
  expect(await fallas(id)).toEqual([]);
  expect(await eventos(id)).toEqual([]);
}

async function quedoFallido(id: string) {
  const pedido = await fila(id);
  expect(pedido).toMatchObject({ estado: "fallido", motivo_de_falla: MOTIVO_APROBADO_SIN_TRABAJO, intentos: 0 });
  expect(await fallas(id)).toEqual([
    {
      actor: ACTOR_DEL_VENCIMIENTO,
      antes: { estado: "aprobado", resueltoEn: pedido.resuelto_en?.toISOString() },
      despues: {
        pedidoId: id,
        empresaId: pedido.empresa_id,
        estado: "fallido",
        motivoDeFalla: MOTIVO_APROBADO_SIN_TRABAJO,
      },
    },
  ]);
  expect(await eventos(id)).toEqual([{ tipo: "exportacion.pedido-fallido", version: 1, datos: { pedidoId: id } }]);
}

const barrer = (resueltoEn: Date, trabajos: TrabajosDeExportacion = conPgBoss, ms = PLAZO + 1) =>
  fallarAprobadosSinTrabajo(entorno.db, { reloj: a(resueltoEn, ms), trabajos });

/** Espera a que otra sesión de la base esté parada en el candado de la fila. */
const esperarBloqueo = () =>
  vi.waitFor(
    async () => {
      const { rows } = await sql<{ n: number }>`
        select count(*)::int as n from pg_stat_activity
         where datname = current_database() and wait_event_type = 'Lock'`.execute(entorno.dbDuena);
      expect(rows[0]?.n).toBeGreaterThan(0);
    },
    { timeout: 5000, interval: 20 },
  );

describe("barrido de pedidos aprobados sin trabajo (T1-462)", () => {
  it("REQ-PLA-011: el plazo es de 24 h y el motivo dice que hay que pedir la exportación de nuevo", () => {
    expect(PLAZO).toBe(24 * 60 * 60 * 1000);
    expect(MOTIVO_APROBADO_SIN_TRABAJO).toMatch(/pedir la exportación de nuevo/);
  });

  it("REQ-PLA-011: pg-boss borró el trabajo que nadie tomó: pasado el plazo, el pedido pasa a `fallido`, auditado y con su evento, una sola vez", async () => {
    const { id, resueltoEn } = await aprobado();
    const trabajo = await trabajoEn(id, "created");
    await barrer(resueltoEn);
    await sigueAprobado(id);
    await boss.deleteJob(COLA, trabajo);
    expect(await barrer(resueltoEn)).toBeGreaterThanOrEqual(1);
    await quedoFallido(id);
    expect(await barrer(resueltoEn)).toBe(0);
    await quedoFallido(id);
  });

  it("REQ-PLA-011: uno recién aprobado que todavía no se encoló no se toca; en el instante justo del plazo, tampoco", async () => {
    const { id, resueltoEn } = await aprobado();
    await barrer(resueltoEn, SIN_TRABAJOS_EN_LA_COLA, 0);
    await sigueAprobado(id);
    await barrer(resueltoEn, SIN_TRABAJOS_EN_LA_COLA, PLAZO);
    await sigueAprobado(id);
    await barrer(resueltoEn, SIN_TRABAJOS_EN_LA_COLA, PLAZO + 1);
    await quedoFallido(id);
  });

  for (const vivo of ["created", "retry", "active"] as const) {
    it(`REQ-PLA-011: con su trabajo en \`${vivo}\` no se toca, aunque haya pasado un año`, async () => {
      const { id, resueltoEn } = await aprobado();
      await trabajoEn(id, vivo);
      await barrer(resueltoEn, conPgBoss, 365 * PLAZO);
      await sigueAprobado(id);
    });
  }

  for (const terminado of ["completed", "failed", "cancelled"] as const) {
    it(`REQ-PLA-011: con su único trabajo en \`${terminado}\`, pasa a \`fallido\`; con otro vivo, no`, async () => {
      const solo = await aprobado();
      const conOtro = await aprobado();
      for (const { id } of [solo, conOtro]) await trabajoEn(id, terminado);
      await trabajoEn(conOtro.id, "created");
      await barrer(conOtro.resueltoEn);
      await quedoFallido(solo.id);
      await sigueAprobado(conOtro.id);
    });
  }

  it("REQ-PLA-011: si no se puede leer la cola, la corrida falla y el pedido queda como estaba", async () => {
    const { id, resueltoEn } = await aprobado();
    const caida: TrabajosDeExportacion = {
      estadosDelPedido: async () => {
        throw new Error("pg-boss no responde");
      },
    };
    await expect(barrer(resueltoEn, caida)).rejects.toThrow("pg-boss no responde");
    await sigueAprobado(id);
    await expect(fallarAprobadosSinTrabajo(entorno.db, {} as never)).rejects.toMatchObject({
      codigo: "puerto-de-trabajos-faltante",
    });
  });

  it("REQ-PLA-011: un pedido sin aprobar o rechazado no se toca", async () => {
    const pedir = () =>
      pedirExportacion(entorno.dependencias, USUARIOS.ana, { incluyeReservados: false, motivo: "Fin de la concesión" });
    const [sinAprobar, rechazado] = [await pedir(), await pedir()];
    await rechazarPedido(entorno.dependencias, USUARIOS.beto, rechazado.id, { motivo: "Falta el alcance" });
    await barrer(new Date(), SIN_TRABAJOS_EN_LA_COLA, 30 * PLAZO);
    expect((await fila(sinAprobar.id)).estado).toBe("pedido");
    expect((await fila(rechazado.id)).estado).toBe("rechazado");
  });

  it("REQ-PLA-011: respeta la señal de corte y recorre más de un lote", async () => {
    const ids: string[] = [];
    let ultimo = new Date();
    for (let i = 0; i < 101; i++) {
      const { id, resueltoEn } = await aprobado();
      ids.push(id);
      ultimo = resueltoEn;
    }
    const opciones = { reloj: a(ultimo, PLAZO + 1), trabajos: SIN_TRABAJOS_EN_LA_COLA };
    expect(await fallarAprobadosSinTrabajo(entorno.db, { ...opciones, senal: AbortSignal.abort() })).toBe(0);
    expect(await fallarAprobadosSinTrabajo(entorno.db, opciones)).toBeGreaterThanOrEqual(101);
    const quedan = await entorno.db
      .selectFrom("exportacion.pedidos")
      .select("id")
      .where("id", "in", ids)
      .where("estado", "<>", "fallido")
      .execute();
    expect(quedan).toEqual([]);
  });

  it("REQ-PLA-011: la tarea `exportacion.vencer-pedidos` lo hace, con la credencial del worker", async () => {
    const perdido = await aprobado();
    const vivo = await aprobado();
    await trabajoEn(vivo.id, "created");
    await crearTareaDeVencimiento({ trabajos: conPgBoss, reloj: a(vivo.resueltoEn, PLAZO + 1) }).manejar({
      trabajoId: "prueba",
      db: dbDelWorker as unknown as Kysely<object>,
      senal: new AbortController().signal,
    });
    await quedoFallido(perdido.id);
    await sigueAprobado(vivo.id);
  });
});

describe("carrera entre el barrido y quien toma el trabajo, con dos conexiones (T1-462)", () => {
  it("REQ-PLA-011: mientras se lee la cola el pedido no está bloqueado: el worker lo toma y el barrido no lo falla", async () => {
    const { id, resueltoEn } = await aprobado();
    await barrer(resueltoEn, {
      async estadosDelPedido(pedidoId) {
        if (pedidoId !== id) return conPgBoss.estadosDelPedido(pedidoId);
        // La cola dijo «sin trabajo»; antes del `update`, el worker toma el pedido y confirma. Si el barrido tuviera el
        // candado de la fila durante la lectura, esto esperaría hasta agotar el tiempo.
        await dbDelWorker.transaction().execute(async (trx) => {
          await sql`set local lock_timeout = '2s'`.execute(trx);
          await marcarEnCurso(trx, id, { reloj: a(resueltoEn, PLAZO) });
        });
        return [];
      },
    });
    expect(await fila(id)).toMatchObject({ estado: "en-curso", intentos: 1, motivo_de_falla: null });
    expect(await fallas(id)).toEqual([]);
    expect(await eventos(id)).toEqual([]);
  });

  it("REQ-PLA-011: si el worker tiene el pedido tomado sin confirmar, el barrido espera, ve `en-curso` y no lo falla", async () => {
    const { id, resueltoEn } = await aprobado();
    const trx = await dbDelWorker.startTransaction().execute();
    let barrido: Promise<number> | undefined;
    try {
      await marcarEnCurso(trx, id, { reloj: a(resueltoEn, PLAZO) });
      barrido = barrer(resueltoEn);
      await esperarBloqueo();
      await trx.commit().execute();
    } catch (error) {
      await trx.rollback().execute();
      throw error;
    }
    await barrido;
    expect(await fila(id)).toMatchObject({ estado: "en-curso", intentos: 1, motivo_de_falla: null });
    expect(await fallas(id)).toEqual([]);
    expect(await eventos(id)).toEqual([]);
  });

  for (const termina of ["confirma", "revierte"] as const) {
    it(`REQ-PLA-011: si el barrido llega antes y ${termina}, el worker espera y ${termina === "confirma" ? "no exporta" : "toma el pedido, sin rastro de la falla"}`, async () => {
      const { id, resueltoEn } = await aprobado();
      const trx = await entorno.db.startTransaction().execute();
      let toma: Promise<unknown> | undefined;
      try {
        const opciones = { reloj: a(resueltoEn, PLAZO + 1), actor: ACTOR_DEL_VENCIMIENTO };
        expect(await fallarAprobadoSinTrabajo(trx, id, opciones)).toBe(true);
        toma = marcarEnCurso(dbDelWorker, id, { reloj: a(resueltoEn, PLAZO + 2) }).catch((error: unknown) => error);
        await esperarBloqueo();
      } finally {
        await (termina === "confirma" ? trx.commit() : trx.rollback()).execute();
      }
      const resultado = await toma;
      if (termina === "confirma") {
        expect(resultado).toMatchObject({ codigo: "transicion-invalida" });
        await quedoFallido(id);
      } else {
        expect(resultado).toMatchObject({ estado: "en-curso", intentos: 1 });
        expect(await fallas(id)).toEqual([]);
        expect(await eventos(id)).toEqual([]);
      }
    });
  }
});
