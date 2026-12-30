// Tareas programadas (informes, relojes de plazos, recordatorios) con el cron de pg-boss (ADR 0003 y 0008).
// Sin duplicar aunque corran dos workers:
//  - El cron de pg-boss reclama cada pasada con una fila en la base (solo una instancia evalúa los cron por
//    intervalo) y archiva cada ocurrencia con un singletonKey por minuto: dos pasadas sobre la misma
//    ocurrencia encolan un solo trabajo.
//  - Cada tarea es una cola con política `singleton`: nunca dos ejecuciones a la vez, aunque una tarea dure más
//    que su intervalo o se encole a mano con `ejecutarAhora`.
// Como todo handler, una tarea es idempotente: pg-boss la reintenta si falla, dos veces enseguida (su valor por
// omisión) o las que diga `reintentos`. Con 0, la que falla queda `failed` y el próximo intento es la corrida siguiente
// del cron: un trabajo fallido no ocupa la cola `singleton`.
// De cada intento que falla queda en el log dónde falló, y pg-boss recibe una `TareaFallida` con el código: nunca el
// mensaje, que puede citar un dato de una persona (Ley 25.326, arts. 4 y 9; T1-540 y T1-582).
import type { Kysely } from "@crm/db";
import { codigoSeguro } from "@crm/eventos/fallas";
import { PgBoss, type SendOptions } from "pg-boss";
import { dejarEnElLog, TrabajoFallido } from "./fallas.ts";
import type { Log } from "./log.ts";
import { RegistroInvalido } from "./registroInvalido.ts";

export const ZONA_HORARIA_POR_DEFECTO = "America/Argentina/Buenos_Aires";

export type ContextoDeTarea = {
  /** Id del trabajo de pg-boss: sirve de clave de idempotencia y de rastro en el log. */
  trabajoId: string;
  db: Kysely<object>;
  log: Log;
  /** Se aborta si el trabajo vence (expireInSeconds) o el apagado agota su espera. */
  senal: AbortSignal;
};

export type TareaProgramada = {
  /** Único en todo el sistema: `<modulo>.<proposito>`. Es también el nombre de su cola en pg-boss. */
  nombre: string;
  /** Expresión cron de 5 campos (o 6, con segundos al principio). */
  cron: string;
  /** Zona horaria en la que se lee el cron. Por defecto, America/Argentina/Buenos_Aires. */
  zonaHoraria?: string;
  /** Reintentos después del primer intento (`retryLimit`). Por defecto, los de pg-boss (2, sin espera). */
  reintentos?: number;
  manejar(contexto: ContextoDeTarea): Promise<void>;
};

const NOMBRE_DE_TAREA = /^[a-z][a-z0-9-]*(\.[a-z0-9-]+)+$/;

// Solo para leer las expresiones con el mismo intérprete que usa el cron de pg-boss: no se conecta nunca.
let interprete: PgBoss | undefined;

export function validarTareas(tareas: readonly TareaProgramada[]) {
  interprete ??= new PgBoss({ connectionString: "postgres://validacion@localhost/validacion" });
  const nombres = new Set<string>();
  for (const tarea of tareas) {
    if (!NOMBRE_DE_TAREA.test(tarea.nombre)) {
      throw new RegistroInvalido(`Tarea con nombre inválido "${tarea.nombre}": usá <modulo>.<proposito>`);
    }
    if (nombres.has(tarea.nombre)) throw new RegistroInvalido(`Tarea repetida: ${tarea.nombre}`);
    nombres.add(tarea.nombre);
    const { reintentos } = tarea;
    if (reintentos !== undefined && (!Number.isInteger(reintentos) || reintentos < 0)) {
      throw new RegistroInvalido(`La tarea ${tarea.nombre} tiene una cantidad de reintentos inválida: ${reintentos}`);
    }
    const zona = tarea.zonaHoraria ?? ZONA_HORARIA_POR_DEFECTO;
    try {
      new Intl.DateTimeFormat("es-AR", { timeZone: zona });
    } catch {
      throw new RegistroInvalido(`La tarea ${tarea.nombre} tiene una zona horaria inexistente: "${zona}"`);
    }
    // Una regla RRULE también la acepta pg-boss, pero acá se pide cron: es lo que leen las personas del equipo.
    const valido = !tarea.cron.trim().toUpperCase().includes("FREQ=");
    try {
      if (!valido) throw new Error("no es una expresión cron");
      interprete.previewSchedule(tarea.cron, { tz: zona, count: 1 });
    } catch (error) {
      const motivo = error instanceof Error ? error.message : String(error);
      throw new RegistroInvalido(
        `La tarea ${tarea.nombre} tiene un cron que no se puede leer ("${tarea.cron}"): ${motivo}`,
      );
    }
  }
}

/**
 * Opciones de cada envío de una tarea, por su cron o a mano. Van en el envío y no en la cola porque `createQueue` no
 * cambia una cola que ya existe: un cambio de `reintentos` rige desde el próximo arranque.
 */
export function opcionesDeEnvioDe({ reintentos }: TareaProgramada): SendOptions {
  return reintentos === undefined ? {} : { retryLimit: reintentos };
}

export type OpcionesDeRegistro = {
  boss: PgBoss;
  db: Kysely<object>;
  log: Log;
  sondeoSegundos: number;
};

/** Lo que pg-boss guarda de una tarea que falló. En `name` sigue la clase del error, con su código si tiene. */
export class TareaFallida extends TrabajoFallido {
  constructor(tarea: string, error: unknown) {
    super(tarea, error);
    this.name = codigoSeguro(error);
  }
}

/** Crea la cola, el cron y el worker de cada tarea; quita el cron de las tareas que ya no están registradas. */
export async function registrarTareas(
  tareas: readonly TareaProgramada[],
  { boss, db, log, sondeoSegundos }: OpcionesDeRegistro,
) {
  const registradas = new Set(tareas.map((t) => t.nombre));
  for (const schedule of await boss.getSchedules()) {
    if (!registradas.has(schedule.name)) {
      await boss.unschedule(schedule.name, schedule.key);
      log.info({ tarea: schedule.name }, "cron quitado: la tarea ya no está registrada");
    }
  }
  for (const tarea of tareas) {
    // createQueue no cambia una cola que ya existe: la política queda la del primer arranque.
    await boss.createQueue(tarea.nombre, { policy: "singleton" });
    await boss.schedule(tarea.nombre, tarea.cron, null, {
      ...opcionesDeEnvioDe(tarea),
      tz: tarea.zonaHoraria ?? ZONA_HORARIA_POR_DEFECTO,
    });
    await boss.work(tarea.nombre, { pollingIntervalSeconds: sondeoSegundos }, async (trabajos) => {
      for (const trabajo of trabajos) {
        const inicio = Date.now();
        const rastro = { tarea: tarea.nombre, trabajoId: trabajo.id };
        try {
          await tarea.manejar({ trabajoId: trabajo.id, db, log, senal: trabajo.signal });
          log.info({ ...rastro, ms: Date.now() - inicio }, "tarea terminada");
        } catch (error) {
          const texto = `falló un intento de la tarea ${tarea.nombre}`;
          dejarEnElLog(log, { cola: tarea.nombre, id: trabajo.id }, error, rastro, texto);
          throw new TareaFallida(tarea.nombre, error);
        }
      }
    });
  }
}
