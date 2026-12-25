// La cola del trabajo `exportacion.completa` en el worker real (pg-boss y PostgreSQL de `pnpm infra`, S3 de prueba):
// el suscriptor de `exportacion.pedido-aprobado` lo encola con `{ pedidoId }`, `singletonKey` y el vencimiento de la
// constante; la política `exclusive` no deja dos por pedido; un payload inválido se rechaza sin reintento; un reintento
// retoma el pedido; el vencimiento lo deja `fallido`; y el arranque no sigue si la cola existe con otra política.
import { mkdir, readdir, rm, utimes, writeFile } from "node:fs/promises";
import path from "node:path";
import { COLA_INTERNA } from "@crm/eventos";
import { PgBoss } from "pg-boss";
import pino from "pino";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import type { Configuracion } from "../configuracion.ts";
import { PoliticaDeColaDistinta, type TrabajoADemanda } from "../trabajos.ts";
import { crearWorker, type Worker } from "../worker.ts";
import {
  crearTrabajoDeExportacionCompleta,
  type DependenciasDeExportacionCompleta,
  MOTIVO_APAGADO_EN_EL_ULTIMO_INTENTO,
  SUSCRIPTOR_DEL_PEDIDO_APROBADO,
  VENCIMIENTO_DEL_TRABAJO_SEGUNDOS,
} from "./exportacionCompleta.ts";
import {
  carpetasTemporales,
  type EntornoDeExportacion,
  filaDelPedido,
  logDePrueba,
  pedidoAprobado,
  prepararEntornoDeExportacion,
} from "./pruebas.test-utils.ts";

let entorno: EntornoDeExportacion;
const workers: Worker[] = [];
const clientes: PgBoss[] = [];

beforeAll(async () => {
  entorno = await prepararEntornoDeExportacion();
});

afterEach(async () => {
  for (const w of workers.splice(0)) await w.detener();
  for (const c of clientes.splice(0)) await c.stop({ graceful: false, close: true });
  // Cada test arranca con la cola vacía.
  await entorno.base.pool.query("delete from pgboss.job where name = 'exportacion.completa'").catch(() => undefined);
});

afterAll(() => entorno?.cerrar());

const TRABAJO = "exportacion.completa";

function configuracion(): Configuracion {
  return {
    produccion: false,
    databaseUrl: entorno.base.url,
    despachoCadaMs: 100,
    sondeoSegundos: 0.5,
    cronSegundos: 1,
    apagadoMaxMs: 10_000,
    nivelDeLog: "silent",
  };
}

function dependencias(cambios: Partial<DependenciasDeExportacionCompleta> = {}): DependenciasDeExportacionCompleta {
  return {
    databaseUrlExportacion: entorno.base.urlExportacion,
    almacen: entorno.almacen,
    vencimientoDias: 7,
    carpetaTemporal: entorno.temporales,
    ...cambios,
  };
}

async function iniciar(trabajos: TrabajoADemanda[], log = pino({ level: "silent" })) {
  const worker = crearWorker({ configuracion: configuracion(), trabajos, log });
  workers.push(worker);
  await worker.iniciar();
  return worker;
}

/** El trabajo real con un `manejar` que no termina hasta que el test lo suelta: para mirar la cola. */
function trabajoRetenido(cambios: Partial<DependenciasDeExportacionCompleta> = {}) {
  let soltar!: () => void;
  const suelto = new Promise<void>((listo) => (soltar = listo));
  const empezados: string[] = [];
  const trabajo = {
    ...crearTrabajoDeExportacionCompleta(dependencias(cambios)),
    async manejar({ pedidoId }: { pedidoId: string }) {
      empezados.push(pedidoId);
      await suelto;
    },
  };
  return { trabajo: trabajo as TrabajoADemanda, empezados, soltar };
}

type FilaDeTrabajo = {
  id: string;
  state: string;
  data: unknown;
  singleton_key: string | null;
  expire_seconds: number;
  retry_count: number;
};

