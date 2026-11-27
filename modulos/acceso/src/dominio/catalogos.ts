// Catálogos cerrados del acceso abierto. Cada valor sale del pliego: si el pliego cambia, cambia acá y en el CHECK de
// la migración que lo replica.

/**
 * Causas por las que un operador es «vinculado» (contrato 7.2.3.4; PBCG 2.1.1.136): el propio concesionario, una
 * empresa controlada o controlante, una del mismo grupo económico o un ex integrante del oferente. Preferir a un
 * vinculado exige fundamento (7.2.3.4), por eso la marca se registra con su causa.
 */
export const CAUSAS_DE_VINCULACION = [
  "concesionario",
  "controlada",
  "controlante",
  "mismo_grupo",
  "ex_integrante_del_oferente",
] as const;

export type CausaDeVinculacion = (typeof CAUSAS_DE_VINCULACION)[number];

export const esCausaDeVinculacion = (valor: string): valor is CausaDeVinculacion =>
  (CAUSAS_DE_VINCULACION as readonly string[]).includes(valor);

/** Estados de una solicitud de acceso: se recibe y se aprueba o se rechaza, una sola vez (técnico 5.4.1). */
export const ESTADOS_DE_SOLICITUD = ["recibida", "aprobada", "rechazada"] as const;

export type EstadoDeSolicitud = (typeof ESTADOS_DE_SOLICITUD)[number];

/**
 * Motivo de un rechazo: la falta de inscripción vigente en el RNOF (contrato 7.2.1.1: el acceso abierto es para los
 * operadores inscriptos) o una decisión fundada del concesionario.
 */
export const MOTIVOS_DE_RECHAZO = ["sin-inscripcion-vigente", "fundado"] as const;

export type MotivoDeRechazo = (typeof MOTIVOS_DE_RECHAZO)[number];
