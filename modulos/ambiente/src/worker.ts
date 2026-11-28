// Lo que el módulo de ambiente aporta al worker: sus handlers de eventos y sus tareas programadas. `apps/worker` los
// registra una sola vez (`apps/worker/src/registro.ts`). Las tareas que necesitan la configuración de la concesión
// salen de `crearTareasDeAmbiente`, que la app llama con las fechas de su configuración (como `crearPluginDeAmbiente`).
import type { Kysely, Transaction } from "@crm/db";
import type { Suscriptor } from "@crm/eventos";
import type { Reloj } from "@crm/nucleo";
import { avisarAccionesVencidas } from "./aplicacion/accionesCorrectivas.ts";
import { avisarReclamosSinRespuesta } from "./aplicacion/gestionSocial.ts";
import { incidenteDesdeSuceso } from "./aplicacion/incidentes.ts";
import { avisarRelojesDeLaTdp } from "./aplicacion/reloj.ts";
import { avisarRemediacionesVencidas } from "./aplicacion/remediaciones.ts";
import { avisarRelojesDelSgas, avisarVencimientos } from "./aplicacion/vencimientos.ts";
import type { TablasDeAmbiente } from "./db/esquema.ts";
import { EVENTOS_DE_SUCESOS_QUE_ABREN } from "./dominio/incidentes.ts";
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

/**
 * Suscriptores que no dependen de la configuración. El de los incidentes desde los sucesos necesita el fin de la
 * concesión (la fecha de conservación de cada incidente) y sale de `crearSuscriptoresDeAmbiente`, como las tareas.
 */
export const suscriptores: readonly Suscriptor[] = [];

/** Nombre del suscriptor que abre los incidentes ambientales desde los eventos de sucesos (REQ-AMB-010). */
export const INCIDENTES_DESDE_SUCESOS = "ambiente.incidentes-desde-sucesos";

export type ConfiguracionDeSuscriptores = {
  /** TdP y fin de la concesión, de la configuración de la app. */
  concesion: Concesion;
};

/**
 * Suscriptores del módulo con la configuración de la concesión, que `apps/worker` suma a los de `suscriptores`.
 * `ambiente.incidentes-desde-sucesos` escucha el alta y los cambios del suceso por su nombre, sin importar
 * `@crm/sucesos`, y los lee con un esquema propio (ADR 0009 §3); la plataforma lo corre una vez por evento (ADR 0003) y
 * el caso de uso, además, nunca abre dos incidentes para un suceso.
 */
export function crearSuscriptoresDeAmbiente(configuracion: ConfiguracionDeSuscriptores): Suscriptor[] {
  return [
    ...suscriptores,
    {
      nombre: INCIDENTES_DESDE_SUCESOS,
      tipos: [...EVENTOS_DE_SUCESOS_QUE_ABREN],
      async manejar(evento, trx) {
        await incidenteDesdeSuceso(trx as unknown as Transaction<TablasDeAmbiente>, evento, {
          concesion: configuracion.concesion,
        });
      },
    },
  ];
}

/** Tareas que no dependen de la configuración. Las del reloj de la TdP salen de `crearTareasDeAmbiente`. */
export const tareas: readonly TareaDeAmbiente[] = [];

export type ConfiguracionDeTareas = {
  /** TdP y fin de la concesión, de la configuración de la app. */
  concesion: Concesion;
  /** Días antes de la TdP en que los relojes de la línea de base y del SGAS empiezan a avisar. */
  avisoDiasAntes?: number;
  /** Empresas obligadas a presentar el SGAS (el concesionario), aunque todavía no hayan cargado ninguna versión. */
  empresasConSgas?: readonly string[];
  reloj?: Reloj;
};

/** Nombre de la tarea del reloj de la línea de base hasta la TdP (REQ-AMB-003). */
export const RELOJ_DE_LA_TDP = "ambiente.reloj-de-la-linea-de-base";

/** Nombre de la tarea del reloj del SGAS hasta la TdP (REQ-AMB-004). */
export const RELOJ_DEL_SGAS = "ambiente.reloj-del-sgas";

/**
 * Nombre de la tarea de los avisos de vencimiento de licencias, documentos de legajos y convenios y permisos de paso, y
 * de la alerta de los reclamos de la comunidad sin respuesta pasado su plazo (REQ-AMB-005, REQ-AMB-012 y REQ-AMB-014).
 */
export const VENCIMIENTO_DE_DOCUMENTOS = "ambiente.vencimiento-de-documentos";

/** Nombre de la tarea de la alerta de las remediaciones con la fecha comprometida vencida (REQ-AMB-008). */
export const REMEDIACION_VENCIDA = "ambiente.remediacion-vencida";

/** Nombre de la tarea de la alerta de las acciones correctivas vencidas sin implementar (REQ-AMB-013). */
export const ACCION_CORRECTIVA_VENCIDA = "ambiente.accion-correctiva-vencida";

/**
 * Tareas programadas del módulo con la configuración de la concesión. Corren cada hora, cada una en su minuto (7, 17,
 * 27, 37 y 47, para no caer con el resto en la hora en punto), y dejan cada aviso una sola vez por estado (o por fecha
 * comprometida, o por plazo de respuesta). La de vencimientos también alerta los reclamos sin respuesta (REQ-AMB-012).
 */
export function crearTareasDeAmbiente(configuracion: ConfiguracionDeTareas): TareaDeAmbiente[] {
  const comunes = {
    concesion: configuracion.concesion,
    ...(configuracion.reloj ? { reloj: configuracion.reloj } : {}),
  };
  const aviso = configuracion.avisoDiasAntes === undefined ? {} : { avisoDiasAntes: configuracion.avisoDiasAntes };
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
    {
      nombre: RELOJ_DEL_SGAS,
      cron: "17 * * * *",
      zonaHoraria: "America/Argentina/Buenos_Aires",
      async manejar({ db }) {
        await avisarRelojesDelSgas({
          db: db as Kysely<TablasDeAmbiente>,
          ...comunes,
          ...aviso,
          ...(configuracion.empresasConSgas ? { empresasConSgas: configuracion.empresasConSgas } : {}),
        });
      },
    },
    {
      nombre: VENCIMIENTO_DE_DOCUMENTOS,
      cron: "27 * * * *",
      zonaHoraria: "America/Argentina/Buenos_Aires",
      async manejar({ db }) {
        await avisarVencimientos({ db: db as Kysely<TablasDeAmbiente>, ...comunes });
        // El plazo de respuesta de un reclamo también es un vencimiento (REQ-AMB-012): cada alerta queda una sola vez
        // por reclamo y plazo, aunque la tarea corra muchas veces.
        await avisarReclamosSinRespuesta({ db: db as Kysely<TablasDeAmbiente>, ...comunes });
      },
    },
    {
      nombre: REMEDIACION_VENCIDA,
      cron: "37 * * * *",
      zonaHoraria: "America/Argentina/Buenos_Aires",
      async manejar({ db }) {
        await avisarRemediacionesVencidas({ db: db as Kysely<TablasDeAmbiente>, ...comunes });
      },
    },
    {
      nombre: ACCION_CORRECTIVA_VENCIDA,
      cron: "47 * * * *",
      zonaHoraria: "America/Argentina/Buenos_Aires",
      async manejar({ db }) {
        await avisarAccionesVencidas({ db: db as Kysely<TablasDeAmbiente>, ...comunes });
      },
    },
  ];
}
