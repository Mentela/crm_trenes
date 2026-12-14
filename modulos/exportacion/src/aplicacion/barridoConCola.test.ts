// El barrido de pedidos `en-curso` no pasa a `fallido` un pedido cuyo trabajo `exportacion.completa` sigue en la cola
// de pg-boss (T1-263; REQ-PLA-011; técnico 9.2.6; ADR 0003, 0009 §2 y 0016), contra PostgreSQL y pg-boss 12.38.1
// reales (ADR 0006). El puerto con pg-boss de estos tests usa `findJobs` (la API de pg-boss, sin leer el esquema
// `pgboss`); el adaptador de la composición es de `apps/worker` (T1-267).

import { type Kysely, sql } from "@crm/db";
import { relojFijo } from "@crm/nucleo";
import { PgBoss } from "pg-boss";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { type EstadoDelTrabajo, MOTIVO_EN_CURSO_SIN_TERMINAR, TIEMPO_MAXIMO_EN_CURSO_MS } from "../dominio/avance.ts";
import { TRABAJO_DE_EXPORTACION_COMPLETA } from "../dominio/eventos.ts";
import { type Entorno, instanteBaseDePrueba, prepararEntorno, USUARIOS } from "../entorno.test-utils.ts";
import { crearTareaDeVencimiento, tareas } from "../worker.ts";
import {
  ACTOR_DEL_VENCIMIENTO,
  aprobarPedido,
  fallarPedidosSinTerminar,
  marcarEnCurso,
  pedirExportacion,
  SIN_TRABAJOS_EN_LA_COLA,
  type TrabajosDeExportacion,
} from "./index.ts";

let entorno: Entorno;
let boss: PgBoss;

const COLA = TRABAJO_DE_EXPORTACION_COMPLETA;
/** Un trabajo que no debe tomarse en este test (queda `created` o `retry`): empieza dentro de una hora. */
const MAS_TARDE_SEGUNDOS = 3600;

beforeAll(async () => {
  entorno = await prepararEntorno();
  AHORA = await instanteBaseDePrueba(entorno.db);
  boss = new PgBoss({ connectionString: entorno.base.url, max: 2, schedule: false, supervise: false });
  boss.on("error", () => {});
  await boss.start();
  // Como la cola de `apps/worker`: única por `singletonKey` (el pedido) entre los trabajos vivos.
  await boss.createQueue(COLA, { policy: "exclusive" });
});

afterAll(async () => {
  await boss?.stop({ graceful: false, close: true });
  await entorno?.cerrar();
});

/** El puerto con pg-boss real: los estados de todos los trabajos de la cola con `singletonKey` igual al pedido. */
const conPgBoss: TrabajosDeExportacion = {
  async estadosDelPedido(pedidoId) {
    const trabajos = await boss.findJobs(COLA, { key: pedidoId });
    return trabajos.map((t) => t.state);
  },
};

/** Relativo a la fecha real de la base (T1-272): se fija en `beforeAll`. */
let AHORA: Date;
const HORA = 60 * 60 * 1000;
const DIA = 24 * HORA;
const mas = (fecha: Date, ms: number) => new Date(fecha.getTime() + ms);
let siguiente = 0;
/** Cada test con su propio instante, así los pedidos de uno no cuentan en el otro. */
const baseNueva = () => mas(AHORA, ++siguiente * 10 * DIA);
const corteDe = (base: Date) => relojFijo(mas(base, TIEMPO_MAXIMO_EN_CURSO_MS + HORA));

async function enCursoDesde(desde: Date): Promise<string> {
  const { id } = await pedirExportacion(entorno.dependencias, USUARIOS.ana, {
    incluyeReservados: true,
    motivo: "Fin de la concesión",
  });
  await aprobarPedido(entorno.dependencias, USUARIOS.beto, id);
  await marcarEnCurso(entorno.db, id, { reloj: relojFijo(desde) });
  return id;
}

const fila = (id: string) =>
  entorno.db.selectFrom("exportacion.pedidos").selectAll().where("id", "=", id).executeTakeFirstOrThrow();

async function fallas(id: string) {
  const { rows } = await sql<{ actor: string; accion: string; despues: unknown }>`
    select actor, accion, despues from auditoria.registro
     where recurso = ${`exportacion.pedido/${id}`} and accion = 'fallar' order by secuencia`.execute(entorno.db);
  return rows;
}

/** Toma el único trabajo listo de la cola y comprueba que es el esperado. */
async function tomar(id: string) {
  const [tomado] = await boss.fetch(COLA);
  expect(tomado?.id).toBe(id);
}

