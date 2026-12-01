// Lo que el módulo de exportación aporta al worker: sus handlers de eventos y sus tareas programadas. `apps/worker` los
// registra una sola vez (T1-126). El suscriptor de `exportacion.pedido-aprobado`, que encola el trabajo pg-boss
// `exportacion.completa`, vive en `apps/worker` (ADR 0016): el módulo no tiene la lectura completa de la base.
import type { Kysely } from "@crm/db";
import type { Suscriptor } from "@crm/eventos";

/**
 * Forma de una tarea programada del worker (`TareaProgramada` de `apps/worker/src/tareas.ts`), escrita acá porque un
 * módulo no importa una app. Es compatible con ella: el worker le pasa un contexto con al menos estos campos.
 */
export type TareaDeExportacion = {
  /** `exportacion.<proposito>`: único en todo el sistema y nombre de su cola en pg-boss. */
  nombre: `exportacion.${string}`;
  /** Expresión cron de 5 campos (o 6, con segundos al principio). */
  cron: string;
  zonaHoraria?: string;
  manejar(contexto: { trabajoId: string; db: Kysely<object>; senal: AbortSignal }): Promise<void>;
};

export const suscriptores: readonly Suscriptor[] = [];

export const tareas: readonly TareaDeExportacion[] = [];
