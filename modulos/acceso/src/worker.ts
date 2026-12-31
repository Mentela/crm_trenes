// Lo que el módulo de acceso abierto aporta al worker: sus handlers de eventos y sus tareas programadas. `apps/worker`
// los registra una sola vez (`apps/worker/src/registro.ts`) y las tareas siguientes del módulo solo suman acá (por
// ejemplo, el aviso de los convenios por vencer los 60 días).
import type { Kysely, Transaction } from "@crm/db";
import type { Suscriptor } from "@crm/eventos";
import type { Reloj } from "@crm/nucleo";
import { fiscalizarOperadores } from "./aplicacion/aptitud.ts";
import type { Concesion } from "./aplicacion/comun.ts";
import { COMPATIBILIDAD_DESDE_STC, guardarCompatibilidadDeStc } from "./aplicacion/materialRodante.ts";
import type { TablasDeAcceso } from "./db/esquema.ts";
import { EVENTO_COMPATIBILIDAD_DE_STC } from "./dominio/materialRodante.ts";

/**
 * Forma de una tarea programada del worker (`TareaProgramada` de `apps/worker/src/tareas.ts`), escrita acá porque un
 * módulo no importa una app. Es compatible con ella: el worker le pasa un contexto con al menos estos campos.
 */
export type TareaDeAcceso = {
  /** `acceso.<proposito>`: único en todo el sistema y nombre de su cola en pg-boss. */
  nombre: `acceso.${string}`;
  /** Expresión cron de 5 campos (o 6, con segundos al principio). */
  cron: string;
  zonaHoraria?: string;
  manejar(contexto: { trabajoId: string; db: Kysely<object>; senal: AbortSignal }): Promise<void>;
};

/** Los que no dependen de la configuración: ninguno. Los demás salen de `crearSuscriptoresDeAcceso`. */
export const suscriptores: readonly Suscriptor[] = [];

/** Las que no dependen de la configuración: ninguna. Las demás salen de `crearTareasDeAcceso`. */
export const tareas: readonly TareaDeAcceso[] = [];

export type ConfiguracionDelWorker = {
  /** La concesión, de la configuración de la app: su empresa y su fin, para la conservación de cada registro. */
  concesion: Concesion;
  reloj?: Reloj;
};

/**
 * REQ-ACC-021: la compatibilidad de los equipos que informa STC, suscripta por su nombre (ADR 0009 §3). `apps/worker` lo tiene
 * que registrar ANTES de que STC empiece a publicar (T2-66): sin él, un equipo incompatible no se conoce acá.
 */
export function crearSuscriptoresDeAcceso({ concesion, reloj }: ConfiguracionDelWorker): Suscriptor[] {
  return [
    ...suscriptores,
    {
      nombre: COMPATIBILIDAD_DESDE_STC,
      tipos: [EVENTO_COMPATIBILIDAD_DE_STC],
      async manejar(evento, trx) {
        const deps = { concesion, ...(reloj ? { reloj } : {}) };
        await guardarCompatibilidadDeStc(deps, trx as unknown as Transaction<TablasDeAcceso>, evento);
      },
    },
  ];
}

export const FISCALIZACION_DE_OPERADORES = "acceso.fiscalizacion-de-operadores";

/**
 * REQ-ACC-020: cada hora, a los 5 minutos, pasa a «no apto» al operador con algo vencido y avisa una vez, 30 días antes, cada
 * vencimiento. Una evidencia vale hasta su último día: la corrida de las 0:05 es la que cuenta.
 */
export function crearTareasDeAcceso({ concesion, reloj }: ConfiguracionDelWorker): TareaDeAcceso[] {
  return [
    ...tareas,
    {
      nombre: FISCALIZACION_DE_OPERADORES,
      cron: "5 * * * *",
      zonaHoraria: "America/Argentina/Buenos_Aires",
      async manejar({ db, senal }) {
        await fiscalizarOperadores({ db: db as Kysely<TablasDeAcceso>, concesion, ...(reloj ? { reloj } : {}) }, senal);
      },
    },
  ];
}
