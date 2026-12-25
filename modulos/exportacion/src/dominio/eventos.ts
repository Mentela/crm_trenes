// Contrato del evento que hace correr la exportación completa (ADR 0016; ADR 0003 y 0009 §3). La aprobación del
// pedido lo publica por outbox en su misma transacción; en `apps/worker` un suscriptor lo valida con este esquema y
// encola el trabajo pg-boss `exportacion.completa` con el mismo payload. Solo lleva el id: el resto se lee del pedido.
import { ErrorDeDominio } from "@crm/nucleo";

/** Nombre y versión vigente de cada evento del módulo. Un cambio incompatible de la forma sube la versión. */
export const EVENTOS_DE_EXPORTACION = {
  pedidoAprobado: { tipo: "exportacion.pedido-aprobado", version: 1 },
  /** Hoy lo publica solo el barrido de los `aprobado` sin trabajo (T1-462), no las demás fallas: ver SPEC.md. */
  pedidoFallido: { tipo: "exportacion.pedido-fallido", version: 1 },
} as const;

/** Trabajo pg-boss que encola `apps/worker` al recibir el pedido aprobado (`singletonKey` igual al `pedidoId`). */
export const TRABAJO_DE_EXPORTACION_COMPLETA = "exportacion.completa";

/** Datos de `exportacion.pedido-aprobado` v1 y del trabajo `exportacion.completa`. */
export type DatosPedidoAprobado = { pedidoId: string };

/** Datos de `exportacion.pedido-fallido` v1: el motivo y lo demás se leen del pedido. */
export type DatosPedidoFallido = { pedidoId: string };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const CAMPOS: readonly string[] = ["pedidoId"];

/**
 * Esquema del payload: un objeto con `pedidoId` (uuid) y ningún otro campo. Devuelve los datos validados o lanza
 * `evento-invalido` con cada campo que falla. Es estricto a propósito: el payload hace correr la entrega de todos los
 * datos de la concesión, así que lo que no se espera no se ignora.
 */
export function validarDatosDePedidoAprobado(datos: unknown): DatosPedidoAprobado {
  if (typeof datos !== "object" || datos === null || Array.isArray(datos)) {
    throw eventoInvalido([{ campo: "", mensaje: "Se esperaba un objeto { pedidoId }" }]);
  }
  const d = datos as Record<string, unknown>;
  const errores = Object.keys(d)
    .filter((campo) => !CAMPOS.includes(campo))
    .map((campo) => ({ campo, mensaje: "Campo no esperado" }));
  if (typeof d.pedidoId !== "string" || !UUID.test(d.pedidoId)) {
    errores.unshift({ campo: "pedidoId", mensaje: "Se esperaba el uuid del pedido" });
  }
  if (errores.length > 0) throw eventoInvalido(errores);
  return { pedidoId: d.pedidoId as string };
}

const eventoInvalido = (errores: { campo: string; mensaje: string }[]) =>
  new ErrorDeDominio({
    codigo: "evento-invalido",
    titulo: "El pedido aprobado no tiene la forma del contrato",
    detalle: `${EVENTOS_DE_EXPORTACION.pedidoAprobado.tipo} v${EVENTOS_DE_EXPORTACION.pedidoAprobado.version}: { pedidoId: uuid }`,
    errores,
  });
