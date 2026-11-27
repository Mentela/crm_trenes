// Catálogos cerrados de la línea de base ambiental.

/**
 * Contrato 19.4.1 a 19.4.3; circular 5, consulta 68: la línea de base indica los pasivos ambientales preexistentes a la
 * TdP, «como basurales, rezago de infraestructura y derrames». Lo que no entra en esos tres va como `otro`, con
 * descripción obligatoria (REQ-AMB-002).
 */
export const TIPOS_DE_PASIVO = ["basural", "rezago_de_infraestructura", "derrame", "otro"] as const;

export type TipoDePasivo = (typeof TIPOS_DE_PASIVO)[number];

export const esTipoDePasivo = (valor: string): valor is TipoDePasivo =>
  (TIPOS_DE_PASIVO as readonly string[]).includes(valor);
