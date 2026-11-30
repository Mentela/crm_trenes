// Lo que el módulo de red ferroviaria aporta al worker: sus handlers de eventos y sus tareas programadas.
// `apps/worker` los registra una sola vez y las tareas siguientes del módulo solo suman acá.
import type { Kysely } from "@crm/db";
import type { Suscriptor } from "@crm/eventos";
import { BAJA_POR_CIERRE_DE_CRUCE, bajaPorCierreDeCruce } from "./aplicacion/cierreDeCruce.ts";
import { EVENTO_CRUCE_IRREGULAR_CERRADO } from "./dominio/cierreDeCruce.ts";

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

export const suscriptores: readonly Suscriptor[] = [
  // REQ-RED-014 (T1-41): el cierre de un cruce irregular que informa sucesos da de baja el PaN. Suscripto por el
  // nombre del evento, sin importar los contratos de sucesos (ADR 0009 §3); lo que no valida va a
  // `mensajes_rechazados` y el worker sigue.
  {
    nombre: BAJA_POR_CIERRE_DE_CRUCE,
    tipos: [EVENTO_CRUCE_IRREGULAR_CERRADO],
    async manejar(evento, trx) {
      await bajaPorCierreDeCruce(trx, evento);
    },
  },
];

export const tareas: readonly TareaDeRedFerroviaria[] = [];