/** Encola un trabajo del pedido y lo lleva a `estado` con la API de pg-boss; devuelve su id. */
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
  if (["active", "retry", "completed", "failed"].includes(estado)) await tomar(id);
  if (estado === "completed") await boss.complete(COLA, id);
  if (estado === "retry" || estado === "failed") await boss.fail(COLA, id);
  const [trabajo] = await boss.findJobs(COLA, { id });
  expect(trabajo?.state).toBe(estado);
  return id;
}

const barrer = (base: Date, trabajos: TrabajosDeExportacion) =>
  fallarPedidosSinTerminar(entorno.db, { reloj: corteDe(base), trabajos });

async function sigueEnCurso(id: string) {
  expect(await fila(id)).toMatchObject({ estado: "en-curso", motivo_de_falla: null, fallido_en: null });
  expect(await fallas(id)).toHaveLength(0);
}

async function quedoFallido(id: string) {
  expect(await fila(id)).toMatchObject({ estado: "fallido", motivo_de_falla: MOTIVO_EN_CURSO_SIN_TERMINAR });
  expect(await fallas(id)).toEqual([
    {
      actor: ACTOR_DEL_VENCIMIENTO,
      accion: "fallar",
      despues: expect.objectContaining({ pedidoId: id, motivoDeFalla: MOTIVO_EN_CURSO_SIN_TERMINAR }),
    },
  ]);
}

describe("barrido de pedidos en curso con el estado de su trabajo en la cola (T1-263)", () => {
  for (const vivo of ["retry", "created", "active"] as const) {
    it(`REQ-PLA-011: un pedido vencido con su trabajo en \`${vivo}\` no pasa a \`fallido\` y no se audita nada`, async () => {
      const base = baseNueva();
      const id = await enCursoDesde(base);
      await trabajoEn(id, vivo);
      await barrer(base, conPgBoss);
      await sigueEnCurso(id);
    });
  }

  for (const terminado of ["completed", "failed", "cancelled"] as const) {
    it(`REQ-PLA-011: un pedido vencido con su trabajo en \`${terminado}\` pasa a \`fallido\` con el motivo propio, auditado`, async () => {
      const base = baseNueva();
      const id = await enCursoDesde(base);
      await trabajoEn(id, terminado);
      expect(await barrer(base, conPgBoss)).toBeGreaterThanOrEqual(1);
      await quedoFallido(id);
    });
  }

  it("REQ-PLA-011: un pedido vencido sin ningún trabajo en la cola pasa a `fallido`, auditado", async () => {
    const base = baseNueva();
    const id = await enCursoDesde(base);
    expect(await conPgBoss.estadosDelPedido(id)).toEqual([]);
    await barrer(base, conPgBoss);
    await quedoFallido(id);
  });

  it("REQ-PLA-011: varias filas en pg-boss: un trabajo terminado y uno nuevo del mismo pedido en `retry` lo protegen", async () => {
    const base = baseNueva();
    const id = await enCursoDesde(base);
    await trabajoEn(id, "completed");
    await trabajoEn(id, "retry");
    expect([...(await conPgBoss.estadosDelPedido(id))].sort()).toEqual(["completed", "retry"]);
    await barrer(base, conPgBoss);
    await sigueEnCurso(id);
  });

  it("REQ-PLA-011: varias filas: alcanza un trabajo vivo, esté donde esté en la lista; todos terminados, falla", async () => {
    const base = baseNueva();
    const primero = await enCursoDesde(base);
    const ultimo = await enCursoDesde(base);
    const terminados = await enCursoDesde(base);
    const listas: Record<string, EstadoDelTrabajo[]> = {
      [primero]: ["retry", "completed"],
      [ultimo]: ["completed", "retry"],
      [terminados]: ["completed", "failed"],
    };
    const consultados: string[] = [];
    await barrer(base, {
      async estadosDelPedido(id) {
        consultados.push(id);
        return listas[id] ?? conPgBoss.estadosDelPedido(id);
      },
    });
    expect(consultados).toEqual(expect.arrayContaining([primero, ultimo, terminados]));
    await sigueEnCurso(primero);
    await sigueEnCurso(ultimo);
    await quedoFallido(terminados);
  });

  it("REQ-PLA-011: un trabajo de otro pedido en `retry` no protege al pedido sin trabajo (el puerto filtra por `singletonKey`)", async () => {
    const base = baseNueva();
    const conTrabajo = await enCursoDesde(base);
    const sinTrabajo = await enCursoDesde(base);
    await trabajoEn(conTrabajo, "retry");
    // Y un trabajo del mismo pedido en otra cola tampoco: el puerto filtra por la cola.
    await boss.createQueue("exportacion.otra-cola");
    await boss.send("exportacion.otra-cola", { pedidoId: sinTrabajo }, { singletonKey: sinTrabajo });
    expect(await conPgBoss.estadosDelPedido(sinTrabajo)).toEqual([]);
    await barrer(base, conPgBoss);
    await sigueEnCurso(conTrabajo);
    await quedoFallido(sinTrabajo);
  });

  it("REQ-PLA-011: el puerto «sin trabajo» que exporta el módulo deja fallar al pedido vencido, como antes de T1-263", async () => {
    const base = baseNueva();
    const id = await enCursoDesde(base);
    await trabajoEn(id, "retry");
    expect(await SIN_TRABAJOS_EN_LA_COLA.estadosDelPedido(id)).toEqual([]);
    await barrer(base, SIN_TRABAJOS_EN_LA_COLA);
    await quedoFallido(id);
  });

  it("REQ-PLA-011: carrera: si un reintento retoma el pedido entre la lectura de la cola y el update, no lo falla", async () => {
    const base = baseNueva();
    const id = await enCursoDesde(base);
    const retomado = mas(base, HORA);
    await barrer(base, {
      async estadosDelPedido(pedidoId) {
        if (pedidoId !== id) return conPgBoss.estadosDelPedido(pedidoId);
        // La lectura dice «sin trabajo vivo» y, antes del update, un trabajo pasa a `active` y suma un intento.
        await marcarEnCurso(entorno.db, id, { reloj: relojFijo(retomado) });
        return ["failed"];
      },
    });
    expect(await fila(id)).toMatchObject({ estado: "en-curso", intentos: 2, en_curso_en: retomado });
    expect(await fallas(id)).toHaveLength(0);
  });

  it("REQ-PLA-011: si el puerto falla, el barrido falla sin pasar a `fallido` el pedido (lo reintenta la próxima corrida)", async () => {
    const base = baseNueva();
    const id = await enCursoDesde(base);
    await expect(
      barrer(base, {
        estadosDelPedido: async () => {
          throw new Error("pg-boss no responde");
        },
      }),
    ).rejects.toThrow("pg-boss no responde");
    await sigueEnCurso(id);
  });
});

