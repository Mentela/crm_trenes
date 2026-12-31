// Catálogos de los boletines. Los mismos valores están en los `check` de la migración 0001.

/**
 * Las líneas de la concesión (contrato 5.4.2), con los códigos de la red. Las únicas de lo que emite o designa una persona;
 * el boletín de incidente lleva la línea del suceso, que puede ser otra.
 */
export const LINEAS_DE_LA_CONCESION = ["belgrano", "san-martin", "urquiza"] as const;

/** Técnico 9.3.1 inc. 2: el sistema de boletines es de novedades, alertas e incidentes. */
export const TIPOS_DE_BOLETIN = ["novedad", "alerta", "incidente"] as const;
export type TipoDeBoletin = (typeof TIPOS_DE_BOLETIN)[number];

/** Los que emite una persona. El de incidente nace del suceso, con su vínculo (REQ-BOL-001). */
export const TIPOS_QUE_EMITE_UNA_PERSONA = ["novedad", "alerta"] as const satisfies readonly TipoDeBoletin[];
export type TipoQueEmiteUnaPersona = (typeof TIPOS_QUE_EMITE_UNA_PERSONA)[number];

/**
 * Funciones que las normas reservan a una persona (ADR 0012, punto 2): el Operador de Control (RO arts. 14 y 43), el
 * funcionario facultado que emite los boletines de servicio (RO art. 43), el agente autorizado de Vía y Obras que fija las
 * precauciones (RO de Belgrano art. 352) y quien valida por Seguridad Operacional (SO-001 IV.3.1.4).
 */
export const FUNCIONES_DESIGNADAS = [
  "operador_de_control",
  "funcionario_facultado",
  "agente_de_via_y_obras",
  "seguridad_operacional",
] as const;
export type FuncionDesignada = (typeof FUNCIONES_DESIGNADAS)[number];

/** El código de una línea o de un ramal, el mismo patrón que en sucesos. */
export const PATRON_DEL_CODIGO = "^[a-z0-9][a-z0-9-]*$";
/** El km más grande de lo que emite una persona. */
export const KM_MAXIMO = 99_999;
/** El de un boletín de incidente: lo que entra en `numeric(9, 3)`, igual que en el suceso. */
export const KM_MAXIMO_DE_UN_SUCESO = 999_999.999;
