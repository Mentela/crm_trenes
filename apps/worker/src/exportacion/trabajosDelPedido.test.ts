// El barrido `exportacion.vencer-pedidos` pregunta a pg-boss por el trabajo del pedido (T1-267; REQ-PLA-011; técnico
// 9.2.6; ADR 0009 §2), contra PostgreSQL y pg-boss reales: la base la migra `crm_migrador`, y el adaptador y el worker
// corren como `crm_worker` (ADR 0018). La tarea es la que registra la composición y corre por su cola.
import { randomUUID } from "node:crypto";
import { type Kysely, sql } from "@crm/db";
import { type BaseDePrueba, crearBaseDePrueba } from "@crm/db/pruebas";
import {
  type BaseDelPedido,
  crearTareaDeVencimiento,
  type EstadoDelTrabajo,
  MOTIVO_EN_CURSO_SIN_TERMINAR,
  marcarEnCurso,
} from "@crm/exportacion/worker";
import { PgBoss } from "pg-boss";
import pino from "pino";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { componerModulos } from "../composicion.ts";
import { leerConfiguracionDeLosModulos } from "../configuracionDeLosModulos.ts";
import { marcarBase } from "../pruebas.test-utils.ts";
import { crearWorker, RAIZ_DEL_MONOREPO, type Worker } from "../worker.ts";
import { auditoriaDelPedido, filaDelPedido, pedidoAprobado } from "./pruebas.test-utils.ts";
import { type ColaDeTrabajos, crearTrabajosDelPedido } from "./trabajosDelPedido.ts";

const COLA = "exportacion.completa";
const VENCER_PEDIDOS = "exportacion.vencer-pedidos";
/** Un trabajo que nadie debe tomar durante el test: empieza (o se reintenta) dentro de una hora. */
const MAS_TARDE_SEGUNDOS = 3600;

let base: BaseDePrueba;
/** Un cliente de pg-boss con la credencial de producción del worker. */
let boss: PgBoss;
const workers: Worker[] = [];

beforeAll(async () => {
  base = await crearBaseDePrueba();
  await base.migrar(RAIZ_DEL_MONOREPO);
  await marcarBase(base);
  boss = new PgBoss({ connectionString: base.urlWorker, max: 2, schedule: false, supervise: false, migrate: false });
  boss.on("error", () => {});
  await boss.start();
  await crearCola();
}, 60_000);

afterEach(async () => {
  for (const worker of workers.splice(0)) await worker.detener();
  await base.pool.query("delete from pgboss.job where name = $1", [COLA]);
});

afterAll(async () => {
  await boss?.stop({ graceful: false, close: true });
  await base?.cerrar();
});

/** Como la crea el worker con el trabajo registrado: un solo trabajo vivo por pedido. */
const crearCola = () => boss.createQueue(COLA, { policy: "exclusive" });

/** Encola un trabajo del pedido y lo lleva a `estado` con la API de pg-boss. */
async function trabajoEn(pedidoId: string, estado: EstadoDelTrabajo, cola = COLA): Promise<string> {
  const tarde = estado === "created" || estado === "cancelled";
  const id = await boss.send(
    cola,
    { pedidoId },
    {
      singletonKey: pedidoId,
      retryLimit: estado === "retry" ? 1 : 0,
      retryDelay: MAS_TARDE_SEGUNDOS,
      ...(tarde ? { startAfter: MAS_TARDE_SEGUNDOS } : {}),
    },
  );
  if (id === null) throw new Error(`pg-boss no encoló el trabajo de ${pedidoId}`);
  if (estado === "cancelled") await boss.cancel(cola, id);
  if (["active", "retry", "completed", "failed"].includes(estado)) {
    const [tomado] = await boss.fetch(cola);
    expect(tomado?.id).toBe(id);
  }
  if (estado === "completed") await boss.complete(cola, id);
  if (estado === "retry" || estado === "failed") await boss.fail(cola, id);
  return id;
}

/** Un pedido `en-curso` cuyo último intento fue hace dos días: el barrido lo falla a las 24 h si no tiene trabajo vivo. */
async function pedidoEnCursoVencido(): Promise<string> {
  const id = await pedidoAprobado(base);
  await marcarEnCurso(base.db as unknown as BaseDelPedido, id);
  await base.db.transaction().execute(async (trx) => {
    // Las fechas no retroceden por la aplicación (trigger): se corren todas sin él, en el mismo orden.
    await sql`set local session_replication_role = replica`.execute(trx);
    await sql`update exportacion.pedidos
                 set pedido_en = now() - interval '4 days', resuelto_en = now() - interval '3 days',
                     en_curso_en = now() - interval '2 days'
               where id = ${id}`.execute(trx);
  });
  return id;
}

