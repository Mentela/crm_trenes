// Lo que el módulo STC aporta al worker: sus handlers de eventos y sus tareas programadas. `apps/worker` los registra
// una sola vez (`apps/worker/src/registro.ts`, T1-85) y las tareas siguientes del módulo solo suman acá.
import type { Kysely } from "@crm/db";
import type { Suscriptor } from "@crm/eventos";
import { type Reloj, relojDelSistema } from "@crm/nucleo";
import { type Calendario, validarFecha } from "@crm/plazos";
import { avisarVencimientosDeLicencias } from "./aplicacion/avisos.ts";
import { avisarLineasQueNoPuedenOperar, type ConcesionDeLosAvisos } from "./aplicacion/avisosDeLinea.ts";
import { type FallaDeAviso, type LogDeAvisos, lanzarLoQueFallo, reunirFallas } from "./aplicacion/fallasDeAvisos.ts";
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
  manejar(contexto: {
    trabajoId: string;
    db: Kysely<object>;
    senal: AbortSignal;
    /** El log del worker (pino), si lo pasa: ahí queda cada línea que falló. */
    log?: LogDeAvisos;
  }): Promise<void>;
};

export type { ConcesionDeLosAvisos } from "./aplicacion/avisosDeLinea.ts";

export const suscriptores: readonly Suscriptor[] = [];

/**
 * Los datos de la concesión que usan los avisos, y los que cambian los tests, con la misma forma que en tráfico. El
 * `calendario` son los días hábiles en los que se avisa cada día; por omisión, los administrativos (`@crm/plazos`).
 */
export type ConfiguracionDeTareas = ConcesionDeLosAvisos & { reloj?: Reloj; calendario?: Calendario };

/**
 * Las tareas del módulo con los datos de la concesión: avisa la licencia que vence en 90 y en 30 días, la vencida y la
 * línea de la concesión sin un sistema que pueda operar (antes y después de la TdP). Corre todos los días, con el reloj
 * de @crm/plazos (REQ-STC-002); cada aviso se emite una sola vez aunque la tarea corra de nuevo. Una TdP que no es una
 * fecha `AAAA-MM-DD` falla acá, al armar el worker, y no cada madrugada. Si una línea falla, o una de las dos funciones
 * entera, lo demás avisa igual: al terminar se lanza lo que falló, para que el trabajo se reintente (T1-684).
 */
export function crearTareasDeStc({
  reloj = relojDelSistema,
  calendario,
  ...concesion
}: ConfiguracionDeTareas): readonly TareaDeStc[] {
  validarFecha(concesion.tomaDePosesion, "tomaDePosesion");
  const tarea = "stc.avisos-de-licencia";
  return [
    {
      nombre: tarea,
      cron: "17 6 * * *",
      zonaHoraria: "America/Argentina/Buenos_Aires",
      async manejar({ trabajoId, db, log }) {
        const dbDeStc = db as unknown as Kysely<TablasDeStc>;
        const ahora = reloj.ahora();
        const fallas: FallaDeAviso[] = [];
        const alFallar = (falla: FallaDeAviso) => fallas.push(falla);
        const todas = reunirFallas(alFallar);
        await todas.en({ aviso: "licencia-por-vencer" }, async () => {
          await avisarVencimientosDeLicencias(dbDeStc, ahora, alFallar);
        });
        await todas.en({ aviso: "licencia-vencida y linea-sin-sistema" }, async () => {
          await avisarLineasQueNoPuedenOperar(dbDeStc, concesion, ahora, calendario, alFallar);
        });
        lanzarLoQueFallo(fallas, { tarea, trabajoId }, log);
      },
    },
  ];
}
