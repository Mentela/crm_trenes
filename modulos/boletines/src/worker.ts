// Lo que boletines aporta al worker. `apps/worker` lo registra una sola vez (T2-84); las tareas siguientes solo suman acá.
import type { Kysely, Transaction } from "@crm/db";
import type { Suscriptor } from "@crm/eventos";
import type { Reloj } from "@crm/nucleo";
import { INCIDENTES_DESDE_SUCESOS, incidenteDesdeSuceso } from "./aplicacion/index.ts";
import type { TablasDeBoletines } from "./db/esquema.ts";
import { EVENTO_DE_SUCESO } from "./dominio/sucesos.ts";

/** Forma de una tarea programada del worker (`TareaProgramada` de `apps/worker`), escrita acá: un módulo no importa una app. */
export type TareaDeBoletines = {
  nombre: `boletines.${string}`;
  /** Expresión cron de 5 campos. */
  cron: string;
  zonaHoraria?: string;
  manejar(contexto: { trabajoId: string; db: Kysely<object>; senal: AbortSignal }): Promise<void>;
};

/** Los suscriptores del módulo. `reloj`, solo para los tests; T2-72 suma acá los puertos que haga falta, opcionales. */
export function crearSuscriptoresDeBoletines({ reloj }: { reloj?: Reloj } = {}): Suscriptor[] {
  return [
    {
      nombre: INCIDENTES_DESDE_SUCESOS,
      tipos: [EVENTO_DE_SUCESO],
      manejar: (evento, trx) =>
        incidenteDesdeSuceso(trx as unknown as Transaction<TablasDeBoletines>, evento, { reloj }),
    },
  ];
}

export const suscriptores: readonly Suscriptor[] = crearSuscriptoresDeBoletines();
/** Todavía ninguna: la primera es la alerta de los incidentes sin actualizar (T2-71). */
export const tareas: readonly TareaDeBoletines[] = [];
