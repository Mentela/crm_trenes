// Lo único que otro módulo puede importar de peaje (ADR 0001 y 0009): los eventos que publica, con su nombre, versión y
// forma, y los tipos públicos del peaje máximo. Solo tipos, constantes y funciones puras de `dominio/`. La
// documentación de cada evento está en SPEC.md. Un suscriptor de otro módulo valida los datos por nombre con su propio
// esquema y tolera campos de más (ADR 0009 §3).
import type { Evento } from "@crm/eventos";
import type { Acto, Causa, Tramo } from "./dominio/peajeMaximo.ts";

export type { Acto, Causa, CausaDeLinea, CausaDeTramo, Tramo } from "./dominio/peajeMaximo.ts";
export { CAUSAS, CAUSAS_DE_LINEA, CAUSAS_DE_TRAMO, UP_POR_PEAJE_MAXIMO, upDe } from "./dominio/peajeMaximo.ts";

/** Nombre y versión vigente de cada evento del módulo. Un cambio incompatible de la forma sube la versión. */
export const EVENTOS_DE_PEAJE = {
  peajeMaximoRegistrado: { tipo: "peaje.peaje-maximo-registrado", version: 1 },
} as const;

export type DatosPeajeMaximoRegistrado = {
  valorId: string;
  /** Empresa dueña del registro: la concesionaria de la línea (contrato 7.2.10.2). */
  empresaId: string;
  linea: string;
  causa: Causa;
  /** US$ por TKM, texto decimal con 5 decimales (circular 3, consulta 51). */
  valor: string;
  /** Solo en la recomposición (contrato 13.2.9), con 5 decimales; `null` en las demás causas. */
  componenteRecomposicion: string | null;
  acto: Acto;
  /** `AAAA-MM-DD`, inclusive. */
  vigenteDesde: string;
  /** `AAAA-MM-DD`, exclusive; solo en un incremento de tramo. Un valor de la línea rige hasta el siguiente. */
  vigenteHasta: string | null;
  /** El tramo de un incremento; `null` en un valor de toda la línea. */
  tramo: Tramo | null;
  /** UP en US$ (100 × el valor, anexo IV 3) si es un valor de toda la línea; `null` en un tramo, que no la mueve. */
  up: string | null;
};

export type EventoPeajeMaximoRegistrado = Evento<"peaje.peaje-maximo-registrado", DatosPeajeMaximoRegistrado>;
