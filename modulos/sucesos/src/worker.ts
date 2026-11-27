// Lo que el módulo de sucesos aporta al worker: sus handlers de eventos y sus tareas programadas. `apps/worker` los
// registra una sola vez (`apps/worker/src/registro.ts`, T1-62) y las tareas siguientes del módulo solo suman acá.
import type { Kysely } from "@crm/db";
import type { Suscriptor } from "@crm/eventos";

/**
 * Forma de una tarea programada del worker (`TareaProgramada` de `apps/worker/src/tareas.ts`), escrita acá porque un
 * módulo no importa una app. Es compatible con ella: el worker le pasa un contexto con al menos estos campos.
 */
export type TareaDeSucesos = {
  /** `sucesos.<proposito>`: único en todo el sistema y nombre de su cola en pg-boss. */
  nombre: `sucesos.${string}`;
  /** Expresión cron de 5 campos (o 6, con segundos al principio). */
  cron: string;
  zonaHoraria?: string;
  manejar(contexto: { trabajoId: string; db: Kysely<object>; senal: AbortSignal }): Promise<void>;
};

export const suscriptores: readonly Suscriptor[] = [];

export const tareas: readonly TareaDeSucesos[] = [];
