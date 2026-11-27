// Lo que el módulo de red ferroviaria aporta al worker: sus handlers de eventos y sus tareas programadas.
// `apps/worker` los registra una sola vez y las tareas siguientes del módulo solo suman acá (por ejemplo, la baja de
// un cruce irregular al cerrarlo sucesos, T1-41: suscripto por el nombre del evento, sin importar sus contratos).
import type { Kysely } from "@crm/db";
import type { Suscriptor } from "@crm/eventos";

/**
 * Forma de una tarea programada del worker (`TareaProgramada` de `apps/worker/src/tareas.ts`), escrita acá porque un
 * módulo no importa una app. Es compatible con ella: el worker le pasa un contexto con al menos estos campos.
 */
export type TareaDeRedFerroviaria = {
  /** `red-ferroviaria.<proposito>`: único en todo el sistema y nombre de su cola en pg-boss. */
  nombre: `red-ferroviaria.${string}`;
  /** Expresión cron de 5 campos (o 6, con segundos al principio). */
  cron: string;
  zonaHoraria?: string;
  manejar(contexto: { trabajoId: string; db: Kysely<object>; senal: AbortSignal }): Promise<void>;
};

export const suscriptores: readonly Suscriptor[] = [];

export const tareas: readonly TareaDeRedFerroviaria[] = [];
