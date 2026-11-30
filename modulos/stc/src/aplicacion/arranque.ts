// Lo que necesita `apps/api` para controlar el arranque en producción (T1-84): lee el historial de configuraciones de
// cada línea de la empresa concesionaria con sus renovaciones y aplica la regla pura `evaluarArranque`, que toma la
// configuración que rige y su instrumento vigente a la fecha (REQ-STC-002; contrato 7.7.2). Solo lee.
import type { Kysely } from "@crm/db";
import type { TablasDeStc } from "../db/esquema.ts";
import { type EvaluacionDeArranque, evaluarArranque } from "../dominio/arranque.ts";
import { LINEAS_DE_LA_CONCESION } from "../dominio/catalogos.ts";
import { configuracionesConRenovaciones } from "./sistemas.ts";

export type { EvaluacionDeArranque, ProblemaDeArranque } from "../dominio/arranque.ts";

/** ¿Permite la configuración del STC de la empresa arrancar en producción a esta hora? Dice qué línea falla y por qué. */
export async function evaluarConfiguracionDeArranque(
  db: Kysely<TablasDeStc>,
  consulta: { empresa: string; ahora: Date; lineas?: readonly string[] },
): Promise<EvaluacionDeArranque> {
  const configuraciones = await configuracionesConRenovaciones(db, consulta.empresa);
  return evaluarArranque(configuraciones, consulta.ahora, consulta.lineas ?? LINEAS_DE_LA_CONCESION);
}
