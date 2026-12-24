// Catálogos cerrados del módulo de tráfico.

/** Las tres líneas de la concesión (licitación 504/2-0004-LPU26): cada una decide su sistema de tráfico. */
export const LINEAS_DE_LA_CONCESION = ["belgrano", "san-martin", "urquiza"] as const;

export type LineaDeLaConcesion = (typeof LINEAS_DE_LA_CONCESION)[number];

/**
 * Contrato 5.2.1 inc. 7: en la transición se decide mantener los sistemas de BCyL con sus licencias o proponer otro
 * que cumpla el técnico art. 9; contrato 7.7.2: el sistema alternativo con sus licencias, certificaciones y
 * adecuaciones.
 */
export const DECISIONES_DE_SISTEMA = ["mantener_bcyl", "sistema_alternativo"] as const;

export type DecisionDeSistema = (typeof DECISIONES_DE_SISTEMA)[number];

/** Qué le falta a la línea que recibe un aviso: tomar la decisión, o solo comunicarla a la AC (contrato 5.2.2 inc. 2). */
export const FALTAS_DEL_AVISO = ["decision", "comunicacion"] as const;

export type FaltaDelAviso = (typeof FALTAS_DEL_AVISO)[number];

/** Tipos de archivo admitidos para la constancia de la comunicación a la AC. */
export const TIPOS_DE_CONSTANCIA = ["application/pdf", "image/jpeg", "image/png"] as const;

export const esLineaDeLaConcesion = (valor: string): valor is LineaDeLaConcesion =>
  (LINEAS_DE_LA_CONCESION as readonly string[]).includes(valor);

export const esDecisionDeSistema = (valor: string): valor is DecisionDeSistema =>
  (DECISIONES_DE_SISTEMA as readonly string[]).includes(valor);
