// El worker (ADR 0003 y 0008): un proceso aparte de la API, del mismo código y sobre la misma base, que
//  - deja la base lista al arrancar (esquema.ts, ADR 0011): en producción solo comprueba que el despliegue ya
//    migró; en desarrollo migra (el migrador toma un lock: la API y otro worker pueden arrancar a la vez),
//  - levanta pg-boss con su cron y su mantenimiento,
//  - corre el despachador del outbox de @crm/eventos con los handlers (`Suscriptor`) de cada módulo,
//  - y las tareas programadas, sin duplicarlas aunque haya dos instancias (ver tareas.ts).
// Nada de estado de negocio en memoria: pasar a dos instancias es solo levantar otra.
import { fileURLToPath } from "node:url";
import { crearDb, crearPool } from "@crm/db";
import { crearDespachador, type Despachador, type Suscriptor } from "@crm/eventos";
import { PgBoss } from "pg-boss";
import type { Configuracion } from "./configuracion.ts";
import { prepararEsquema } from "./esquema.ts";
import type { Log } from "./log.ts";
import { registrarTareas, type TareaProgramada, validarTareas } from "./tareas.ts";

export const RAIZ_DEL_MONOREPO = fileURLToPath(new URL("../../../", import.meta.url));

export type OpcionesDeWorker = {
  configuracion: Configuracion;
  suscriptores?: readonly Suscriptor[];
  tareas?: readonly TareaProgramada[];
  log: Log;
};

export type Worker = {
  iniciar(): Promise<void>;
  /** Encola ya una tarea programada, fuera de su cron (respeta la política singleton). Devuelve el id del trabajo. */
  ejecutarAhora(nombre: string): Promise<string>;
  /** Apagado prolijo: deja de tomar trabajo, espera el que está en curso (hasta `apagadoMaxMs`) y cierra. */
  detener(): Promise<void>;
};

/** Espera `promesa` hasta `ms`; devuelve false si se agotó el tiempo. */
async function conTope(promesa: Promise<unknown>, ms: number): Promise<boolean> {
  let temporizador: ReturnType<typeof setTimeout> | undefined;
  const tope = new Promise<false>((listo) => {
    temporizador = setTimeout(() => listo(false), ms);
  });
  try {
    return await Promise.race([promesa.then(() => true), tope]);
  } finally {
    clearTimeout(temporizador);
  }
}

export function crearWorker({ configuracion, suscriptores = [], tareas = [], log }: OpcionesDeWorker): Worker {
  validarTareas(tareas);
  const porNombre = new Set(tareas.map((t) => t.nombre));

  let pool: ReturnType<typeof crearPool> | undefined;
  let boss: PgBoss | undefined;
  let despachador: Despachador | undefined;
  let arranque: Promise<void> | undefined;
  let deteniendo: Promise<void> | undefined;

  async function arrancar() {
    pool = crearPool({ url: configuracion.databaseUrl, max: 5 });
    pool.on("error", (error) => log.error({ err: error }, "error en una conexión ociosa del pool"));
    const db = crearDb<object>(pool);
    await prepararEsquema({ configuracion, pool, raiz: RAIZ_DEL_MONOREPO, log });

    const cronSegundos = configuracion.cronSegundos;
    boss = new PgBoss({
      connectionString: configuracion.databaseUrl,
      max: 5,
      schedule: true,
      supervise: true,
      cronMonitorIntervalSeconds: cronSegundos,
      cronWorkerIntervalSeconds: Math.min(cronSegundos, 5),
    });
    boss.on("error", (error) => log.error({ err: error }, "error de pg-boss"));
    await boss.start();

    despachador = crearDespachador({
      db,
      boss,
      suscriptores,
      alFallar: (error) => log.error({ err: error }, "error al despachar el outbox"),
    });
    await despachador.iniciar({ cadaMs: configuracion.despachoCadaMs, sondeoSegundos: configuracion.sondeoSegundos });
    await registrarTareas(tareas, { boss, db, log, sondeoSegundos: configuracion.sondeoSegundos });
    log.info({ suscriptores: suscriptores.length, tareas: tareas.length }, "worker iniciado");
  }

  async function iniciar() {
    if (arranque || deteniendo) throw new Error("El worker ya se inició o se está deteniendo");
    arranque = arrancar();
    try {
      await arranque;
    } catch (error) {
      // Lo que alcanzó a abrirse (pool, pg-boss) se cierra: un arranque fallido no deja conexiones colgadas.
      await detener();
      throw error;
    }
  }

  async function ejecutarAhora(nombre: string): Promise<string> {
    if (!porNombre.has(nombre)) throw new Error(`La tarea ${nombre} no está registrada en este worker`);
    if (!boss || deteniendo) throw new Error("El worker no está iniciado");
    const id = await boss.send(nombre, null);
    if (!id) throw new Error(`pg-boss no encoló la tarea ${nombre}`);
    return id;
  }

  async function apagar() {
    // Una señal en medio del arranque espera a que termine (o falle) antes de cerrar lo que abrió: si no,
    // pg-boss podría quedar iniciado después del apagado.
    await arranque?.catch(() => {});
    const limite = Date.now() + configuracion.apagadoMaxMs;
    const restante = () => Math.max(limite - Date.now(), 1000);
    // 1. El despachador deja de barrer el outbox y espera los handlers de sus colas que estén corriendo.
    if (despachador && !(await conTope(despachador.detener(), restante()))) {
      log.warn("el despachador no terminó a tiempo: pg-boss devuelve sus trabajos a la cola");
    }
    // 2. pg-boss deja de tomar trabajos y espera las tareas en curso; lo que no termine a tiempo vuelve a la
    //    cola para otro worker (por eso todo handler es idempotente).
    await boss?.stop({ graceful: true, timeout: restante(), close: true });
    await pool?.end();
  }

  function detener(): Promise<void> {
    deteniendo ??= apagar();
    return deteniendo;
  }

  return { iniciar, ejecutarAhora, detener };
}
