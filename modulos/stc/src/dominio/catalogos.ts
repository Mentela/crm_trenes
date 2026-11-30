// Catálogos cerrados del módulo STC.

/**
 * Las tres líneas de la concesión (licitación 504/2-0004-LPU26). Cada una tiene su sistema conectado: San Martín usa
 * el STC de BCyL desde 2018 (BS 230), Urquiza desde 2022 (BS 131 y 137) y Belgrano desde 2022 (BS 38).
 */
export const LINEAS_DE_LA_CONCESION = ["belgrano", "san-martin", "urquiza"] as const;

export type LineaDeLaConcesion = (typeof LINEAS_DE_LA_CONCESION)[number];

/**
 * Contrato 5.2.1 inc. 7 y 7.7.2: en cada línea se mantiene el sistema de BCyL con sus licencias o se usa un sistema
 * alternativo con las licencias, certificaciones y adecuaciones necesarias. El simulador (REQ-STC-003) sirve para
 * construir, probar y capacitar; nunca para producción.
 */
export const TIPOS_DE_SISTEMA = ["stc_bcyl", "alternativo", "simulador"] as const;

export type TipoDeSistema = (typeof TIPOS_DE_SISTEMA)[number];

/** Contrato 7.7.2: lo que respalda el uso del sistema, una licencia o un contrato (PBCP Belgrano anexo 4). */
export const TIPOS_DE_INSTRUMENTO = ["licencia", "contrato"] as const;

export type TipoDeInstrumento = (typeof TIPOS_DE_INSTRUMENTO)[number];

export const esLineaDeLaConcesion = (valor: string): valor is LineaDeLaConcesion =>
  (LINEAS_DE_LA_CONCESION as readonly string[]).includes(valor);

export const esTipoDeSistema = (valor: string): valor is TipoDeSistema =>
  (TIPOS_DE_SISTEMA as readonly string[]).includes(valor);

export const esTipoDeInstrumento = (valor: string): valor is TipoDeInstrumento =>
  (TIPOS_DE_INSTRUMENTO as readonly string[]).includes(valor);
