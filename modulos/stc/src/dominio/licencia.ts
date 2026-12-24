// Avisos de vencimiento de la licencia o el contrato del sistema conectado (REQ-STC-002). Contrato 7.7.2: el sistema
// opera con licencias vigentes; anexo IV 5.5: 1.000 UP por día de atraso si falta para la TdP. Se avisa con 90 y 30
// días de anticipación con el reloj de `@crm/plazos` (REQ-PLA-005), en días corridos y hora argentina; nunca sumando
// días a mano.
import { crearReloj, evaluarReloj, fechaCivilAR, inicioDelDiaAR, type RelojDePlazo } from "@crm/plazos";
import {
  instrumentosDe,
  instrumentoVigente,
  problemaDeLinea,
  type SistemaParaArranque,
  sistemaQueRige,
} from "./arranque.ts";
import type { Instrumento } from "./sistemaConectado.ts";

/**
 * Días de anticipación con los que avisa el vencimiento (REQ-STC-002). Umbral propio: el pliego pide la licencia vigente
 * (contrato 7.7.2), no la anticipación del aviso.
 */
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
 * El aviso que corresponde en este instante: el del umbral más chico cuyo reloj está por vencer. Si la licencia se ve
 * por primera vez con 30 días o menos, sale solo el de 30 (el de 90 ya no informa nada). Una licencia ya vencida la
 * avisa `avisoDeLicenciaVencida` (avisosDeLinea.ts), una vez por día hábil: la API arranca igual y las rutas de
 * operación de esa línea responden 503 `stc-no-habilitado` (ADR 0019). Quien lo emite lo guarda para no repetirlo.
 */
export function avisosDebidos(instrumento: Instrumento, ahora: Date): AvisoDebido[] {
  const restanteDias = diasEntre(fechaCivilAR(ahora), instrumento.venceEl);
  const debido = relojesDeAviso(instrumento)
    .filter(({ reloj }) => evaluarReloj(reloj, ahora).estado === "por_vencer")
    .sort((a, b) => a.umbralDias - b.umbralDias)[0];
  return debido ? [{ umbralDias: debido.umbralDias, venceEl: instrumento.venceEl, restanteDias }] : [];
}

/** El día civil siguiente a `fecha` (`AAAA-MM-DD`). */
export const diaSiguiente = (fecha: string): string =>
  new Date(Date.parse(`${fecha}T12:00:00Z`) + DIA_MS).toISOString().slice(0, 10);

export type AvisosDeLinea<S extends SistemaParaArranque> = {
  /** La configuración que rige hoy en la línea. */
  sistema: S;
  /** Su instrumento vigente hoy: el que se avisa, aunque ya esté cargada la renovación. */
  instrumento: Instrumento;
  avisos: AvisoDebido[];
};

/**
 * Los avisos de vencimiento de una línea en `ahora` (REQ-STC-002; contrato 7.7.2): se avisa el instrumento vigente a
 * la fecha de la configuración que rige, no el último cargado. Si el día siguiente a su vencimiento la línea ya queda
 * cubierta (una renovación o un sistema nuevo con su instrumento ya rige desde el vencimiento), no hay nada que avisar.
 * `null` si hoy la línea no tiene un instrumento vigente (sin sistema, simulador, vencido o sin empezar).
 */
export function avisosDeLaLinea<S extends SistemaParaArranque>(
  sistemas: readonly S[],
  linea: string,
  ahora: Date,
): AvisosDeLinea<S> | null {
  const hoy = fechaCivilAR(ahora);
  const sistema = sistemaQueRige(sistemas, linea, hoy);
  if (!sistema || sistema.tipo === "simulador") return null;
  const instrumento = instrumentoVigente(instrumentosDe(sistema), hoy);
  if (!instrumento) return null;
  const cubierta = problemaDeLinea(sistemas, linea, diaSiguiente(instrumento.venceEl)) === null;
  return { sistema, instrumento, avisos: cubierta ? [] : avisosDebidos(instrumento, ahora) };
}
