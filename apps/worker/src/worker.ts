// El worker (ADR 0003 y 0008): un proceso aparte de la API, del mismo código y sobre la misma base, con su propio rol
// (crm_worker, DATABASE_URL_WORKER, ADR 0018), que
//  - antes que nada, comprueba la marca de la base (marcaDeProduccion.ts, T1-386): en producción exige
//    `entorno=produccion`, y fuera de producción la rechaza,
//  - deja la base lista al arrancar (esquema.ts, ADR 0011): en producción solo comprueba que el despliegue ya
//    migró; en desarrollo migra (el migrador toma un lock: la API y otro worker pueden arrancar a la vez),
//  - levanta pg-boss con su cron y su mantenimiento (en producción sin instalar ni migrar su esquema, ADR 0018),
//  - corre el despachador del outbox de @crm/eventos con los handlers (`Suscriptor`) de cada módulo,
//  - las tareas programadas, sin duplicarlas aunque haya dos instancias (ver tareas.ts), y la corrida
//    diaria que se perdió con el worker apagado (ver recuperacion.ts),
//  - los trabajos a demanda con payload, con la política de cola de cada uno (ver trabajos.ts),
//  - y el mantenimiento del disco de este proceso, con su propio reloj (ver mantenimiento.ts).
// Nada de estado de negocio en memoria: pasar a dos instancias es solo levantar otra.
import { fileURLToPath } from "node:url";
import { crearDb, crearPool } from "@crm/db";
import { crearDespachador, type Despachador, type Suscriptor } from "@crm/eventos";
import { FallaDeTrabajo } from "@crm/eventos/fallas";
import { type Reloj, relojDelSistema } from "@crm/nucleo";
import { PgBoss } from "pg-boss";
import type { Configuracion } from "./configuracion.ts";
import { comoPgBossDesactualizado, prepararEsquema } from "./esquema.ts";
import { avisoDelDespachador, dejarEnElLog, escribir, escribirFalla, fallaDePgBoss } from "./fallas.ts";
import type { Log } from "./log.ts";
import { crearMantenimiento, type Mantenimiento, type Temporizador, temporizadorDelSistema } from "./mantenimiento.ts";
import { comprobarMarca } from "./marcaDeProduccion.ts";
import { crearRecuperacion, type Recuperacion } from "./recuperacion.ts";
import { opcionesDeEnvioDe, registrarTareas, type TareaProgramada, validarTareas } from "./tareas.ts";
import {
  encolarTrabajo,
  registrarTrabajos,
  suscriptoresDeTrabajos,
  type TrabajoADemanda,
  validarTrabajos,
} from "./trabajos.ts";

export const RAIZ_DEL_MONOREPO = fileURLToPath(new URL("../../../", import.meta.url));

/**
 * Lo que el apagado espera, después de `apagadoMaxMs`, a los trabajos que pg-boss abandonó: ya tienen la señal abortada
 * y solo les queda dejar escrito cómo terminaron y borrar sus archivos temporales. El orquestador tiene que dar al
 * proceso más que la suma de los dos antes de matarlo.
 */
const CIERRE_DE_TRABAJOS_ABANDONADOS_MS = 5000;

export type OpcionesDeWorker = {
  configuracion: Configuracion;
  suscriptores?: readonly Suscriptor[];
  tareas?: readonly TareaProgramada[];
  /** Trabajos a demanda con payload; los que tienen `encoladoPor` suman su suscriptor al despachador. */
  trabajos?: readonly TrabajoADemanda[];
  /** Recibe el pg-boss ya iniciado, antes de atender ninguna cola: el de `componerModulos`, que lo da a las tareas. */
  alIniciarPgBoss?: (boss: PgBoss) => void;
  log: Log;
  /** Solo para los tests: el reloj de las vueltas de mantenimiento y de la recuperación que no se pudo encolar. */
  temporizador?: Temporizador;
  /** Solo para los tests: la hora con que se busca la corrida diaria perdida. La misma que la de `componerModulos`. */
  reloj?: Reloj;
};

