// Lo que el módulo STC aporta al worker: sus handlers de eventos y sus tareas programadas. `apps/worker` los registra
// una sola vez (`apps/worker/src/registro.ts`, T1-85) y las tareas siguientes del módulo solo suman acá.
import type { Kysely } from "@crm/db";
import type { Suscriptor } from "@crm/eventos";
import { type Reloj, relojDelSistema } from "@crm/nucleo";
import { type Calendario, validarFecha } from "@crm/plazos";
import { avisarVencimientosDeLicencias } from "./aplicacion/avisos.ts";
import { avisarLineasQueNoPuedenOperar, type ConcesionDeLosAvisos } from "./aplicacion/avisosDeLinea.ts";
import type { TablasDeStc } from "./db/esquema.ts";

/**
 * Forma de una tarea programada del worker (`TareaProgramada` de `apps/worker/src/tareas.ts`), escrita acá porque un
 * módulo no importa una app. Es compatible con ella: el worker le pasa un contexto con al menos estos campos.
 */
export type TareaDeStc = {
  /** `stc.<proposito>`: único en todo el sistema y nombre de su cola en pg-boss. */
  nombre: `stc.${string}`;
  /** Expresión cron de 5 campos (o 6, con segundos al principio). */
  cron: string;
  zonaHoraria?: string;
  manejar(contexto: { trabajoId: string; db: Kysely<object>; senal: AbortSignal }): Promise<void>;
};

export type { ConcesionDeLosAvisos } from "./aplicacion/avisosDeLinea.ts";

export const suscriptores: readonly Suscriptor[] = [];

/**
 * La tarea de avisos (REQ-STC-002): corre todos los días, con el reloj de @crm/plazos; cada aviso se emite una sola vez
 * aunque la tarea corra de nuevo.
 */
const tareaDeAvisos = (
  avisar: (db: Kysely<TablasDeStc>, ahora: Date) => Promise<void>,
  reloj: Reloj = relojDelSistema,
): TareaDeStc => ({
  nombre: "stc.avisos-de-licencia",
  cron: "17 6 * * *",
  zonaHoraria: "America/Argentina/Buenos_Aires",
  manejar: ({ db }) => avisar(db as unknown as Kysely<TablasDeStc>, reloj.ahora()),
});

/**
 * Los datos de la concesión que usan los avisos, y los que cambian los tests, con la misma forma que en tráfico. El
 * `calendario` son los días hábiles en los que se avisa cada día; por omisión, los administrativos (`@crm/plazos`).
 */
export type ConfiguracionDeTareas = ConcesionDeLosAvisos & { reloj?: Reloj; calendario?: Calendario };

/**
 * Las tareas del módulo con los datos de la concesión: avisa la licencia que vence en 90 y en 30 días, la vencida y la
 * línea de la concesión sin un sistema que pueda operar (antes y después de la TdP). Una TdP que no es una fecha
 * `AAAA-MM-DD` falla acá, al armar el worker, y no cada madrugada.
 */
export function crearTareasDeStc({ reloj, calendario, ...concesion }: ConfiguracionDeTareas): readonly TareaDeStc[] {
  validarFecha(concesion.tomaDePosesion, "tomaDePosesion");
  return [
    tareaDeAvisos(async (db, ahora) => {
      await avisarVencimientosDeLicencias(db, ahora);
      await avisarLineasQueNoPuedenOperar(db, concesion, ahora, calendario);
    }, reloj),
  ];
}

/**
 * La tarea sin los datos de la concesión: solo avisa a 90 y 30 días del vencimiento. Se conserva hasta que `apps/worker`
 * use `crearTareasDeStc` (T1-389): se registra una de las dos listas, nunca las dos.
 */
export const tareas: readonly TareaDeStc[] = [
  tareaDeAvisos(async (db, ahora) => {
    await avisarVencimientosDeLicencias(db, ahora);
  }),
];
