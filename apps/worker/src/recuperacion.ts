// La corrida de una tarea de una vez por día que se perdió porque el worker estaba apagado a su hora (T1-688; REQ-PLA-004).
// pg-boss no encola lo que se perdió (`missed: skip`), y con `missed: once` el trabajo no diría de qué día es. Al arrancar se
// busca la última hora en que tenía que salir y, si no hay ningún trabajo desde entonces, se encola uno que lleva esa hora
// en `data`.
//  - Qué corrió lo dice `pgboss.job`: pg-boss guarda un trabajo 7 días después de terminado, y 14 si nadie lo tomó. Acá se
//    mira a lo sumo un día para atrás.
//  - Que dos workers a la vez encolen uno solo lo garantiza la base: el id del trabajo sale de la tarea y de la hora, y es
//    clave primaria.
//  - Corre después del arranque y sin que nadie la espere. Si no se puede mirar o encolar, queda en el log y se vuelve a
//    intentar al minuto: nunca frena ni tumba al worker.
import { createHash } from "node:crypto";
import type { Reloj } from "@crm/nucleo";
import type { JobWithMetadata, PgBoss } from "pg-boss";
import { dejarEnElLog } from "./fallas.ts";
import type { Log } from "./log.ts";
import type { Temporizador } from "./mantenimiento.ts";
import { type CronsPrevios, opcionesDeEnvioDe, type TareaProgramada, zonaDe } from "./tareas.ts";

/**
 * Lo que tarda como mucho el cron en encolar lo suyo: pg-boss encola lo que venció en el último minuto. La recuperada sale
 * después, y ahí vuelve a mirar si hizo falta.
 */
const ESPERA_AL_CRON_MS = 2 * 60_000;
const REINTENTAR_EN_MS = 60_000;
const DIA_MS = 24 * 60 * 60_000;

export type ColaDeTareas = Pick<PgBoss, "findJobs" | "previewSchedule" | "send">;

/** La última hora, hasta `ahora`, en que tenía que salir una tarea de una vez por día. */
export function ultimaHora(boss: Pick<PgBoss, "previewSchedule">, tarea: TareaProgramada, ahora: Date): Date | null {
  const desde = new Date(ahora.getTime() - DIA_MS);
  const [hora] = boss.previewSchedule(tarea.cron, { tz: zonaDe(tarea), from: desde, count: 1 });
  return hora && hora <= ahora ? hora : null;
}

/** El mismo id para la misma corrida, la encole quien la encole. */
export function idDeLaRecuperada(tarea: string, teniaQueSalir: Date): string {
  const h = createHash("sha256").update(`${tarea} ${teniaQueSalir.toISOString()}`).digest("hex");
  // Con la forma de un UUID versión 8 (RFC 9562), la de los que define cada aplicación.
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-8${h.slice(13, 16)}-a${h.slice(17, 20)}-${h.slice(20, 32)}`;
}

/** Si después de encolar una recuperada apareció la corrida del cron: arrancó justo a la hora. */
export async function yaLaEncoloElCron(
  boss: Pick<PgBoss, "findJobs">,
  recuperada: Pick<JobWithMetadata, "id" | "name" | "createdOn">,
  teniaQueSalir: Date,
): Promise<boolean> {
  // Acotado: en un reintento del día siguiente, la corrida de ese día no reemplaza a la perdida.
  const hasta = recuperada.createdOn.getTime() + ESPERA_AL_CRON_MS;
  const trabajos = await boss.findJobs(recuperada.name);
  return trabajos.some((t) => t.id !== recuperada.id && t.createdOn >= teniaQueSalir && t.createdOn.getTime() <= hasta);
}

export type Recuperacion = {
  /** Empieza a mirar y vuelve enseguida. */
  iniciar(): void;
  /** Cancela lo programado; la promesa espera a lo que estaba en curso. */
  detener(): Promise<void>;
};

export type OpcionesDeRecuperacion = {
  tareas: readonly TareaProgramada[];
  /** Los cron que ya estaban guardados antes de este arranque: una tarea nueva no perdió nada. */
  cronsPrevios: CronsPrevios;
  boss: ColaDeTareas;
  log: Log;
  reloj: Reloj;
  temporizador: Temporizador;
};

export function crearRecuperacion({
  tareas,
  cronsPrevios,
  boss,
  log,
  reloj,
  temporizador,
}: OpcionesDeRecuperacion): Recuperacion {
  let detenida = false;
  let cancelar: (() => void) | undefined;
  let enCurso: Promise<void> = Promise.resolve();

  async function encolarSiSePerdio(tarea: TareaProgramada) {
    const ahora = reloj.ahora();
    const teniaQueSalir = ultimaHora(boss, tarea, ahora);
    const guardado = cronsPrevios.get(tarea.nombre);
    if (!teniaQueSalir || !guardado || guardado > teniaQueSalir) return;
    // También cuenta la que falló: agotó sus intentos y ya quedó en el log (T1-667).
    if ((await boss.findJobs(tarea.nombre)).some((t) => t.createdOn >= teniaQueSalir)) return;
    if (detenida) return;
    const esperaMs = teniaQueSalir.getTime() + ESPERA_AL_CRON_MS - ahora.getTime();
    const id = await boss.send(
      tarea.nombre,
      { teniaQueSalir: teniaQueSalir.toISOString() },
      {
        ...opcionesDeEnvioDe(tarea),
        id: idDeLaRecuperada(tarea.nombre, teniaQueSalir),
        startAfter: esperaMs > 0 ? Math.ceil(esperaMs / 1000) : 0,
      },
    );
    // Sin id, la encoló otro worker.
    if (id) {
      const rastro = { tarea: tarea.nombre, trabajoId: id, teniaQueSalir: teniaQueSalir.toISOString() };
      log.warn(rastro, "la tarea no salió a su hora: se encola la corrida perdida");
    }
  }

  async function vuelta(pendientes: readonly TareaProgramada[]) {
    const faltan: TareaProgramada[] = [];
    for (const tarea of pendientes) {
      if (detenida) return;
      try {
        await encolarSiSePerdio(tarea);
      } catch (error) {
        const texto = "no se pudo ver si se perdió una corrida: se vuelve a intentar";
        dejarEnElLog(log, { cola: tarea.nombre }, error, { tarea: tarea.nombre }, texto);
        faltan.push(tarea);
      }
    }
    if (faltan.length && !detenida) cancelar = temporizador(() => correr(faltan), REINTENTAR_EN_MS);
  }

  function correr(pendientes: readonly TareaProgramada[]) {
    cancelar = undefined;
    enCurso = vuelta(pendientes);
    return enCurso;
  }

  return {
    iniciar() {
      void correr(tareas.filter((t) => t.recuperaLaPerdida));
    },
    async detener() {
      detenida = true;
      cancelar?.();
      await enCurso;
    },
  };
}
