// Avisos de vencimiento de la licencia o el contrato del sistema conectado (REQ-STC-002). Contrato 7.7.2: el sistema
// opera con licencias vigentes; anexo IV 5.5: 1.000 UP por día de atraso si falta para la TdP. Se avisa con 90 y 30
// días de anticipación con el reloj de `@crm/plazos` (REQ-PLA-005), en días corridos y hora argentina; nunca sumando
// días a mano.
import { crearReloj, evaluarReloj, fechaCivilAR, inicioDelDiaAR, type RelojDePlazo } from "@crm/plazos";
import type { Instrumento } from "./sistemaConectado.ts";

/** Días de anticipación con los que avisa el vencimiento (REQ-STC-002). */
export const UMBRALES_DE_AVISO = [90, 30] as const;

export type UmbralDeAviso = (typeof UMBRALES_DE_AVISO)[number];

export type RelojDeAviso = { umbralDias: UmbralDeAviso; reloj: RelojDePlazo };

export type AvisoDebido = { umbralDias: UmbralDeAviso; venceEl: string; restanteDias: number };

const DIA_MS = 86_400_000;

/** Días civiles de `desde` a `hasta` (negativo si `hasta` es anterior). */
export const diasEntre = (desde: string, hasta: string): number =>
  Math.round((Date.parse(`${hasta}T12:00:00Z`) - Date.parse(`${desde}T12:00:00Z`)) / DIA_MS);

/**
 * Un reloj por umbral: corre desde el inicio de la vigencia y vence al final de su último día; está «por vencer»
 * desde el día en que faltan 90 (o 30) días civiles o menos para el vencimiento. Los datos llegan validados (`erroresDeSistema`): vence después de empezar.
 */
export function relojesDeAviso(instrumento: Instrumento): RelojDeAviso[] {
  const inicio = inicioDelDiaAR(instrumento.vigenteDesde);
  const cantidad = diasEntre(instrumento.vigenteDesde, instrumento.venceEl);
  return UMBRALES_DE_AVISO.map((umbralDias) => ({
    umbralDias,
    reloj: crearReloj({
      inicio,
      plazo: { unidad: "dias_corridos", cantidad },
      // El día del vencimiento cuenta entero: con 90 días civiles por delante (hoy incluido el último) ya avisa.
      umbral: { horasAntes: (umbralDias + 1) * 24 },
    }),
  }));
}

/**
 * Los avisos que corresponden en este instante: los umbrales cuyo reloj está por vencer. Una licencia ya vencida no
 * avisa (la frena el control del arranque). Quien los emite guarda cada uno para no repetirlo.
 */
export function avisosDebidos(instrumento: Instrumento, ahora: Date): AvisoDebido[] {
  const restanteDias = diasEntre(fechaCivilAR(ahora), instrumento.venceEl);
  return relojesDeAviso(instrumento)
    .filter(({ reloj }) => evaluarReloj(reloj, ahora).estado === "por_vencer")
    .map(({ umbralDias }) => ({ umbralDias, venceEl: instrumento.venceEl, restanteDias }));
}
