// Lo que el módulo de ambiente aporta al worker: sus handlers de eventos y sus tareas programadas. `apps/worker` los
// registra una sola vez (`apps/worker/src/registro.ts`). Las tareas que necesitan la configuración de la concesión
// salen de `crearTareasDeAmbiente`, que la app llama con las fechas de su configuración (como `crearPluginDeAmbiente`).
import type { Kysely } from "@crm/db";
import type { Suscriptor } from "@crm/eventos";
import type { Reloj } from "@crm/nucleo";
import { avisarRelojesDeLaTdp } from "./aplicacion/reloj.ts";
import type { TablasDeAmbiente } from "./db/esquema.ts";
import type { Concesion } from "./dominio/lineaDeBase.ts";

/**
 * Forma de una tarea programada del worker (`TareaProgramada` de `apps/worker/src/tareas.ts`), escrita acá porque un
 * módulo no importa una app. Es compatible con ella: el worker le pasa un contexto con al menos estos campos.
 */
export type TareaDeAmbiente = {
  /** `ambiente.<proposito>`: único en todo el sistema y nombre de su cola en pg-boss. */
  nombre: `ambiente.${string}`;
  /** Expresión cron de 5 campos (o 6, con segundos al principio). */
  cron: string;
  zonaHoraria?: string;
  manejar(contexto: { trabajoId: string; db: Kysely<object>; senal: AbortSignal }): Promise<void>;
};

export const suscriptores: readonly Suscriptor[] = [];

/** Tareas que no dependen de la configuración. Las del reloj de la TdP salen de `crearTareasDeAmbiente`. */
export const tareas: readonly TareaDeAmbiente[] = [];

export type ConfiguracionDeTareas = {
  /** TdP y fin de la concesión, de la configuración de la app. */
  concesion: Concesion;
  /** Días antes de la TdP en que el reloj de la línea de base empieza a avisar. */
  avisoDiasAntes?: number;
  reloj?: Reloj;
};

/** Nombre de la tarea del reloj de la línea de base hasta la TdP (REQ-AMB-003). */
export const RELOJ_DE_LA_TDP = "ambiente.reloj-de-la-linea-de-base";

/**
 * Tareas programadas del módulo con la configuración de la concesión. El reloj de la línea de base corre cada hora (a
 * los 7 minutos, para no caer con el resto en la hora en punto) y deja cada aviso una sola vez por estado.
 */
export function crearTareasDeAmbiente(configuracion: ConfiguracionDeTareas): TareaDeAmbiente[] {
  return [
    {
      nombre: RELOJ_DE_LA_TDP,
      cron: "7 * * * *",
      zonaHoraria: "America/Argentina/Buenos_Aires",
      async manejar({ db }) {
        await avisarRelojesDeLaTdp({
          db: db as Kysely<TablasDeAmbiente>,
          concesion: configuracion.concesion,
          ...(configuracion.reloj ? { reloj: configuracion.reloj } : {}),
          ...(configuracion.avisoDiasAntes === undefined ? {} : { avisoDiasAntes: configuracion.avisoDiasAntes }),
        });
      },
    },
  ];
}