export type Worker = {
  iniciar(): Promise<void>;
  /** Encola ya una tarea programada, fuera de su cron (respeta la política singleton). Devuelve el id del trabajo. */
  ejecutarAhora(nombre: string): Promise<string>;
  /**
   * Encola un trabajo a demanda con su payload (validado con su esquema). Devuelve el id, o `null` si la política de
   * su cola no lo dejó entrar (ya hay uno con la misma `singletonKey`).
   */
  encolar(nombre: string, payload: unknown): Promise<string | null>;
  /**
   * Apagado prolijo: deja de tomar trabajo, espera el que está en curso (hasta `apagadoMaxMs`, más el cierre de los
   * trabajos abandonados) y cierra.
   */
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

export function crearWorker({
  configuracion,
  suscriptores = [],
  tareas = [],
  trabajos = [],
  alIniciarPgBoss,
  log,
  temporizador = temporizadorDelSistema,
  reloj = relojDelSistema,
}: OpcionesDeWorker): Worker {
  validarTareas(tareas);
  validarTrabajos(trabajos, tareas);
  const porNombre = new Map(tareas.map((t) => [t.nombre, t]));
  const trabajosPorNombre = new Map(trabajos.map((t) => [t.nombre, t]));
  const deLosTrabajos = suscriptoresDeTrabajos(trabajos, () => {
    if (!boss) throw new Error("El worker no está iniciado");
    return boss;
  });

  let pool: ReturnType<typeof crearPool> | undefined;
  let boss: PgBoss | undefined;
  let despachador: Despachador | undefined;
  let mantenimiento: Mantenimiento | undefined;
  let recuperacion: Recuperacion | undefined;
  let arranque: Promise<void> | undefined;
  let deteniendo: Promise<void> | undefined;
  const trabajosEnCurso = new Set<Promise<void>>();

  async function arrancar() {
    // Antes que nada: sobre la base equivocada no se migra, no arranca pg-boss y no se registra ninguna tarea (T1-386).
    await comprobarMarca(configuracion);
    pool = crearPool({ url: configuracion.databaseUrl, max: 5 });
    pool.on("error", (error) => escribirFalla(log, error, {}, "error en una conexión ociosa del pool"));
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
      // ADR 0018 (opción ii): en producción el esquema `pgboss` lo instala y lo actualiza el migrador (migración de
      // @crm/eventos); el worker atiende como crm_worker, sin CREATE, y solo comprueba que esté en la versión que
      // espera la librería. Fuera de producción lo instala la migración de desarrollo (T0-41 y T1-248).
      migrate: !configuracion.produccion,
    });
    boss.on("error", (error) => escribir(log, fallaDePgBoss(error), "error de pg-boss"));
    try {
      await boss.start();
    } catch (error) {
      throw configuracion.produccion ? comoPgBossDesactualizado(error) : error;
    }

    alIniciarPgBoss?.(boss);
    // Antes de atender ninguna cola.
    mantenimiento = crearMantenimiento({ trabajos, boss, db, log, temporizador });
    await mantenimiento.iniciar();
    // Las colas de los trabajos existen antes de que el despachador entregue un evento que los encola.
    await registrarTrabajos(trabajos, {
      boss,
      db,
      log,
      sondeoSegundos: configuracion.sondeoSegundos,
      apagando: () => deteniendo !== undefined,
      enCurso: trabajosEnCurso,
    });
    despachador = crearDespachador({
      db,
      boss,
      suscriptores: [...suscriptores, ...deLosTrabajos],
      // Llegan los trabajos fallidos de sus dos colas, lo que falla al barrer el outbox y sus avisos.
      alFallar: (error) => {
        const aviso = avisoDelDespachador(error);
        if (aviso) escribir(log, {}, aviso);
        // El primero de `errors` es el original, con sus causas adentro.
        else if (error instanceof FallaDeTrabajo) {
          dejarEnElLog(log, { cola: error.cola, id: error.trabajoId }, error.errors[0], {}, error.message);
        } else escribirFalla(log, error, {}, "falló el despacho de los eventos");
      },
    });
    await despachador.iniciar({ cadaMs: configuracion.despachoCadaMs, sondeoSegundos: configuracion.sondeoSegundos });
    const cronsPrevios = await registrarTareas(tareas, {
      boss,
      db,
      log,
      sondeoSegundos: configuracion.sondeoSegundos,
      reloj,
    });
    log.info(
      { suscriptores: suscriptores.length + deLosTrabajos.length, tareas: tareas.length, trabajos: trabajos.length },
      "worker iniciado",
    );
    // Sin esperarla: el worker ya atiende.
    recuperacion = crearRecuperacion({ tareas, cronsPrevios, boss, log, reloj, temporizador });
    recuperacion.iniciar();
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
    const tarea = porNombre.get(nombre);
    if (!tarea) throw new Error(`La tarea ${nombre} no está registrada en este worker`);
    if (!boss || deteniendo) throw new Error("El worker no está iniciado");
    const id = await boss.send(nombre, null, opcionesDeEnvioDe(tarea));
    if (!id) throw new Error(`pg-boss no encoló la tarea ${nombre}`);
    return id;
  }

  async function encolar(nombre: string, payload: unknown): Promise<string | null> {
    const trabajo = trabajosPorNombre.get(nombre);
    if (!trabajo) throw new Error(`El trabajo ${nombre} no está registrado en este worker`);
    if (!boss || deteniendo) throw new Error("El worker no está iniciado");
    return encolarTrabajo(boss, trabajo, payload);
  }

  async function apagar() {
    // Una señal en medio del arranque espera a que termine (o falle) antes de cerrar lo que abrió: si no,
    // pg-boss podría quedar iniciado después del apagado.
    await arranque?.catch(() => {});
    const limite = Date.now() + configuracion.apagadoMaxMs;
    const restante = () => Math.max(limite - Date.now(), 1000);
    // El reloj del mantenimiento se para ya. Una vuelta que está corriendo termina mientras se detiene el despachador, y
    // antes de cerrar pg-boss: si falla, todavía puede dejar su trabajo fallido.
    const mantenimientoDetenido = mantenimiento?.detener();
    const recuperacionDetenida = recuperacion?.detener();
    // 1. El despachador deja de barrer el outbox y espera los handlers de sus colas que estén corriendo.
    if (despachador && !(await conTope(despachador.detener(), restante()))) {
      log.warn("el despachador no terminó a tiempo: pg-boss devuelve sus trabajos a la cola");
    }
    if (
      mantenimientoDetenido &&
      !(await conTope(mantenimientoDetenido, Math.min(restante(), CIERRE_DE_TRABAJOS_ABANDONADOS_MS)))
    ) {
      log.warn("el apagado no esperó más al mantenimiento en curso");
    }
    // Le queda a lo sumo una consulta y un envío: si no terminan, la próxima vez que arranque un worker se vuelve a mirar.
    if (recuperacionDetenida) await conTope(recuperacionDetenida, Math.min(restante(), 1000));
    // 2. pg-boss deja de tomar trabajos y espera las tareas en curso; lo que no termine a tiempo vuelve a la
    //    cola para otro worker (por eso todo handler es idempotente). Una tarea sin reintentos queda fallida, y la
    //    retoma la corrida siguiente de su cron.
    await boss?.stop({ graceful: true, timeout: restante(), close: true });
    // 3. pg-boss aborta los trabajos a demanda que no terminaron y no los espera. Con la base cerrada (o el proceso
    //    terminado) no podrían registrar su falla ni borrar sus temporales: `exportacion.completa` dejaría el pedido en
    //    curso y los CSV en claro (T1-221).
    if (
      trabajosEnCurso.size &&
      !(await conTope(Promise.allSettled([...trabajosEnCurso]), CIERRE_DE_TRABAJOS_ABANDONADOS_MS))
    ) {
      log.warn({ trabajos: trabajosEnCurso.size }, "el apagado no esperó más a los trabajos abandonados");
    }
    await pool?.end();
  }

  function detener(): Promise<void> {
    deteniendo ??= apagar();
    return deteniendo;
  }

  return { iniciar, ejecutarAhora, encolar, detener };
}
