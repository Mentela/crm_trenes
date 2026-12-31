// Trabajos a demanda con payload (ADR 0003 y 0008; T1-126): a diferencia de las tareas programadas (tareas.ts), no
// tienen cron: los encola un evento del outbox (o `Worker.encolar`) con su payload, y el worker los corre con la
// política de cola de cada uno.
//  - Nombre `<modulo>.<proposito>`: es también el de su cola en pg-boss, así que no se repite con ninguna tarea.
//  - Esquema del payload (`validar`): un payload que no valida se rechaza sin reintento (el trabajo queda `cancelled`
//    en pg-boss) y queda en el log. Se valida al encolar y otra vez al correr.
//  - Política de cola: `createQueue` no cambia una cola existente (ver tareas.ts), así que el arranque compara la
//    política de la cola con la del trabajo y, si no coincide, no arranca.
//  - `encoladoPor`: el evento que lo encola. El worker arma un suscriptor del despachador que valida los datos del
//    evento con el esquema del trabajo y lo encola dentro de la transacción de la recepción (idempotente por
//    `evento.id`, ADR 0003: si la recepción ya existe, el despachador no lo vuelve a correr).
// Como todo handler, `manejar` es idempotente: pg-boss lo reintenta si lanza. De cada intento queda en el log dónde
// falló (T1-582); pg-boss guarda en `pgboss.job.output` lo que se lanza, con todas sus propiedades, así que recibe un
// `TrabajoFallido` con el código y sin el mensaje, que puede citar un dato de una persona (Ley 25.326, art. 4; T1-512).
import type { Kysely, Transaction } from "@crm/db";
import type { Evento, Suscriptor } from "@crm/eventos";
import { CompiledQuery } from "kysely";
import type { PgBoss, QueuePolicy, SendOptions } from "pg-boss";
import { dejarEnElLog, TrabajoFallido } from "./fallas.ts";
import type { Log } from "./log.ts";
import { RegistroInvalido } from "./registroInvalido.ts";
import type { ContextoDeTarea } from "./tareas.ts";

export type ContextoDeTrabajo = Omit<ContextoDeTarea, "atrasoMs"> & {
  /** Número de intento (1 en el primero). */
  intento: number;
  /** Si este intento es el último: si falla, pg-boss ya no lo reintenta. */
  ultimoIntento: boolean;
  /** Si el worker se está apagando: un aborto por apagado no es un vencimiento (el trabajo vuelve a la cola). */
  apagando(): boolean;
};

export type ColaDeTrabajo<P> = {
  /** Política de pg-boss de la cola (`exclusive`: uno solo en cola o activo por `singletonKey`). */
  politica: QueuePolicy;
  /** Segundos que puede estar activo antes de vencer (`expireInSeconds`). */
  vencimientoSegundos: number;
  /** Reintentos después del primer intento (`retryLimit`). */
  reintentos: number;
  /** Espera antes del primer reintento, que se duplica en cada uno (`retryDelay` con `retryBackoff`). */
  esperaSegundos: number;
  /** `singletonKey` de cada envío. */
  claveUnica?(payload: P): string;
};

export type MantenimientoDelProceso = {
  /** Sus fallas quedan `failed` en la cola `<trabajo>.<proposito>`, que nadie atiende. */
  proposito: string;
  /** Espera entre el final de una vuelta y la siguiente. */
  cadaMs: number;
  /** Si lanza, la vuelta queda fallida con el código del error; el worker sigue y la repite en la próxima. */
  correr(contexto: { log: Log; db: Kysely<object> }): Promise<void>;
};

/** La cola donde quedan las vueltas fallidas del mantenimiento de un trabajo. */
export const colaDeFallasDe = (trabajo: string, proposito: string) => `${trabajo}.${proposito}`;

/** Lo que admite `setTimeout`: con más, Node la correría enseguida y sin parar. */
const ESPERA_MAXIMA_MS = 2 ** 31 - 1;

export type TrabajoADemanda<P = unknown> = {
  /** Único en todo el sistema: `<modulo>.<proposito>`. Es también el nombre de su cola en pg-boss. */
  nombre: string;
  /** Esquema del payload: devuelve el payload validado o lanza. */
  validar(payload: unknown): P;
  cola: ColaDeTrabajo<P>;
  /** El evento que lo encola: un suscriptor `suscriptor` del despachador, solo para `tipo` en su `version`. */
  encoladoPor?: { suscriptor: string; tipo: string; version: number };
  /** Lo que cada worker hace en su propio disco, al arrancar y después con su reloj (mantenimiento.ts). */
  enCadaProceso?: MantenimientoDelProceso;
  manejar(payload: P, contexto: ContextoDeTrabajo): Promise<void>;
};