const fallas = async (id: string) => (await auditoriaDelPedido(base, id)).filter((a) => a.accion === "fallar");

async function sigueEnCurso(id: string) {
  expect(await filaDelPedido(base, id)).toMatchObject({ estado: "en-curso", motivo_de_falla: null });
  expect(await fallas(id)).toEqual([]);
}

async function quedoFallido(id: string) {
  expect(await filaDelPedido(base, id)).toMatchObject({
    estado: "fallido",
    motivo_de_falla: MOTIVO_EN_CURSO_SIN_TERMINAR,
  });
  expect(await fallas(id)).toHaveLength(1);
}

/** Corre la tarea con un adaptador armado a mano (con otro `limite` o una cola que falla), como `crm_worker`. */
const barrerCon = (cola: ColaDeTrabajos, limite?: number) =>
  crearTareaDeVencimiento({ trabajos: crearTrabajosDelPedido(() => cola, { limite }) }).manejar({
    trabajoId: "prueba",
    db: base.dbApp as unknown as Kysely<object>,
    senal: new AbortController().signal,
  });

/** El worker de producción con los módulos compuestos corre la tarea registrada; devuelve cómo terminó su trabajo. */
async function correrLaTareaRegistrada() {
  const worker = crearWorker({
    configuracion: {
      produccion: true,
      databaseUrl: base.urlWorker,
      despachoCadaMs: 100,
      sondeoSegundos: 0.5,
      cronSegundos: 1,
      apagadoMaxMs: 10_000,
      nivelDeLog: "silent",
    },
    // Sin la configuración de la exportación: este worker no atiende `exportacion.completa` ni toca sus trabajos.
    ...componerModulos({ configuracion: leerConfiguracionDeLosModulos({}) }),
    log: pino({ level: "silent" }),
  });
  workers.push(worker);
  await worker.iniciar();
  const id = await worker.ejecutarAhora(VENCER_PEDIDOS);
  return vi.waitFor(
    async () => {
      const { rows } = await base.pool.query<{ state: string }>("select state from pgboss.job where id = $1", [id]);
      expect(["completed", "failed"]).toContain(rows[0]?.state);
      return rows[0]?.state;
    },
    { timeout: 20_000, interval: 100 },
  );
}

const estadosDe = (pedidoId: string, limite?: number) =>
  crearTrabajosDelPedido(() => boss, { limite }).estadosDelPedido(pedidoId);