async function trabajosEnCola(): Promise<FilaDeTrabajo[]> {
  const { rows } = await entorno.base.pool.query<FilaDeTrabajo>(
    `select id, state, data, singleton_key, expire_seconds, retry_count
       from pgboss.job where name = $1 order by created_on`,
    [TRABAJO],
  );
  return rows;
}

/** Un cliente de pg-boss aparte, para enviar lo que el worker no enviaría (o repetir una entrega del outbox). */
async function cliente() {
  const boss = new PgBoss({ connectionString: entorno.base.url, supervise: false, schedule: false });
  clientes.push(boss);
  await boss.start();
  return boss;
}

describe("suscriptor de exportacion.pedido-aprobado", () => {
  it("REQ-PLA-011: encola exportacion.completa con { pedidoId }, singletonKey y el vencimiento de la constante", async () => {
    const { trabajo, empezados, soltar } = trabajoRetenido();
    await iniciar([trabajo]);
    const pedidoId = await pedidoAprobado(entorno.base, { publicarEvento: true });

    await vi.waitFor(() => expect(empezados).toEqual([pedidoId]), { timeout: 15_000, interval: 100 });
    const [encolado] = await trabajosEnCola();
    expect(encolado).toMatchObject({ data: { pedidoId }, singleton_key: pedidoId });
    // 6 h, no los 900 s por omisión de pg-boss.
    expect(VENCIMIENTO_DEL_TRABAJO_SEGUNDOS).toBe(21_600);
    expect(encolado?.expire_seconds).toBe(VENCIMIENTO_DEL_TRABAJO_SEGUNDOS);
    soltar();
  });

  it("REQ-PLA-011: el mismo evento entregado dos veces encola un solo trabajo (idempotente por evento.id)", async () => {
    const { trabajo, empezados, soltar } = trabajoRetenido();
    soltar();
    await iniciar([trabajo]);
    const pedidoId = await pedidoAprobado(entorno.base, { publicarEvento: true });
    await vi.waitFor(async () => expect((await trabajosEnCola()).map((t) => t.state)).toEqual(["completed"]), {
      timeout: 15_000,
      interval: 100,
    });

    // El despachador vuelve a entregar el mismo evento al suscriptor (un trabajo de la cola interna repetido).
    const { rows } = await entorno.base.pool.query<{ id: string }>(
      "select id from eventos.outbox where tipo = 'exportacion.pedido-aprobado' and datos->>'pedidoId' = $1",
      [pedidoId],
    );
    const eventoId = rows[0]?.id;
    expect(eventoId).toBeTruthy();
    const boss = await cliente();
    const repetido = await boss.send(COLA_INTERNA, { suscriptor: SUSCRIPTOR_DEL_PEDIDO_APROBADO, eventoId });
    await vi.waitFor(
      async () => {
        const { rows: estado } = await entorno.base.pool.query<{ state: string }>(
          "select state from pgboss.job where id = $1",
          [repetido],
        );
        expect(estado[0]?.state).toBe("completed");
      },
      { timeout: 15_000, interval: 100 },
    );

    expect(await trabajosEnCola()).toHaveLength(1);
    expect(empezados).toEqual([pedidoId]);
  });
});

