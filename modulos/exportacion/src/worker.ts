// Lo que el módulo de exportación aporta al worker: sus handlers de eventos, sus tareas programadas y los casos de uso
// con los que el trabajo `exportacion.completa` avanza el pedido (T1-149). `apps/worker` los registra y los usa (T1-126);
// solo `apps/worker` importa esta entrada, no `contratos`. El suscriptor de `exportacion.pedido-aprobado`, que encola el
// trabajo pg-boss `exportacion.completa`, vive en `apps/worker` (ADR 0016): el módulo no tiene la lectura completa de
// la base.
import type { Kysely } from "@crm/db";
import type { Suscriptor } from "@crm/eventos";
import type { Reloj } from "@crm/nucleo";
import { vencerPedidos } from "./aplicacion/avance.ts";
import type { TablasDeExportacion } from "./db/esquema.ts";

// Avance del pedido por el trabajo, siempre con `crm_app` y por la capa de aplicación (ADR 0015 y 0016).
export {
  ACTOR_DEL_TRABAJO,
  type BaseDelPedido,
  cargarPedidoParaExportar,
  marcarEnCurso,
  marcarFallido,
  marcarListo,
  marcarVencido,
  type OpcionesDelAvance,
  type PedidoParaExportar,
  vencerPedidos,
} from "./aplicacion/avance.ts";
export {
  type ArchivoListo,
  type EntradaDeArchivoListo,
  MOTIVO_ARCHIVO_NO_DISPONIBLE,
  PedidoNoExportable,
} from "./dominio/avance.ts";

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

/**
 * `exportacion.vencer-pedidos`, diaria (03:17, en la zona horaria por omisión del worker): pasa a `vencido` los pedidos
 * `listo` con `vence_el <= ahora`, uno por transacción auditada, para que un pedido vencido no quede `listo` aunque
 * nadie intente descargarlo (ADR 0016). El reloj se inyecta en los tests.
 */
export function crearTareaDeVencimiento(opciones: { reloj?: Reloj } = {}): TareaDeExportacion {
  return {
    nombre: "exportacion.vencer-pedidos",
    cron: "17 3 * * *",
    async manejar({ db, senal }) {
      await vencerPedidos(db as unknown as Kysely<TablasDeExportacion>, { senal, ...opciones });
    },
  };
}

export const suscriptores: readonly Suscriptor[] = [];

export const tareas: readonly TareaDeExportacion[] = [crearTareaDeVencimiento()];
