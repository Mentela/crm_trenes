// Lo que el módulo de exportación aporta al worker: sus handlers de eventos, sus tareas programadas y los casos de uso
// con los que el trabajo `exportacion.completa` avanza el pedido (T1-149). `apps/worker` los registra y los usa (T1-126);
// solo `apps/worker` importa esta entrada, no `contratos`. El suscriptor de `exportacion.pedido-aprobado`, que encola el
// trabajo pg-boss `exportacion.completa`, vive en `apps/worker` (ADR 0016): el módulo no tiene la lectura completa de
// la base.
import type { Kysely } from "@crm/db";
import type { Suscriptor } from "@crm/eventos";
import type { Reloj } from "@crm/nucleo";
import {
  fallarPedidosSinTerminar,
  SIN_TRABAJOS_EN_LA_COLA,
  type TrabajosDeExportacion,
  validarTrabajosDeExportacion,
  vencerPedidos,
} from "./aplicacion/avance.ts";
import type { TablasDeExportacion } from "./db/esquema.ts";
import { TIEMPO_MAXIMO_EN_CURSO_MS, validarTiempoMaximoEnCurso } from "./dominio/avance.ts";

// Avance del pedido por el trabajo, siempre con `crm_app` y por la capa de aplicación (ADR 0015 y 0016).
export {
  ACTOR_DEL_TRABAJO,
  type BaseDelPedido,
  cargarPedidoParaExportar,
  fallarPedidoSinTerminar,
  fallarPedidosSinTerminar,
  type IntentoLeido,
  marcarEnCurso,
  marcarFallido,
  marcarListo,
  marcarVencido,
  type OpcionesDelAvance,
  type PedidoParaExportar,
  SIN_TRABAJOS_EN_LA_COLA,
  type TrabajosDeExportacion,
  vencerPedidos,
} from "./aplicacion/avance.ts";
export {
  type ArchivoListo,
  type EntradaDeArchivoListo,
  ESTADOS_DEL_TRABAJO,
  type EstadoDelTrabajo,
  MOTIVO_ARCHIVO_NO_DISPONIBLE,
  MOTIVO_EN_CURSO_SIN_TERMINAR,
  PedidoNoExportable,
  TIEMPO_MAXIMO_EN_CURSO_MS,
  TIEMPO_MINIMO_EN_CURSO_MS,
  TIEMPO_TOPE_EN_CURSO_MS,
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
 * nadie intente descargarlo (ADR 0016). Después pasa a `fallido` los `en-curso` cuyo último intento es anterior a
 * `ahora - tiempoMaximoEnCursoMs` (T1-222: el proceso murió en el último intento), con `MOTIVO_EN_CURSO_SIN_TERMINAR`.
 * El tiempo máximo es por omisión 24 h (`TIEMPO_MAXIMO_EN_CURSO_MS`); uno menor que 13 h (`TIEMPO_MINIMO_EN_CURSO_MS`: un
 * intento, la espera al siguiente con jitter y un trabajo de otro pedido en la cola) o mayor que 30 días (`TIEMPO_TOPE_EN_CURSO_MS`) se rechaza al
 * armar la tarea, no en cada corrida. El reloj se inyecta en los tests.
 *
 * El puerto `trabajos` es obligatorio (T1-263): el barrido no falla un pedido cuyo trabajo `exportacion.completa` sigue
 * en la cola o corriendo. Una tarea sin él no se arma (`puerto-de-trabajos-faltante`).
 */
export function crearTareaDeVencimiento(opciones: {
  trabajos: TrabajosDeExportacion;
  reloj?: Reloj;
  tiempoMaximoEnCursoMs?: number;
}): TareaDeExportacion {
  const tiempoMaximoMs = validarTiempoMaximoEnCurso(opciones?.tiempoMaximoEnCursoMs ?? TIEMPO_MAXIMO_EN_CURSO_MS);
  const trabajos = validarTrabajosDeExportacion(opciones?.trabajos);
  const reloj = opciones.reloj ? { reloj: opciones.reloj } : {};
  return {
    nombre: "exportacion.vencer-pedidos",
    cron: "17 3 * * *",
    async manejar({ db, senal }) {
      const base = db as unknown as Kysely<TablasDeExportacion>;
      await vencerPedidos(base, { senal, ...reloj });
      await fallarPedidosSinTerminar(base, { senal, tiempoMaximoMs, trabajos, ...reloj });
    },
  };
}

export const suscriptores: readonly Suscriptor[] = [];

// Transitorio (T1-263): la composición todavía registra esta tarea con el puerto «sin trabajo», que reproduce el
// comportamiento de antes, así `apps/worker` no cambia. T1-267 la arma con el adaptador de pg-boss; hasta entonces el
// barrido sigue sin protección frente a la espera en cola.
export const tareas: readonly TareaDeExportacion[] = [crearTareaDeVencimiento({ trabajos: SIN_TRABAJOS_EN_LA_COLA })];
