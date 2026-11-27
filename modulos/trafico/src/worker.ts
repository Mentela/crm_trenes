// Lo que el módulo de tráfico aporta al worker: sus handlers de eventos y sus tareas programadas. `apps/worker` los
// registra una sola vez (`apps/worker/src/registro.ts`, T1-85) y las tareas siguientes del módulo solo suman acá.
import type { Kysely } from "@crm/db";
import type { Suscriptor } from "@crm/eventos";
import { relojDelSistema } from "@crm/nucleo";
import { avisarComunicacionesPendientes } from "./aplicacion/avisos.ts";
import type { TablasDeTrafico } from "./db/esquema.ts";

/**
 * Forma de una tarea programada del worker (`TareaProgramada` de `apps/worker/src/tareas.ts`), escrita acá porque un
 * módulo no importa una app. Es compatible con ella: el worker le pasa un contexto con al menos estos campos.
 */
export type TareaDeTrafico = {
  /** `trafico.<proposito>`: único en todo el sistema y nombre de su cola en pg-boss. */
  nombre: `trafico.${string}`;
  /** Expresión cron de 5 campos (o 6, con segundos al principio). */
  cron: string;
  zonaHoraria?: string;
  manejar(contexto: { trabajoId: string; db: Kysely<object>; senal: AbortSignal }): Promise<void>;
};

export const suscriptores: readonly Suscriptor[] = [];

export const tareas: readonly TareaDeTrafico[] = [
  {
    // REQ-TRA-002: desde la firma del contrato, avisa 30 y 7 días antes del día 120 y de la TdP si una línea no
    // comunicó a la AC su sistema de tráfico. Corre todos los días; cada aviso se emite una sola vez.
    nombre: "trafico.avisos-de-comunicacion",
    cron: "23 6 * * *",
    zonaHoraria: "America/Argentina/Buenos_Aires",
    async manejar({ db }) {
      await avisarComunicacionesPendientes(db as unknown as Kysely<TablasDeTrafico>, relojDelSistema.ahora());
    },
  },
];
