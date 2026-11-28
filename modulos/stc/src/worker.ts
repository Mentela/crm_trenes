// Lo que el módulo STC aporta al worker: sus handlers de eventos y sus tareas programadas. `apps/worker` los registra
// una sola vez (`apps/worker/src/registro.ts`, T1-85) y las tareas siguientes del módulo solo suman acá.
import type { Kysely } from "@crm/db";
import type { Suscriptor } from "@crm/eventos";
import { relojDelSistema } from "@crm/nucleo";
import { avisarVencimientosDeLicencias } from "./aplicacion/avisos.ts";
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

export const suscriptores: readonly Suscriptor[] = [];

export const tareas: readonly TareaDeStc[] = [
  {
    // REQ-STC-002: avisa el vencimiento de cada licencia o contrato a 90 y 30 días (reloj de @crm/plazos). Corre todos
    // los días; cada aviso se emite una sola vez aunque la tarea corra de nuevo.
    nombre: "stc.avisos-de-licencia",
    cron: "17 6 * * *",
    zonaHoraria: "America/Argentina/Buenos_Aires",
    async manejar({ db }) {
      await avisarVencimientosDeLicencias(db as unknown as Kysely<TablasDeStc>, relojDelSistema.ahora());
    },
  },
];