const NOMBRE = /^[a-z][a-z0-9-]*(\.[a-z0-9-]+)+$/;

/** Nombres válidos y únicos, sin repetir los de las tareas programadas (cada uno es una cola de pg-boss). */
export function validarTrabajos(trabajos: readonly TrabajoADemanda[], tareas: readonly { nombre: string }[] = []) {
  const nombres = new Set(tareas.map((t) => t.nombre));
  for (const trabajo of trabajos) {
    if (!NOMBRE.test(trabajo.nombre)) {
      throw new RegistroInvalido(`Trabajo con nombre inválido "${trabajo.nombre}": usá <modulo>.<proposito>`);
    }
    if (nombres.has(trabajo.nombre)) throw new RegistroInvalido(`Trabajo repetido: ${trabajo.nombre}`);
    nombres.add(trabajo.nombre);
    const { vencimientoSegundos, reintentos, esperaSegundos } = trabajo.cola;
    if (!Number.isInteger(vencimientoSegundos) || vencimientoSegundos < 1) {
      throw new RegistroInvalido(`El trabajo ${trabajo.nombre} necesita un vencimiento entero de al menos 1 s`);
    }
    if (!Number.isInteger(reintentos) || reintentos < 0 || !(esperaSegundos >= 0)) {
      throw new RegistroInvalido(`El trabajo ${trabajo.nombre} tiene una política de reintentos inválida`);
    }
    if (trabajo.enCadaProceso) {
      const { proposito, cadaMs } = trabajo.enCadaProceso;
      const cola = colaDeFallasDe(trabajo.nombre, proposito);
      if (!NOMBRE.test(cola)) throw new RegistroInvalido(`Mantenimiento con nombre inválido "${cola}"`);
      if (nombres.has(cola)) throw new RegistroInvalido(`Trabajo repetido: ${cola}`);
      nombres.add(cola);
      if (!Number.isInteger(cadaMs) || cadaMs < 1 || cadaMs > ESPERA_MAXIMA_MS) {
        throw new RegistroInvalido(`El mantenimiento ${cola} tiene una espera inválida: ${cadaMs}`);
      }
    }
  }
}

/** Opciones de la cola en pg-boss: las heredan los trabajos que se envían. */
export function opcionesDeCola(trabajo: TrabajoADemanda<never>) {
  const { politica, vencimientoSegundos, reintentos, esperaSegundos } = trabajo.cola;
  return {
    policy: politica,
    expireInSeconds: vencimientoSegundos,
    retryLimit: reintentos,
    retryDelay: esperaSegundos,
    retryBackoff: esperaSegundos > 0,
  };
}

/** Opciones de un envío: las de la cola, explícitas, y la `singletonKey` del payload. */
export function opcionesDeEnvio<P>(trabajo: TrabajoADemanda<P>, payload: P): SendOptions {
  const { policy: _, ...cola } = opcionesDeCola(trabajo as TrabajoADemanda<never>);
  const claveUnica = trabajo.cola.claveUnica?.(payload);
  return { ...cola, ...(claveUnica ? { singletonKey: claveUnica } : {}) };
}

/** Adaptador para que pg-boss escriba dentro de una transacción de Kysely. */
export const adaptadorDe = (trx: Transaction<object>) => ({
  async executeSql(texto: string, valores: unknown[] = []) {
    const { rows } = await trx.executeQuery(CompiledQuery.raw(texto, valores));
    return { rows: rows as unknown[] as Record<string, unknown>[] };
  },
});

/**
 * Encola `trabajo` con `payload` (validado). Devuelve el id, o `null` si la política de la cola no lo dejó entrar
 * porque ya hay uno en cola o activo con la misma `singletonKey`.
 */
export async function encolarTrabajo<P>(
  boss: PgBoss,
  trabajo: TrabajoADemanda<P>,
  payload: unknown,
  trx?: Transaction<object>,
): Promise<string | null> {
  const validado = trabajo.validar(payload);
  return boss.send(trabajo.nombre, validado as object, {
    ...opcionesDeEnvio(trabajo, validado),
    ...(trx ? { db: adaptadorDe(trx) } : {}),
  });
}

