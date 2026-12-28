// Lo único que otro módulo puede importar de tráfico (ADR 0001 y 0009): los eventos que publica, con su nombre,
// versión y forma, y los tipos públicos de la decisión del sistema. Solo tipos y constantes: nada de implementación.
// La documentación de cada evento está en SPEC.md. Un suscriptor de otro módulo valida los datos por nombre con su
// propio esquema y tolera campos de más (ADR 0009 §3).
import type { Evento } from "@crm/eventos";
import type { DecisionDeSistema, FaltaDelAviso } from "./dominio/catalogos.ts";
import type { Hito } from "./dominio/reloj.ts";

export type { DecisionDeSistema, FaltaDelAviso, LineaDeLaConcesion } from "./dominio/catalogos.ts";
export type { Hito } from "./dominio/reloj.ts";

/** Nombre y versión vigente de cada evento del módulo. Un cambio incompatible de la forma sube la versión. */
export const EVENTOS_DE_TRAFICO = {
  decisionDelSistemaRegistrada: { tipo: "trafico.decision-del-sistema-registrada", version: 1 },
  decisionDelSistemaActualizada: { tipo: "trafico.decision-del-sistema-actualizada", version: 1 },
  sistemaComunicadoALaAc: { tipo: "trafico.sistema-comunicado-a-la-ac", version: 1 },
  comunicacionDelSistemaPendiente: { tipo: "trafico.comunicacion-del-sistema-pendiente", version: 2 },
} as const;

/** Empresa y línea del recurso: con esto autoriza quien recibe (contrato 7.2.10.2). La decisión no tiene ramal. */
type Alcance = { empresaId: string; linea: string };

export type DatosDecisionDelSistema = Alcance & {
  decisionId: string;
  /** `AAAA-MM-DD`. */
  firmaDelContrato: string;
  /** `AAAA-MM-DD`. */
  tomaDePosesion: string;
  /** `null` mientras la línea no decidió. */
  decision: DecisionDeSistema | null;
  decididaEl: string | null;
  /** Escrito a mano y en claro, como `fundamento` y `referencia`: la ayuda del campo pide no nombrar personas (T1-503). */
  sistema: string | null;
  fundamento: string | null;
  /** La AC conoce la decisión y el sistema actuales (contrato 5.2.2 inc. 2). */
  comunicacionVigente: boolean;
};

export type Cambios = {
  /** Campos que cambiaron respecto de la versión anterior. */
  cambios: string[];
  /** Versión de la decisión después del cambio. */
  version: number;
};

export type DatosSistemaComunicado = Alcance & {
  comunicacionId: string;
  decisionId: string;
  decision: DecisionDeSistema;
  sistema: string | null;
  /** `AAAA-MM-DD`: fecha de la nota a la AC. */
  comunicadaEl: string;
  /** Número de la nota o del expediente. */
  referencia: string;
  /** SHA-256 de la constancia, en hexadecimal (REQ-PLA-008). */
  huella: string;
};

export type DatosComunicacionPendiente = Alcance & {
  avisoId: string;
  /** `null` si la línea no tiene cargada la transición ni la decisión. */
  decisionId: string | null;
  /** Si falta tomar la decisión o solo comunicarla a la AC. */
  falta: FaltaDelAviso;
  hito: Hito;
  /** Días de anticipación del aviso (30 o 7); `null` si el hito ya venció. */
  umbralDias: number | null;
  /** `AAAA-MM-DD`: último día para comunicar por este hito. */
  venceEl: string;
  /** Días civiles que faltan al emitir el aviso; negativo si el hito ya venció. */
  restanteDias: number;
};

export type EventoDecisionDelSistemaRegistrada = Evento<
  "trafico.decision-del-sistema-registrada",
  DatosDecisionDelSistema
>;
export type EventoDecisionDelSistemaActualizada = Evento<
  "trafico.decision-del-sistema-actualizada",
  DatosDecisionDelSistema & Cambios
>;
export type EventoSistemaComunicadoALaAc = Evento<"trafico.sistema-comunicado-a-la-ac", DatosSistemaComunicado>;
export type EventoComunicacionDelSistemaPendiente = Evento<
  "trafico.comunicacion-del-sistema-pendiente",
  DatosComunicacionPendiente
>;
