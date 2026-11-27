// Lo que el módulo de bienes aporta al worker: sus handlers de eventos y sus tareas programadas. `apps/worker` los
// registra una sola vez (`apps/worker/src/registro.ts`). Las tareas que necesitan la configuración de la concesión
// salen de `crearTareasDeBienes`, que la app llama con las fechas de su configuración (como `crearPluginDeBienes`).
import type { Kysely } from "@crm/db";
import type { Suscriptor } from "@crm/eventos";
import type { Reloj } from "@crm/nucleo";
import { avisarInformeConjunto } from "./aplicacion/informeConjunto.ts";
import type { TablasDeBienes } from "./db/esquema.ts";
import { fechaValida } from "./dominio/bienes.ts";

/**
 * Forma de una tarea programada del worker (`TareaProgramada` de `apps/worker/src/tareas.ts`), escrita acá porque un
 * módulo no importa una app. Es compatible con ella: el worker le pasa un contexto con al menos estos campos.
 */
export type TareaDeBienes = {
  /** `bienes.<proposito>`: único en todo el sistema y nombre de su cola en pg-boss. */
  nombre: `bienes.${string}`;
  /** Expresión cron de 5 campos (o 6, con segundos al principio). */
  cron: string;
  zonaHoraria?: string;
  manejar(contexto: { trabajoId: string; db: Kysely<object>; senal: AbortSignal }): Promise<void>;
};

export const suscriptores: readonly Suscriptor[] = [];

/** Tareas que no dependen de la configuración. La del reloj del informe conjunto sale de `crearTareasDeBienes`. */
export const tareas: readonly TareaDeBienes[] = [];

export type ConfiguracionDeTareas = {
  /** AAAA-MM-DD de la firma del contrato de concesión, de la configuración de la app. */
  firmaDelContrato: string;
  reloj?: Reloj;
};

/** Nombre de la tarea del reloj del informe conjunto de la transición (REQ-BIE-003). */
export const RELOJ_DEL_INFORME_CONJUNTO = "bienes.reloj-del-informe-conjunto";

/**
 * Tareas programadas del módulo con la configuración de la concesión. El reloj del informe conjunto (REQ-BIE-003;
 * contrato 5.2.1 inc. 1 y PBCG 3.2.2.2: 120 días desde la firma, aviso 30 días antes) corre cada hora en el minuto 23
 * (para no caer con el resto en la hora en punto) y deja cada aviso una sola vez por empresa, línea y estado.
 */
export function crearTareasDeBienes(configuracion: ConfiguracionDeTareas): TareaDeBienes[] {
  if (!fechaValida(configuracion.firmaDelContrato)) {
    throw new Error(`Fecha de firma del contrato inválida: ${configuracion.firmaDelContrato} (AAAA-MM-DD)`);
  }
  return [
    ...tareas,
    {
      nombre: RELOJ_DEL_INFORME_CONJUNTO,
      cron: "23 * * * *",
      zonaHoraria: "America/Argentina/Buenos_Aires",
      async manejar({ db }) {
        await avisarInformeConjunto({
          db: db as Kysely<TablasDeBienes>,
          firmaDelContrato: configuracion.firmaDelContrato,
          ...(configuracion.reloj ? { reloj: configuracion.reloj } : {}),
        });
      },
    },
  ];
}