/** Los suscriptores que encolan los trabajos con `encoladoPor`. `boss` se pide al recibir: existe ya iniciado. */
export function suscriptoresDeTrabajos(trabajos: readonly TrabajoADemanda[], boss: () => PgBoss): Suscriptor[] {
  return trabajos.flatMap((trabajo) => {
    const disparo = trabajo.encoladoPor;
    if (!disparo) return [];
    return [
      {
        nombre: disparo.suscriptor,
        tipos: [disparo.tipo],
        async manejar(evento: Evento, trx: Transaction<object>) {
          if (evento.version !== disparo.version) {
            throw new Error(
              `${disparo.suscriptor}: ${evento.tipo} v${evento.version} no es la versión que conoce (v${disparo.version})`,
            );
          }
          await encolarTrabajo(boss(), trabajo, evento.datos, trx);
        },
      },
    ];
  });
}

export type OpcionesDeRegistroDeTrabajos = {
  boss: PgBoss;
  db: Kysely<object>;
  log: Log;
  sondeoSegundos: number;
  apagando(): boolean;
  /** Los `manejar` que están corriendo: el apagado espera a los que pg-boss abandona antes de cerrar la base. */
  enCurso: Set<Promise<void>>;
};

/** La política de una cola existente no coincide con la del trabajo: el worker no arranca. */
export class PoliticaDeColaDistinta extends Error {
  constructor(nombre: string, actual: string, esperada: string) {
    super(
      `La cola ${nombre} existe con la política ${actual} y el trabajo pide ${esperada}: createQueue no cambia una cola ` +
        "existente. Vaciala y borrala (deleteQueue) o cambiala a mano antes de arrancar el worker.",
    );
    this.name = "PoliticaDeColaDistinta";
  }
}

/** Crea la cola de cada trabajo, verifica su política y la atiende. */
export async function registrarTrabajos(
  trabajos: readonly TrabajoADemanda[],
  { boss, db, log, sondeoSegundos, apagando, enCurso }: OpcionesDeRegistroDeTrabajos,
) {
  for (const trabajo of trabajos) {
    await boss.createQueue(trabajo.nombre, opcionesDeCola(trabajo as TrabajoADemanda<never>));
    const cola = await boss.getQueue(trabajo.nombre);
    if (cola?.policy !== trabajo.cola.politica) {
      throw new PoliticaDeColaDistinta(trabajo.nombre, String(cola?.policy), String(trabajo.cola.politica));
    }
  }
  for (const trabajo of trabajos) {
    await boss.work(
      trabajo.nombre,
      { pollingIntervalSeconds: sondeoSegundos, batchSize: 1, includeMetadata: true },
      async (lote) => {
        for (const job of lote) {
          const enLaCola = { cola: trabajo.nombre, id: job.id };
          const rastro = { trabajo: trabajo.nombre, trabajoId: job.id };
          const intento = job.retryCount + 1;
          const ultimoIntento = job.retryCount >= job.retryLimit;
          try {
            let payload: unknown;
            try {
              payload = trabajo.validar(job.data);
            } catch (error) {
              // Sin reintento: el mismo payload no va a validar la próxima vez.
              dejarEnElLog(log, enLaCola, error, rastro, "payload inválido: trabajo rechazado");
              await boss.cancel(trabajo.nombre, job.id);
              continue;
            }
            const inicio = Date.now();
            // En una función `async`: si `manejar` lanza de forma síncrona, también es una promesa rechazada.
            const manejando = (async () =>
              trabajo.manejar(payload, {
                trabajoId: job.id,
                db,
                log,
                senal: job.signal,
                intento,
                ultimoIntento,
                apagando,
              }))();
            enCurso.add(manejando);
            try {
              await manejando;
            } finally {
              enCurso.delete(manejando);
            }
            log.info({ ...rastro, ms: Date.now() - inicio }, "trabajo terminado");
          } catch (error) {
            // Todo lo que falle acá, también al cancelar o al escribir en el log, llega a pg-boss solo como su código.
            const campos = { ...rastro, intento, ultimoIntento };
            dejarEnElLog(log, enLaCola, error, campos, "falló un intento del trabajo");
            throw new TrabajoFallido(trabajo.nombre, error);
          }
        }
      },
    );
  }
}
