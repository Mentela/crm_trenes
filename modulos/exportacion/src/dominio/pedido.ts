// Pedido de exportación completa del final de la concesión (REQ-PLA-011). Técnico 9.2.6: al finalizar la concesión se
// entregan los datos, las configuraciones y las bases. El archivo lleva todos los datos reservados de la concesión, así
// que corre solo después de que otra persona con rol `administracion` de la misma empresa aprueba el pedido (cuatro
// ojos, plan/decisiones.md, 2026-11-30; ADR 0016).
//
// La tabla de transiciones es la misma que hace cumplir el trigger `pedido_sin_retroceso` de
// db/migraciones/0002-pedidos.sql (reemplazado en 0003-pedido-congelado-por-estado.sql): un cambio acá va con su
// migración.
import { ErrorDeDominio, noEncontrado } from "@crm/nucleo";

export const ESTADOS_DEL_PEDIDO = [
  "pedido",
  "aprobado",
  "rechazado",
  "en-curso",
  "listo",
  "fallido",
  "vencido",
] as const;

export type EstadoDelPedido = (typeof ESTADOS_DEL_PEDIDO)[number];

export const esEstadoDelPedido = (valor: string): valor is EstadoDelPedido =>
  (ESTADOS_DEL_PEDIDO as readonly string[]).includes(valor);

/**
 * Transiciones válidas, nunca hacia atrás (ADR 0016). `en-curso` → `en-curso` es el reintento del trabajo (suma un
 * intento). `fallido` llega solo desde `aprobado` o `en-curso`: un pedido sin aprobar termina sin cambiar (T1-126).
 */
export const TRANSICIONES: Readonly<Record<EstadoDelPedido, readonly EstadoDelPedido[]>> = {
  pedido: ["aprobado", "rechazado"],
  aprobado: ["en-curso", "fallido"],
  "en-curso": ["en-curso", "listo", "fallido"],
  listo: ["vencido"],
  rechazado: [],
  fallido: [],
  vencido: [],
};

/** Estados de los que el pedido ya no sale. */
export const ESTADOS_FINALES: readonly EstadoDelPedido[] = ESTADOS_DEL_PEDIDO.filter(
  (estado) => TRANSICIONES[estado].length === 0,
);

export const puedePasar = (desde: EstadoDelPedido, hacia: EstadoDelPedido): boolean =>
  TRANSICIONES[desde].includes(hacia);

/** ADR 0016: el pedido pasa solo por las transiciones válidas. Si no, 409: el pedido cambió o ya terminó. */
export function validarTransicion(desde: EstadoDelPedido, hacia: EstadoDelPedido): void {
  if (puedePasar(desde, hacia)) return;
  throw new ErrorDeDominio({
    codigo: "transicion-invalida",
    titulo: "El pedido de exportación no puede pasar a ese estado",
    estado: 409,
    detalle: `Transición no válida: ${desde} → ${hacia}`,
  });
}

/** Lo del pedido que importa para resolverlo. */
export type PedidoAResolver = { id: string; pedidoPor: string; empresaId: string };

/** Quien aprueba o rechaza. */
export type Resolutor = { usuarioId: string; empresaId: string };

/**
 * Dos ids son del mismo usuario aunque difieran en espacios al borde o en mayúsculas: compara como el trigger
 * `pedido_sin_retroceso` (`lower(btrim(...))`, db/migraciones/0003-pedido-congelado-por-estado.sql). `trim` quita
 * también tabulaciones y saltos, que el `check` de formato de la base ya rechaza: nunca es más laxo que la base.
 */
export const mismoUsuario = (a: string, b: string): boolean => a.trim().toLowerCase() === b.trim().toLowerCase();

/**
 * El `sub` de quien pide o resuelve, con la misma regla que los `check` pedido_por_formato_de_sub y
 * resuelto_por_formato_de_sub (db/migraciones/0003-pedido-congelado-por-estado.sql; T1-166): sin espacios al borde, en
 * minúsculas, solo `^[a-z0-9][a-z0-9._:@-]*$` y a lo sumo 255 caracteres. El patrón ya excluye espacios y mayúsculas, y
 * como solo admite ASCII el largo en UTF-16 es el mismo que el de `length()` en la base.
 */
const FORMATO_DEL_SUB = /^[a-z0-9][a-z0-9._:@-]*$/;
export const LARGO_MAXIMO_DEL_SUB = 255;

