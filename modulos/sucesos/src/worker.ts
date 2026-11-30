// Lo que el módulo de sucesos aporta al worker: sus handlers de eventos y sus tareas programadas. `apps/worker` los
// registra una sola vez (`apps/worker/src/registro.ts`, T1-62) y las tareas siguientes del módulo solo suman acá. Las
// tareas que necesitan la configuración de la concesión salen de `crearTareasDeSucesos`, que la app llama con las
// fechas de su configuración (como `crearPluginDeSucesos`).
import type { Kysely } from "@crm/db";
import type { Suscriptor } from "@crm/eventos";
import type { Reloj } from "@crm/nucleo";
import { avisarRelojesDelPlan } from "./aplicacion/alertas.ts";
import { avisarRelojesDelSuceso } from "./aplicacion/alertasDeRelojes.ts";
import type { Concesion } from "./aplicacion/comun.ts";
import { avisarMedidasVencidas } from "./aplicacion/medidas.ts";
import type { TablasDeSucesos } from "./db/esquema.ts";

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

/** Tareas que no dependen de la configuración. Las de los relojes del plan salen de `crearTareasDeSucesos`. */
export const tareas: readonly TareaDeSucesos[] = [];

export type ConfiguracionDeTareas = {
  /** TdP y fin de la concesión, de la configuración de la app. */
  concesion: Concesion;
  /** Días antes del vencimiento en que avisan la revisión anual del PRE y el simulacro (por omisión, 30). */
  avisoDiasAntes?: number;
  reloj?: Reloj;
};

/** Nombre de la tarea de los relojes del plan de respuesta (REQ-SUC-020 a REQ-SUC-022). */
export const RELOJES_DEL_PLAN = "sucesos.relojes-del-plan-de-respuesta";

/**
 * Nombre de la tarea que avisa los relojes de 24 h del suceso a la hora 18 y al vencer (restitución, restablecimiento
 * y hecho relevante; T1-27). Corre cada 5 minutos: el aviso sale a lo sumo 5 minutos después de la hora 18.
 */
export const RELOJES_DEL_SUCESO = "sucesos.relojes-del-suceso";

/**
 * Tareas programadas del módulo con la configuración de la concesión. Los relojes del plan corren una vez por día, a
 * las 6:13 de Argentina (para no caer con el resto en la hora en punto): la revisión y el simulacro anuales avisan por
 * vencer y vencidos, y desde el 1 de enero sale el aviso del personal sin capacitación del año que cerró. Cada aviso
 * queda una sola vez.
 */
export function crearTareasDeSucesos(configuracion: ConfiguracionDeTareas): TareaDeSucesos[] {
  return [
    {
      nombre: RELOJES_DEL_PLAN,
      cron: "13 6 * * *",
      zonaHoraria: "America/Argentina/Buenos_Aires",
      async manejar({ db }) {
        await avisarRelojesDelPlan({
          db: db as Kysely<TablasDeSucesos>,
          concesion: configuracion.concesion,
          ...(configuracion.reloj ? { reloj: configuracion.reloj } : {}),
          ...(configuracion.avisoDiasAntes === undefined ? {} : { avisoDiasAntes: configuracion.avisoDiasAntes }),
        });
      },
    },
  ];
}

/**
 * La tarea que avisa los relojes de 24 h del suceso (T1-27): técnico 8.3.1 y contrato 24.3.1, la restitución, el
 * restablecimiento y el hecho relevante avisan a la hora 18 y al vencer (REQ-SUC-004 a REQ-SUC-006). Va aparte de
 * `crearTareasDeSucesos` porque el registro del worker (`apps/worker`) fija en su test la lista de tareas de la etapa
 * 1: sumarla allá es una tarea de `apps/worker` (ver las notas de T1-27).
 */
export function crearTareaDeRelojesDelSuceso(configuracion: ConfiguracionDeTareas): TareaDeSucesos {
  return {
    nombre: RELOJES_DEL_SUCESO,
    cron: "2-59/5 * * * *",
    zonaHoraria: "America/Argentina/Buenos_Aires",
    async manejar({ db }) {
      await avisarRelojesDelSuceso({
        db: db as Kysely<TablasDeSucesos>,
        concesion: configuracion.concesion,
        ...(configuracion.reloj ? { reloj: configuracion.reloj } : {}),
      });
    },
  };
}

/** Nombre de la tarea que avisa las medidas correctivas vencidas sin cumplir (REQ-SUC-013; T1-30). */
export const MEDIDAS_VENCIDAS = "sucesos.medidas-vencidas";

/**
 * La tarea que avisa las medidas vencidas sin cumplir (T1-30): técnico 8.2.1 y 8.3.5, contrato 7.6.3.1 y 7.6.4.4, la
 * medida vence al terminar el día de su vencimiento (hora argentina) y avisa una sola vez (REQ-SUC-013). Corre a las
 * 0:07 y a las 12:07 de Argentina: la segunda corrida recupera la alerta si la primera no corrió. Va aparte de
 * `crearTareasDeSucesos` por lo mismo que la de los relojes del suceso: sumarla al registro de `apps/worker` es una
 * tarea de esa app (ver las notas de T1-30).
 */
export function crearTareaDeMedidasVencidas(configuracion: ConfiguracionDeTareas): TareaDeSucesos {
  return {
    nombre: MEDIDAS_VENCIDAS,
    cron: "7 0,12 * * *",
    zonaHoraria: "America/Argentina/Buenos_Aires",
    async manejar({ db }) {
      await avisarMedidasVencidas({
        db: db as Kysely<TablasDeSucesos>,
        concesion: configuracion.concesion,
        ...(configuracion.reloj ? { reloj: configuracion.reloj } : {}),
      });
    },
  };
}