describe("adaptador de pg-boss del puerto TrabajosDeExportacion (T1-267)", () => {
  it("REQ-PLA-011: crm_worker tiene SELECT en la tabla de la cola y crm_app no entra en pgboss (ADR 0018)", async () => {
    const { rows } = await base.pool.query(
      `select has_schema_privilege('crm_worker', 'pgboss', 'USAGE') as esquema,
              has_table_privilege('crm_worker', 'pgboss.queue', 'SELECT') as colas,
              has_table_privilege('crm_worker', format('pgboss.%I', table_name), 'SELECT') as trabajos,
              has_schema_privilege('crm_app', 'pgboss', 'USAGE') as app_esquema,
              has_table_privilege('crm_app', format('pgboss.%I', table_name), 'SELECT') as app_trabajos
         from pgboss.queue where name = $1`,
      [COLA],
    );
    expect(rows).toEqual([{ esquema: true, colas: true, trabajos: true, app_esquema: false, app_trabajos: false }]);
  });

  for (const estado of ["created", "retry", "active", "completed", "failed", "cancelled"] as const) {
    it(`REQ-PLA-011: con el trabajo del pedido en \`${estado}\`, devuelve ese estado`, async () => {
      const pedidoId = randomUUID();
      await trabajoEn(pedidoId, estado);
      expect(await estadosDe(pedidoId)).toEqual([estado]);
    });
  }

  it("REQ-PLA-011: con un trabajo terminado y uno nuevo del mismo pedido, devuelve los dos estados", async () => {
    const pedidoId = randomUUID();
    await trabajoEn(pedidoId, "completed");
    await trabajoEn(pedidoId, "created");
    expect(await estadosDe(pedidoId)).toEqual(["completed", "created"]);
  });

  it("REQ-PLA-011: sin trabajo del pedido, con el de otro pedido o con el suyo en otra cola, devuelve la lista vacía", async () => {
    const pedidoId = randomUUID();
    expect(await estadosDe(pedidoId)).toEqual([]);
    await trabajoEn(randomUUID(), "created");
    await boss.createQueue("exportacion.otra-cola");
    await trabajoEn(pedidoId, "created", "exportacion.otra-cola");
    expect(await estadosDe(pedidoId)).toEqual([]);
  });

  for (const cantidad of [4, 5]) {
    it(`REQ-PLA-011: con ${cantidad} trabajos y páginas de 2, devuelve los de todas las páginas`, async () => {
      const pedidoId = randomUUID();
      for (let i = 1; i < cantidad; i++) await trabajoEn(pedidoId, "completed");
      await trabajoEn(pedidoId, "created");
      expect(await estadosDe(pedidoId, 2)).toEqual([...Array(cantidad - 1).fill("completed"), "created"]);
    });
  }

  it("REQ-PLA-011: si pg-boss borra el trabajo del que sigue la página, lanza y el barrido no toca el pedido", async () => {
    const id = await pedidoEnCursoVencido();
    for (let i = 0; i < 3; i++) await trabajoEn(id, "completed");
    // El mantenimiento de pg-boss borra los trabajos terminados y viejos: acá, justo entre las dos páginas.
    const conBorrado: ColaDeTrabajos = {
      getQueue: (nombre) => boss.getQueue(nombre),
      async findJobs(nombre, opciones) {
        if (opciones?.after) await base.pool.query("delete from pgboss.job where id = $1", [opciones.after]);
        return boss.findJobs(nombre, opciones);
      },
    };
    await expect(barrerCon(conBorrado, 2)).rejects.toThrow("after names a row that no longer exists");
    await sigueEnCurso(id);
  });

  it("REQ-PLA-011: con más trabajos terminados que el límite de la página y el último vivo, el barrido no falla el pedido", async () => {
    const [vivo, terminado] = [await pedidoEnCursoVencido(), await pedidoEnCursoVencido()];
    for (const id of [vivo, terminado]) for (let i = 0; i < 4; i++) await trabajoEn(id, "completed");
    await trabajoEn(vivo, "created");
    await barrerCon(boss, 2);
    await sigueEnCurso(vivo);
    await quedoFallido(terminado);
  });
});

describe("la tarea exportacion.vencer-pedidos que registra la composición (T1-267)", () => {
  it("REQ-PLA-011: no falla un pedido vencido con su trabajo en la cola, y sí los que no tienen ninguno vivo", async () => {
    const enRetry = await pedidoEnCursoVencido();
    const conDos = await pedidoEnCursoVencido();
    const terminado = await pedidoEnCursoVencido();
    const sinTrabajo = await pedidoEnCursoVencido();
    await trabajoEn(enRetry, "retry");
    await trabajoEn(conDos, "completed");
    await trabajoEn(conDos, "created");
    await trabajoEn(terminado, "failed");

    expect(await correrLaTareaRegistrada()).toBe("completed");

    await sigueEnCurso(enRetry);
    await sigueEnCurso(conDos);
    await quedoFallido(terminado);
    await quedoFallido(sinTrabajo);
  }, 60_000);

  it("REQ-PLA-011: si la cola no existe (fuera de producción, sin exportación), no hay trabajo y el pedido vencido falla", async () => {
    const id = await pedidoEnCursoVencido();
    await base.pool.query("select pgboss.delete_queue($1)", [COLA]);
    try {
      expect(await correrLaTareaRegistrada()).toBe("completed");
    } finally {
      await crearCola();
    }
    await quedoFallido(id);
  }, 60_000);

  it("REQ-PLA-011: sin pg-boss iniciado, la tarea compuesta falla y no toca el pedido", async () => {
    const id = await pedidoEnCursoVencido();
    const { tareas } = componerModulos({ configuracion: leerConfiguracionDeLosModulos({}) });
    const [tarea, ...repetidas] = tareas.filter((t) => t.nombre === VENCER_PEDIDOS);
    expect(repetidas).toEqual([]);
    await expect(
      tarea?.manejar({
        trabajoId: "prueba",
        db: base.dbApp as unknown as Kysely<object>,
        log: pino({ level: "silent" }),
        atrasoMs: 0,
        senal: new AbortController().signal,
      }),
    ).rejects.toThrow("pg-boss no está iniciado");
    await sigueEnCurso(id);
  });
});