describe("la tarea programada exportacion.vencer-pedidos con el puerto (T1-263)", () => {
  const contexto = () => ({
    trabajoId: "prueba",
    db: entorno.db as unknown as Kysely<object>,
    senal: new AbortController().signal,
  });

  it("REQ-PLA-011: sin el puerto la tarea no se puede armar", () => {
    for (const sinPuerto of [undefined, {}, { reloj: relojFijo(AHORA) }, { trabajos: {} }, { trabajos: null }]) {
      expect(() => crearTareaDeVencimiento(sinPuerto as never)).toThrow(
        expect.objectContaining({ codigo: "puerto-de-trabajos-faltante" }),
      );
    }
  });

  it("REQ-PLA-011: la tarea armada con el puerto de pg-boss no falla un pedido con su trabajo en `retry` y sí uno sin trabajo", async () => {
    const base = baseNueva();
    const protegido = await enCursoDesde(base);
    const sinTrabajo = await enCursoDesde(base);
    await trabajoEn(protegido, "retry");
    await crearTareaDeVencimiento({ reloj: corteDe(base), trabajos: conPgBoss }).manejar(contexto());
    await sigueEnCurso(protegido);
    await quedoFallido(sinTrabajo);
  });

  it("REQ-PLA-011: la tarea que registra `apps/worker` (`tareas`) usa el puerto «sin trabajo» hasta T1-267", async () => {
    const [tarea] = tareas;
    expect(tarea?.nombre).toBe("exportacion.vencer-pedidos");
    // `tareas` corre con el reloj del sistema: se adelanta dos días solo `Date` (la base sigue con su `now()`). Un
    // pedido con su trabajo en `retry` falla igual, porque el puerto transitorio responde «sin trabajo».
    const id = await enCursoDesde(new Date());
    await trabajoEn(id, "retry");
    vi.useFakeTimers({ toFake: ["Date"], now: Date.now() + 2 * DIA });
    try {
      await tarea?.manejar(contexto());
    } finally {
      vi.useRealTimers();
    }
    await quedoFallido(id);
  });
});
