// Lo que el módulo de red ferroviaria aporta al worker: sus handlers de eventos y sus tareas programadas.
// `apps/worker` los registra una sola vez y las tareas siguientes del módulo solo suman acá.
import type { Kysely } from "@crm/db";
import type { Suscriptor } from "@crm/eventos";
import { BAJA_POR_CIERRE_DE_CRUCE, bajaPorCierreDeCruce } from "./aplicacion/cierreDeCruce.ts";
import { guardarPrecaucion, PRECAUCIONES_DE_BOLETINES } from "./aplicacion/precauciones.ts";
import { EVENTO_CRUCE_IRREGULAR_CERRADO } from "./dominio/cierreDeCruce.ts";
import { EVENTO_RESTRICCION_EXCLUIDA, EVENTO_RESTRICCION_INCLUIDA } from "./dominio/precauciones.ts";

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

/**
 * REQ-RED-010 (T2-01): los renglones de los boletines de vía que restringen la circulación, para darlos junto con la
 * velocidad permanente, que no cambian. El contrato de los dos eventos está en el SPEC.md (ADR 0012).
 *
 * Todavía no lo corre nadie: no está en `suscriptores` porque el registro es de `apps/worker`. Lo registra una tarea de
 * `apps/worker` (T2-98), ANTES de que boletines empiece a publicar: un evento publicado sin este suscriptor es una
 * precaución que la red no da.
 */
export const suscriptorDePrecaucionesDeBoletines: Suscriptor = {
  nombre: PRECAUCIONES_DE_BOLETINES,
  tipos: [EVENTO_RESTRICCION_INCLUIDA, EVENTO_RESTRICCION_EXCLUIDA],
  async manejar(evento, trx) {
    await guardarPrecaucion(trx, evento);
  },
};

export const tareas: readonly TareaDeRedFerroviaria[] = [];
