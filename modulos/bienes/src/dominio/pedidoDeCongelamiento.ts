// Reglas del pedido de congelar el inventario inicial, que confirma otra persona (T1-476; REQ-BIE-006; PBCG 2.1.1.1;
// contrato 5.4.2 y 9.6.7; plan/decisiones.md, 2026-12-25). Reglas puras.
//
// Congelar no tiene vuelta atrás, y la fecha del acta abre los dos años de la línea de base: con una sola persona, una
// fecha mal escrita la corre. Lo pide un usuario del concesionario con alcance sobre la línea entera y lo confirma o lo
// rechaza otro con el mismo alcance. Sin confirmar no congela nada.
import type { Usuario } from "@crm/identidad";
import { ErrorDeDominio } from "@crm/nucleo";
import type { ErrorDeCampo } from "./bienes.ts";

/**
 * Un pedido nace `abierto` y termina una sola vez: otra persona lo confirma o lo rechaza, quien lo pidió lo retira.
 * `sin_efecto` ya no se produce: es de cuando la línea se podía congelar en un solo paso, sin el pedido (hasta T1-478).
 */
export const ESTADOS_DE_PEDIDO_DE_CONGELAMIENTO = [
  "abierto",
  "confirmado",
  "rechazado",
  "retirado",
  "sin_efecto",
] as const;
export type EstadoDePedidoDeCongelamiento = (typeof ESTADOS_DE_PEDIDO_DE_CONGELAMIENTO)[number];

/** Largo máximo del motivo con que se rechaza o se retira un pedido. */
export const MOTIVO_DEL_PEDIDO_MAXIMO = 1000;

const error = (estado: number, codigo: string, titulo: string, detalle: string, errores?: ErrorDeCampo[]) =>
  new ErrorDeDominio({ codigo, titulo, estado, detalle, ...(errores ? { errores } : {}) });

/** El motivo escrito de quien rechaza o retira; 422 `motivo-obligatorio` si falta. Sin el carácter nulo: PostgreSQL no lo guarda. */
export function motivoDelPedido(motivo: string | null | undefined): string {
  const texto = motivo?.trim() ?? "";
  if (texto !== "" && texto.length <= MOTIVO_DEL_PEDIDO_MAXIMO && !texto.includes("\0")) return texto;
  const mensaje = `Por qué se rechaza o se retira, hasta ${MOTIVO_DEL_PEDIDO_MAXIMO} caracteres`;
  throw error(422, "motivo-obligatorio", "Falta el motivo", mensaje, [{ campo: "motivo", mensaje }]);
}

/** Los pedidos son del concesionario: el subcontratista y el operador también escriben en bienes (contrato 7.2.10.2). */
export function exigirConcesionarioDelPedido(usuario: Usuario): void {
  if (usuario.roles.includes("concesionario")) return;
  throw error(
    403,
    "prohibido",
    "Acción no permitida",
    "Los pedidos de congelar el inventario inicial los hace, los responde y los consulta solo el concesionario",
  );
}

/**
 * La persona sin variantes de escritura: el mismo id con otras mayúsculas u otros espacios, también los que quedan entre
 * el prefijo y el id (`usuario: Ana`), no es otra persona. La base compara igual (`es_la_misma_persona`, migración 0019): por eso
 * las minúsculas van letra por letra (la sigma final no cambia según dónde esté) y la `İ` turca da `i`.
 */
const normalizada = (actor: string) =>
  Array.from(actor.replace(/\s/g, "").replaceAll("İ", "i"), (letra) => letra.toLowerCase()).join("");
export const esLaMismaPersona = (a: string, b: string) => normalizada(a) === normalizada(b);

/** Separación de funciones: confirma o rechaza otra persona que la que pidió. La base también lo exige. */
export function exigirQueRespondaOtraPersona(pedidoPor: string, actor: string): void {
  if (!esLaMismaPersona(pedidoPor, actor)) return;
  throw error(
    403,
    "separacion-de-funciones",
    "Quien pidió congelar no lo responde",
    "El pedido lo confirma o lo rechaza otro usuario del concesionario con alcance sobre la línea entera",
  );
}

/** Un pedido lo retira solo quien lo pidió. La base también lo exige. */
export function exigirQueRetireQuienPidio(pedidoPor: string, actor: string): void {
  if (esLaMismaPersona(pedidoPor, actor)) return;
  throw error(
    403,
    "no-es-quien-pidio",
    "El pedido lo retira quien lo pidió",
    "Otro usuario del concesionario no lo retira: lo confirma o lo rechaza",
  );
}

export function exigirPedidoAbierto(estado: EstadoDePedidoDeCongelamiento): void {
  if (estado === "abierto") return;
  throw error(
    409,
    "pedido-ya-respondido",
    "El pedido ya terminó",
    estado === "sin_efecto"
      ? "El pedido quedó sin efecto: la línea se congeló sin él"
      : `El pedido ya está ${estado}: se responde una sola vez`,
  );
}

export const pedidoYaAbierto = (linea: string) =>
  error(
    409,
    "pedido-de-congelamiento-abierto",
    "La línea ya tiene un pedido abierto",
    `Ya hay un pedido de congelar el inventario inicial de ${linea}: hay que confirmarlo, rechazarlo o retirarlo antes`,
  );

/** Quien confirma aprueba lo que se pidió: si lo que se congelaría ya no da esa huella, 409 y se pide de nuevo. */
export function exigirMismoContenido(huellaDelPedido: string, huella: string): void {
  if (huellaDelPedido === huella) return;
  throw error(
    409,
    "contenido-cambiado",
    "Lo que se va a congelar cambió desde el pedido",
    "No se congeló nada: hay que rechazar o retirar el pedido y pedirlo de nuevo",
  );
}

/**
 * El valor al azar con que se pidió congelar (T1-564; Ley 25.326, arts. 4 y 9). Un pedido de antes no lo tiene y su huella
 * dejaría probar nombres: 409, y se pide de nuevo.
 */
export function exigirSalDelPedido(sal: string | null): string {
  if (sal !== null) return sal;
  throw error(
    409,
    "pedido-sin-valor-al-azar",
    "El pedido es anterior a la protección de la huella",
    "No se congeló nada: con la huella de este pedido se podrían probar nombres de personas. Hay que rechazarlo, o que lo " +
      "retire quien lo pidió, y pedirlo de nuevo con la misma acta",
  );
}
