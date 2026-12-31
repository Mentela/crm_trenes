// Tareas programadas (informes, relojes de plazos, recordatorios) con el cron de pg-boss (ADR 0003 y 0008).
// Sin duplicar aunque corran dos workers:
//  - El cron de pg-boss reclama cada pasada con una fila en la base (solo una instancia evalúa los cron por
//    intervalo) y archiva cada ocurrencia con un singletonKey por minuto: dos pasadas sobre la misma
//    ocurrencia encolan un solo trabajo.
//  - Cada tarea es una cola con política `singleton`: nunca dos ejecuciones a la vez, aunque una tarea dure más
//    que su intervalo o se encole a mano con `ejecutarAhora`.
// Como todo handler, una tarea es idempotente: pg-boss la reintenta si falla, dos veces enseguida (su valor por
// omisión) o las que diga `reintentos`. Con 0, la que falla queda `failed` y el próximo intento es la corrida siguiente
// del cron: un trabajo fallido no ocupa la cola `singleton`. Con `espera`, cada reintento espera más que el anterior
// (T1-667). Tampoco ocupa la cola el que espera su reintento: la política solo impide dos trabajos `active` a la vez.
// De cada intento que falla queda en el log dónde falló, y pg-boss recibe una `TareaFallida` con el código: nunca el
// mensaje, que puede citar un dato de una persona (Ley 25.326, arts. 4 y 9; T1-540 y T1-582).
import type { Kysely } from "@crm/db";
import { codigoSeguro } from "@crm/eventos/fallas";
import type { Reloj } from "@crm/nucleo";
import { PgBoss, type SendOptions } from "pg-boss";
import { dejarEnElLog, TrabajoFallido } from "./fallas.ts";
import type { Log } from "./log.ts";
import { yaLaEncoloElCron } from "./recuperacion.ts";
import { RegistroInvalido } from "./registroInvalido.ts";

export const ZONA_HORARIA_POR_DEFECTO = "America/Argentina/Buenos_Aires";

export type ContextoDeTarea = {
  /** Id del trabajo de pg-boss: sirve de clave de idempotencia y de rastro en el log. */
  trabajoId: string;
  db: Kysely<object>;
  log: Log;
  /**
   * Milisegundos desde la hora en que tenía que salir hasta que empezó este intento: la hora en que se encoló, que un
   * reintento conserva, o la que se perdió, si se recuperó al arrancar. Con esto una tarea sabe de qué día es (T1-667 y
   * T1-688).
   */
  atrasoMs: number;
  /** Se aborta si el trabajo vence (expireInSeconds) o el apagado agota su espera. */
  senal: AbortSignal;
};

/**
 * La espera entre reintentos, que se duplica en cada uno (`retryBackoff` de pg-boss 12.38). La del reintento n es al azar
 * entre `inicialSegundos * 2^(n-1)` y el doble, y nunca más que `maximaSegundos`. Se cuenta desde que falló el intento.
 */
export type EsperaEntreReintentos = { inicialSegundos: number; maximaSegundos: number };

/** El vencimiento de un trabajo por omisión en pg-boss (`expireInSeconds`): lo que dura un intento como mucho. */
const VENCIMIENTO_DE_UN_INTENTO_SEGUNDOS = 15 * 60;

/**
 * Los reintentos de una tarea que corre una vez por día: si falla, la corrida siguiente es al otro día, y lo que la hizo
 * fallar puede durar más que tres intentos seguidos (la auditoría ocupada, T1-667). Suman entre 61 y 90 minutos de espera.
 * Con lo que tarda cada intento (15 minutos como mucho, el vencimiento por omisión de pg-boss) terminan mucho antes de la
 * corrida siguiente.
 */
export const REINTENTOS_DE_UNA_VEZ_POR_DIA = {
  reintentos: 6,
  espera: { inicialSegundos: 60, maximaSegundos: 1800 },
} as const satisfies Pick<TareaProgramada, "reintentos" | "espera">;

/**
 * Lo más que puede tardar el último de esos reintentos en empezar. Un trabajo con más atraso no se está reintentando: el
 * worker estuvo apagado (T1-688).
 */
export const LO_QUE_DURAN_LOS_REINTENTOS_MS =
  Array.from({ length: REINTENTOS_DE_UNA_VEZ_POR_DIA.reintentos }, (_, i) => {
    const { inicialSegundos, maximaSegundos } = REINTENTOS_DE_UNA_VEZ_POR_DIA.espera;
    return Math.min(maximaSegundos, inicialSegundos * 2 ** (i + 1)) + VENCIMIENTO_DE_UN_INTENTO_SEGUNDOS;
  }).reduce((suma, segundos) => suma + segundos, 0) * 1000;

export type TareaProgramada = {
  /** Único en todo el sistema: `<modulo>.<proposito>`. Es también el nombre de su cola en pg-boss. */
  nombre: string;
  /** Expresión cron de 5 campos (o 6, con segundos al principio). */
  cron: string;
  /** Zona horaria en la que se lee el cron. Por defecto, America/Argentina/Buenos_Aires. */
  zonaHoraria?: string;
  /** Reintentos después del primer intento (`retryLimit`). Por defecto, los de pg-boss (2, sin espera). */
  reintentos?: number;
  /** La espera antes de cada uno de los `reintentos`. Sin ella, enseguida. */
  espera?: EsperaEntreReintentos;
  /**
   * Si el worker estaba apagado a su hora, la última corrida perdida sale al arrancar (recuperacion.ts, T1-688). Solo para
   * las de una vez por día, con un cron `minuto hora * * *`.
   */
  recuperaLaPerdida?: boolean;
  manejar(contexto: ContextoDeTarea): Promise<void>;
};

