// Cuándo lo que la conciliación de fotos encontró en una línea, o en el lote entero de la corrida, no son fotos perdidas
// sino un almacén equivocado (T1-393; REQ-BIE-005; contrato 6.3.5; ADR 0002). Una foto marcada `fallida` no vuelve
// atrás: si la mayoría falta o no está retenida, lo más probable es que falle el almacén que mira el worker y no cada
// foto.
import { MAXIMO_DE_FOTOS_POR_PEDIDO } from "./observacion.ts";

/**
 * Desde cuántas fotos sospechosas (ausentes o sin retención COMPLIANCE) rige el tope: una más que las de un pedido
 * entero (`MAXIMO_DE_FOTOS_POR_PEDIDO`). Una carga que falla porque el S3 no respondió deja pendientes, y sin archivo,
 * todas las fotos de ese pedido: es una pérdida real y común, que se tiene que poder cerrar aunque esa hora no haya
 * otra foto pendiente, igual que una sola foto perdida. Por debajo de este mínimo, lo que protege es la comprobación
 * previa con una foto guardada (`comprobarElAlmacen`).
 */
export const MINIMO_DE_SOSPECHOSAS_PARA_LA_FALLA_SISTEMICA = MAXIMO_DE_FOTOS_POR_PEDIDO + 1;

/**
 * Si la mayoría (más de la mitad) de las fotos por las que el almacén respondió son sospechosas, desde el mínimo. Las
 * que dieron un error del almacén no cuentan en `respondidas`: no dicen nada de si el almacén es el correcto.
 */
export function esFallaSistemica({ sospechosas, respondidas }: { sospechosas: number; respondidas: number }): boolean {
  return sospechosas >= MINIMO_DE_SOSPECHOSAS_PARA_LA_FALLA_SISTEMICA && sospechosas * 2 > respondidas;
}

/**
 * Cuántas fotos sospechosas de una línea se pueden cerrar en una corrida, sean o no la mayoría: las de un pedido entero.
 * Con más, no se marca ninguna de esa línea: un almacén equivocado solo en parte (un prefijo o un bucket migrado a
 * medias) puede tener bien la mayoría, y `fallida` no vuelve atrás. Una pérdida real así de grande la mira una persona.
 */
export const MAXIMO_DE_PERDIDAS_POR_LINEA = MAXIMO_DE_FOTOS_POR_PEDIDO;

export const superaElMaximoPorLinea = (sospechosas: number): boolean => sospechosas > MAXIMO_DE_PERDIDAS_POR_LINEA;