describe("política exclusive de la cola", () => {
  it("REQ-PLA-011: el mismo pedidoId en cola o activo no crea un segundo trabajo; dos pedidos, dos trabajos", async () => {
    const { trabajo, empezados, soltar } = trabajoRetenido();
    const worker = await iniciar([trabajo]);
    const [a, b] = ["0b8e3f5c-1d2a-4c3b-9e8f-7a6b5c4d3e2f", "1c9f4a6d-2e3b-4d4c-8f9a-8b7c6d5e4f3a"];

    // Uno activo (el handler lo retiene) y otro envío del mismo pedido mientras tanto.
    expect(await worker.encolar(TRABAJO, { pedidoId: a })).toBeTruthy();
    await vi.waitFor(() => expect(empezados).toEqual([a]), { timeout: 15_000, interval: 100 });
    expect(await worker.encolar(TRABAJO, { pedidoId: a })).toBeNull();

    // Otro pedido entra en la cola; un segundo envío de ese pedido mientras está en cola, no.
    expect(await worker.encolar(TRABAJO, { pedidoId: b })).toBeTruthy();
    expect(await worker.encolar(TRABAJO, { pedidoId: b })).toBeNull();

    const porPedido = (await trabajosEnCola()).map((t) => t.singleton_key);
    expect(porPedido.sort()).toEqual([a, b].sort());
    soltar();
  });

  it("REQ-PLA-011: si la cola existe con otra política, el worker no arranca", async () => {
    const boss = await cliente();
    // La cola quedó de los tests anteriores con su política: se rehace con otra, como una cola vieja de otro despliegue.
    await boss.deleteQueue(TRABAJO);
    await boss.createQueue(TRABAJO, { policy: "standard" });
    const { trabajo } = trabajoRetenido();
    const worker = crearWorker({ configuracion: configuracion(), trabajos: [trabajo], log: pino({ level: "silent" }) });
    workers.push(worker);
    try {
      await expect(worker.iniciar()).rejects.toThrow(PoliticaDeColaDistinta);
    } finally {
      await boss.deleteQueue(TRABAJO);
    }
  });

  it("REQ-PLA-011: un payload inválido se rechaza sin reintento y queda en el log", async () => {
    const { trabajo, empezados } = trabajoRetenido();
    const { log, lineas } = logDePrueba();
    const worker = await iniciar([trabajo], log);
    await expect(worker.encolar(TRABAJO, { pedidoId: "no-es-uuid" })).rejects.toMatchObject({
      codigo: "evento-invalido",
    });

    // Enviado sin pasar por el esquema (otro proceso, una versión vieja del contrato).
    const boss = await cliente();
    const id = await boss.send(TRABAJO, { pedidoId: "no-es-uuid", empresa: "otra" });

    await vi.waitFor(async () => expect((await trabajosEnCola()).map((t) => t.state)).toEqual(["cancelled"]), {
      timeout: 15_000,
      interval: 100,
    });
    expect((await trabajosEnCola())[0]?.retry_count).toBe(0);
    expect(empezados).toEqual([]);
    expect(lineas).toContainEqual(
      expect.objectContaining({ msg: "payload inválido: trabajo rechazado", trabajo: TRABAJO, trabajoId: id }),
    );
  });
});

describe("reintentos y vencimiento en la cola", () => {
  it("REQ-PLA-011: un trabajo que falla al subir se reintenta y el reintento deja el pedido listo", async () => {
    let subidas = 0;
    const almacen = {
      ...entorno.almacen,
      subir: async (entrada: Parameters<typeof entorno.almacen.subir>[0]) => {
        subidas++;
        if (subidas === 1) throw new Error("corte del almacén");
        return entorno.almacen.subir(entrada);
      },
    };
    await iniciar([crearTrabajoDeExportacionCompleta(dependencias({ almacen, cola: { esperaSegundos: 0 } }))]);
    const pedidoId = await pedidoAprobado(entorno.base, { publicarEvento: true });

    await vi.waitFor(async () => expect((await filaDelPedido(entorno.base, pedidoId)).estado).toBe("listo"), {
      timeout: 60_000,
      interval: 250,
    });
    const fila = await filaDelPedido(entorno.base, pedidoId);
    expect(fila.intentos).toBe(2);
    expect(fila.clave).toBe(`exportaciones/pedidos/${pedidoId}/intento-2.tar`);
    // El trabajo borra la carpeta en su `finally`, después de escribir el pedido.
    await vi.waitFor(async () => expect(await carpetasTemporales(entorno)).toEqual([]), { timeout: 10_000 });
  }, 90_000);

  it("REQ-PLA-011: si el trabajo vence en la cola, el pedido queda fallido con «venció el trabajo» sin carpeta", async () => {
    // Un almacén lento y un vencimiento de 2 s: pg-boss aborta el trabajo a mitad de la subida.
    const almacen = {
      ...entorno.almacen,
      subir: async (entrada: Parameters<typeof entorno.almacen.subir>[0]) => {
        await new Promise((listo) => setTimeout(listo, 4000));
        return entorno.almacen.subir(entrada);
      },
    };
    await iniciar([
      crearTrabajoDeExportacionCompleta(dependencias({ almacen, cola: { vencimientoSegundos: 2, reintentos: 0 } })),
    ]);
    const pedidoId = await pedidoAprobado(entorno.base, { publicarEvento: true });

    await vi.waitFor(async () => expect((await filaDelPedido(entorno.base, pedidoId)).estado).toBe("fallido"), {
      timeout: 30_000,
      interval: 250,
    });
    expect((await filaDelPedido(entorno.base, pedidoId)).motivo_de_falla).toBe("venció el trabajo");
    expect((await trabajosEnCola())[0]?.expire_seconds).toBe(2);
    // El trabajo borra la carpeta en su `finally`, después de escribir el pedido.
    await vi.waitFor(async () => expect(await carpetasTemporales(entorno)).toEqual([]), { timeout: 10_000 });
  }, 60_000);
});