export const zonaDe = ({ zonaHoraria }: TareaProgramada) => zonaHoraria ?? ZONA_HORARIA_POR_DEFECTO;

const UNA_VEZ_POR_DIA = /^\d+ \d+ \* \* \*$/;
const NOMBRE_DE_TAREA = /^[a-z][a-z0-9-]*(\.[a-z0-9-]+)+$/;

// Solo para leer las expresiones con el mismo intérprete que usa el cron de pg-boss: no se conecta nunca.
let interprete: PgBoss | undefined;

function esperaValida({ reintentos, espera }: TareaProgramada): boolean {
  if (!reintentos || !espera) return false;
  const { inicialSegundos, maximaSegundos } = espera;
  return (
    [inicialSegundos, maximaSegundos].every(Number.isInteger) &&
    inicialSegundos >= 1 &&
    maximaSegundos >= inicialSegundos
  );
}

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
    if (tarea.espera && !esperaValida(tarea)) {
      throw new RegistroInvalido(
        `La tarea ${tarea.nombre} tiene una espera inválida: necesita reintentos y segundos enteros, con la máxima desde la inicial`,
      );
    }
    if (tarea.recuperaLaPerdida && !UNA_VEZ_POR_DIA.test(tarea.cron)) {
      throw new RegistroInvalido(`La tarea ${tarea.nombre} recupera la corrida perdida y no corre una vez por día`);
    }
    const zona = zonaDe(tarea);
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
 * cambia una cola que ya existe: un cambio de `reintentos` o de `espera` rige desde el próximo arranque.
 */
export function opcionesDeEnvioDe({ reintentos, espera }: TareaProgramada): SendOptions {
  return {
    ...(reintentos === undefined ? {} : { retryLimit: reintentos }),
    ...(espera ? { retryDelay: espera.inicialSegundos, retryBackoff: true, retryDelayMax: espera.maximaSegundos } : {}),
  };
}

export type OpcionesDeRegistro = {
  boss: PgBoss;
  db: Kysely<object>;
  log: Log;
  sondeoSegundos: number;
  /** El reloj con que se cuenta el atraso de una corrida recuperada, el mismo con que se la encoló. */
  reloj: Reloj;
};

/** Cuándo se guardó por primera vez el cron de cada tarea. */
export type CronsPrevios = ReadonlyMap<string, Date>;

/** Lo que pg-boss guarda de una tarea que falló. En `name` sigue la clase del error, con su código si tiene. */
export class TareaFallida extends TrabajoFallido {
  constructor(tarea: string, error: unknown) {
    super(tarea, error);
    this.name = codigoSeguro(error);
  }
}

/** La hora que lleva una corrida recuperada (recuperacion.ts); las que encola el cron o una persona no llevan datos. */
function horaQueSePerdio(data: unknown): Date | null {
  const { teniaQueSalir } = (data ?? {}) as { teniaQueSalir?: unknown };
  return typeof teniaQueSalir === "string" ? new Date(teniaQueSalir) : null;
}

/**
 * Crea la cola, el cron y el worker de cada tarea; quita el cron de las tareas que ya no están registradas. Devuelve los
 * que ya estaban guardados.
 */
export async function registrarTareas(
  tareas: readonly TareaProgramada[],
  { boss, db, log, sondeoSegundos, reloj }: OpcionesDeRegistro,
): Promise<CronsPrevios> {
  const registradas = new Set(tareas.map((t) => t.nombre));
  const guardados = await boss.getSchedules();
  for (const schedule of guardados) {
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
      tz: zonaDe(tarea),
    });
    // Con los metadatos llega `createdOn`, que pg-boss conserva en cada reintento.
    await boss.work(
      tarea.nombre,
      { pollingIntervalSeconds: sondeoSegundos, includeMetadata: true },
      async (trabajos) => {
        for (const trabajo of trabajos) {
          const inicio = Date.now();
          const rastro = { tarea: tarea.nombre, trabajoId: trabajo.id };
          try {
            const perdida = horaQueSePerdio(trabajo.data);
            if (perdida && (await yaLaEncoloElCron(boss, trabajo, perdida))) {
              log.info(rastro, "la corrida no se había perdido: la encoló el cron");
              continue;
            }
            // `createdOn` lo pone la base: si su reloj va adelantado, no hay atraso.
            const desdeEntonces = perdida
              ? reloj.ahora().getTime() - perdida.getTime()
              : inicio - trabajo.createdOn.getTime();
            const atrasoMs = Math.max(0, desdeEntonces);
            await tarea.manejar({ trabajoId: trabajo.id, db, log, atrasoMs, senal: trabajo.signal });
            log.info({ ...rastro, ms: Date.now() - inicio }, "tarea terminada");
            if (perdida) {
              log.info({ ...rastro, teniaQueSalir: perdida.toISOString() }, "se recuperó una corrida perdida");
            }
          } catch (error) {
            const texto = `falló un intento de la tarea ${tarea.nombre}`;
            dejarEnElLog(log, { cola: tarea.nombre, id: trabajo.id }, error, rastro, texto);
            throw new TareaFallida(tarea.nombre, error);
          }
        }
      },
    );
  }
  return new Map(guardados.map((g) => [g.name, g.createdOn]));
}