/**
 * Técnico 9.2.6 (T1-192): un `sub` fuera de formato no identifica a una persona de la concesión de forma inequívoca, así
 * que no pide ni resuelve: 403 antes de escribir, en vez de llegar a la base y que el `check` responda 500.
 */
export function validarSubDelUsuario(sub: string): void {
  if (sub.length <= LARGO_MAXIMO_DEL_SUB && FORMATO_DEL_SUB.test(sub)) return;
  throw new ErrorDeDominio({
    codigo: "usuario-fuera-de-formato",
    titulo: "El usuario no tiene un identificador válido para la exportación",
    estado: 403,
    detalle: `El identificador del usuario va en minúsculas, sin espacios, solo con [a-z0-9._:@-] y a lo sumo ${LARGO_MAXIMO_DEL_SUB} caracteres`,
  });
}

/**
 * Cuatro ojos (plan/decisiones.md, 2026-11-30; técnico 9.2.6): aprueba o rechaza otra persona de la misma empresa,
 * nunca quien pidió. Un pedido de otra empresa se responde como no encontrado (contrato 7.2.10.2). El rol
 * `administracion` lo controla la ruta (ADR 0004).
 */
export function validarCuatroOjos(pedido: PedidoAResolver, resolutor: Resolutor): void {
  if (resolutor.empresaId !== pedido.empresaId) throw noEncontrado("Pedido de exportación", pedido.id);
  if (mismoUsuario(resolutor.usuarioId, pedido.pedidoPor)) {
    throw new ErrorDeDominio({
      codigo: "cuatro-ojos",
      titulo: "Quien pidió la exportación no la puede resolver",
      estado: 403,
      detalle: "Otra persona con rol administracion de la misma empresa aprueba o rechaza el pedido",
    });
  }
}

/** El motivo del pedido y el del rechazo: como el `check` de la tabla (no en blanco y a lo sumo 2000 caracteres). */
export const LARGO_MAXIMO_DEL_MOTIVO = 2000;

/** Lo que una persona pide: hoy solo la exportación completa (técnico 9.2.6). */
export type EntradaDePedido = { alcance?: unknown; incluyeReservados?: unknown; motivo?: unknown };

export type NuevoPedido = { alcance: "completa"; incluyeReservados: boolean; motivo: string };

type Falta = { campo: string; mensaje: string };

function faltaDeMotivo(motivo: unknown): Falta | null {
  if (typeof motivo !== "string" || motivo.trim() === "") return { campo: "motivo", mensaje: "Decí por qué" };
  if (motivo.trim().length > LARGO_MAXIMO_DEL_MOTIVO) {
    return { campo: "motivo", mensaje: `A lo sumo ${LARGO_MAXIMO_DEL_MOTIVO} caracteres` };
  }
  return null;
}

/**
 * Técnico 9.2.6 y ADR 0016: el pedido dice qué se exporta (por ahora, todo), si el archivo lleva los datos reservados
 * (Ley 25.326) y por qué se pide. Todas las faltas juntas, en un 422.
 */
export function validarNuevoPedido(entrada: EntradaDePedido): NuevoPedido {
  const faltas: Falta[] = [];
  if (entrada.alcance !== undefined && entrada.alcance !== "completa") {
    faltas.push({ campo: "alcance", mensaje: "Por ahora solo la exportación completa" });
  }
  if (typeof entrada.incluyeReservados !== "boolean") {
    faltas.push({ campo: "incluyeReservados", mensaje: "Decí si el archivo lleva los datos reservados" });
  }
  const motivo = faltaDeMotivo(entrada.motivo);
  if (motivo) faltas.push(motivo);
  if (faltas.length > 0) {
    throw new ErrorDeDominio({
      codigo: "pedido-invalido",
      titulo: "El pedido de exportación está incompleto",
      estado: 422,
      errores: faltas,
    });
  }
  return {
    alcance: "completa",
    incluyeReservados: entrada.incluyeReservados as boolean,
    motivo: (entrada.motivo as string).trim(),
  };
}

/** ADR 0016: el rechazo lleva su motivo (lo exige también el trigger `pedido_sin_retroceso`). */
export function validarMotivoDeRechazo(motivo: unknown): string {
  const falta = faltaDeMotivo(motivo);
  if (falta) {
    throw new ErrorDeDominio({
      codigo: "motivo-obligatorio",
      titulo: "El rechazo lleva su motivo",
      estado: 422,
      errores: [falta],
    });
  }
  return (motivo as string).trim();
}
