// Lo único que otro paquete puede importar de exportación (ADR 0001, 0009 y 0016): el evento que hace correr la
// exportación completa, con su nombre, versión, forma y esquema de validación, y el nombre del trabajo pg-boss que
// usa `apps/worker`. Solo tipos, constantes y funciones puras de `dominio/`. La documentación está en SPEC.md.
import type { Evento } from "@crm/eventos";
import type { DatosPedidoAprobado, DatosPedidoFallido } from "./dominio/eventos.ts";

export {
  type DatosPedidoAprobado,
  type DatosPedidoFallido,
  EVENTOS_DE_EXPORTACION,
  TRABAJO_DE_EXPORTACION_COMPLETA,
  validarDatosDePedidoAprobado,
} from "./dominio/eventos.ts";
export { ESTADOS_DEL_PEDIDO, type EstadoDelPedido } from "./dominio/pedido.ts";

export type EventoPedidoAprobado = Evento<"exportacion.pedido-aprobado", DatosPedidoAprobado>;
export type EventoPedidoFallido = Evento<"exportacion.pedido-fallido", DatosPedidoFallido>;