describe("apagado y arranque del worker (T1-221)", () => {
  it("REQ-PLA-011: apagar el worker en el último intento deja el pedido fallido y no deja la carpeta en claro", async () => {
    let conLaFoto!: () => void;
    const empezo = new Promise<void>((listo) => (conLaFoto = listo));
    const trabajo = crearTrabajoDeExportacionCompleta(
      dependencias({
        cola: { reintentos: 0 },
        observar: {
          // Más que `apagadoMaxMs`: pg-boss abandona el trabajo, que recién después ve la señal abortada.
          async alAbrirFoto() {
            conLaFoto();
            await new Promise((listo) => setTimeout(listo, 2500));
          },
        },
      }),
    );
    const worker = crearWorker({
      configuracion: { ...configuracion(), apagadoMaxMs: 1000 },
      trabajos: [trabajo as TrabajoADemanda],
      log: pino({ level: "silent" }),
    });
    workers.push(worker);
    await worker.iniciar();
    const pedidoId = await pedidoAprobado(entorno.base);
    await worker.encolar(TRABAJO, { pedidoId });
    await empezo;

    await worker.detener();

    // Sin esperar más: después de `detener` el proceso sale.
    const fila = await filaDelPedido(entorno.base, pedidoId);
    expect(fila.estado).toBe("fallido");
    expect(fila.motivo_de_falla).toBe(MOTIVO_APAGADO_EN_EL_ULTIMO_INTENTO);
    expect(await carpetasTemporales(entorno)).toEqual([]);
    expect((await trabajosEnCola()).map((t) => t.state)).toEqual(["failed"]);
  }, 60_000);

  it("REQ-PLA-011: al arrancar borra los restos viejos de su carpeta temporal y deja los recientes", async () => {
    const [vieja, reciente] = ["crm-exportacion-vieja1", "crm-exportacion-nueva1"];
    for (const nombre of [vieja, reciente]) {
      await mkdir(path.join(entorno.temporales, nombre));
      await writeFile(path.join(entorno.temporales, nombre, "reclamos.csv"), "reclamante");
    }
    const antes = new Date(Date.now() - (VENCIMIENTO_DEL_TRABAJO_SEGUNDOS + 60) * 1000);
    await utimes(path.join(entorno.temporales, vieja), antes, antes);
    try {
      await iniciar([crearTrabajoDeExportacionCompleta(dependencias()) as TrabajoADemanda]);

      expect(await readdir(entorno.temporales)).toEqual([reciente]);
    } finally {
      await rm(path.join(entorno.temporales, vieja), { recursive: true, force: true });
      await rm(path.join(entorno.temporales, reciente), { recursive: true, force: true });
    }
  }, 60_000);
});
