// Estado del tramo en que cae cada bien, para la capa geográfica de bienes (REQ-BIE-008). Regla pura: la situación
// del tramo la da RED por el puerto `ConsultasDeRed` (REQ-RED-005), a la fecha que se consulta.
//
// Circular 5, consulta 62; PBCG 3.2.2.1 inc. 1 ap. a; contrato 6.2.1: lo que no está en el anexo I no es de la
// concesión («fuera de la concesión»). Técnico anexo III, p. 521, 525 y 531, y 2.3: sin operación, sin circulación o
// clausurado son tramos que no operan; a la demanda opera. PBCP San Martín anexo 1, p. 22 y 26: «en proceso de
// traspaso».
import { SITUACIONES_NO_OPERATIVAS, SITUACIONES_OPERATIVAS } from "@crm/red-ferroviaria/contratos";

/**
 * Los estados que muestra la capa. Los cuatro del criterio de REQ-BIE-008 y `sin_situacion`: un tramo de la concesión
 * que todavía no tiene su situación registrada en RED. No se completa con un valor supuesto.
 */
export const ESTADOS_DE_TRAMO = [
  "en_operacion",
  "sin_operacion",
  "en_traspaso",
  "fuera_de_la_concesion",
  "sin_situacion",
] as const;

export type EstadoDeTramo = (typeof ESTADOS_DE_TRAMO)[number];

const incluye = (lista: readonly string[], valor: string | null | undefined) => valor != null && lista.includes(valor);

/** El estado de la capa para la ubicación de un bien según RED: fuera de la concesión o la situación de su tramo. */
export function estadoDelTramo(ubicacion: { dentro: boolean; situacion?: string | null }): EstadoDeTramo {
  if (!ubicacion.dentro) return "fuera_de_la_concesion";
  if (incluye(SITUACIONES_OPERATIVAS, ubicacion.situacion)) return "en_operacion";
  if (incluye(SITUACIONES_NO_OPERATIVAS, ubicacion.situacion)) return "sin_operacion";
  if (ubicacion.situacion === "en-traspaso") return "en_traspaso";
  return "sin_situacion";
}
