// Lo único que otro módulo puede importar de stc (ADR 0001 y 0009): los eventos que publica, con su nombre, versión y
// forma, los tipos públicos del sistema conectado y la regla pura del arranque. Nada de implementación. La
// documentación de cada evento está en SPEC.md. Un suscriptor de otro módulo valida los datos por nombre con su propio
// esquema y tolera campos de más (ADR 0009 §3).
import type { Evento } from "@crm/eventos";
import type { TipoDeInstrumento, TipoDeSistema } from "./dominio/catalogos.ts";
import type { Instrumento } from "./dominio/sistemaConectado.ts";

export {
  type EvaluacionDeArranque,
  evaluarArranque,
  type MotivoQueImpideArrancar,
  type ProblemaDeArranque,
  type SistemaParaArranque,
} from "./dominio/arranque.ts";
export {
  LINEAS_DE_LA_CONCESION,
  type LineaDeLaConcesion,
  type TipoDeInstrumento,
  type TipoDeSistema,
} from "./dominio/catalogos.ts";
export type { Instrumento } from "./dominio/sistemaConectado.ts";

/** Nombre y versión vigente de cada evento del módulo. Un cambio incompatible de la forma sube la versión. */
export const EVENTOS_DE_STC = {
  sistemaConectadoRegistrado: { tipo: "stc.sistema-conectado-registrado", version: 1 },
  sistemaConectadoActualizado: { tipo: "stc.sistema-conectado-actualizado", version: 1 },
  licenciaPorVencer: { tipo: "stc.licencia-por-vencer", version: 1 },
  licenciaVencida: { tipo: "stc.licencia-vencida", version: 1 },
  lineaSinSistema: { tipo: "stc.linea-sin-sistema", version: 1 },
  renovacionRegistrada: { tipo: "stc.renovacion-registrada", version: 1 },
  renovacionActualizada: { tipo: "stc.renovacion-actualizada", version: 1 },
} as const;

export type DatosSistemaConectado = {
  sistemaId: string;
  /** Empresa dueña del registro (contrato 7.2.10.2). */
  empresaId: string;
  linea: string;
  tipo: TipoDeSistema;
  nombre: string;
  /** `null` solo para el simulador. */
  instrumento: Instrumento | null;
  /** `AAAA-MM-DD`: desde cuándo rige la configuración. */
  rigeDesde: string;
  /** `AAAA-MM-DD`: fin de la concesión más 10 años (contrato 24.3.3). */
  conservarHasta: string;
};

export type DatosSistemaConectadoActualizado = DatosSistemaConectado & {
  /** Campos que cambiaron respecto de la versión anterior. */
  cambios: string[];
  /** Versión del registro después del cambio. */
  version: number;
};

/** Licencia o contrato cargado después del alta del sistema, con su vigencia (historial de instrumentos). */
export type DatosRenovacion = Instrumento & {
  renovacionId: string;
  sistemaId: string;
  /** Empresa dueña del registro (contrato 7.2.10.2). */
  empresaId: string;
  linea: string;
  /** `AAAA-MM-DD`: fin de la concesión más 10 años (contrato 24.3.3). */
  conservarHasta: string;
};

export type DatosRenovacionActualizada = DatosRenovacion & {
  /** Campos que cambiaron respecto de la versión anterior. */
  cambios: string[];
  /** Versión del registro después del cambio. */
  version: number;
};

export type DatosLicenciaPorVencer = {
  avisoId: string;
  sistemaId: string;
  empresaId: string;
  linea: string;
  tipoDeInstrumento: TipoDeInstrumento;
  referencia: string;
  /** `AAAA-MM-DD`: último día de vigencia. */
  venceEl: string;
  /** 90 o 30: el aviso que se emite. */
  umbralDias: number;
  /** Días civiles que faltan para el vencimiento, desde el día en que el aviso tenía que salir (SPEC.md, «Qué día es cada fecha»). */
  restanteDias: number;
};

export type DatosLicenciaVencida = {
  avisoId: string;
  sistemaId: string;
  empresaId: string;
  linea: string;
  tipoDeInstrumento: TipoDeInstrumento;
  referencia: string;
  /** `AAAA-MM-DD`: último día de vigencia, ya pasado. */
  venceEl: string;
  /** Días civiles que pasaron desde `venceEl` hasta el día en que el aviso tenía que salir, en negativo. */
  restanteDias: number;
};

export type DatosLineaSinSistema = {
  avisoId: string;
  empresaId: string;
  linea: string;
  /** La línea no tiene ningún sistema conectado, tiene el simulador o tiene uno real sin licencia ni contrato vigente. */
  motivo: "sin-sistema" | "simulador" | "instrumento-no-vigente";
  /** El simulador o el sistema sin instrumento vigente; `null` si no hay ninguno. */
  sistemaId: string | null;
  /** `AAAA-MM-DD`. */
  tomaDePosesion: string;
  /** `AAAA-MM-DD`: último día del plazo, el anterior a la TdP. */
  venceEl: string;
  /** 30 o 7 antes de la TdP; `null` en el aviso de cada día hábil desde la TdP. */
  umbralDias: number | null;
  /** Días civiles que faltan para `venceEl`, desde el día en que el aviso tenía que salir; negativo, los que pasaron. */
  restanteDias: number;
};

export type EventoSistemaConectadoRegistrado = Evento<"stc.sistema-conectado-registrado", DatosSistemaConectado>;
export type EventoSistemaConectadoActualizado = Evento<
  "stc.sistema-conectado-actualizado",
  DatosSistemaConectadoActualizado
>;
export type EventoLicenciaPorVencer = Evento<"stc.licencia-por-vencer", DatosLicenciaPorVencer>;
export type EventoLicenciaVencida = Evento<"stc.licencia-vencida", DatosLicenciaVencida>;
export type EventoLineaSinSistema = Evento<"stc.linea-sin-sistema", DatosLineaSinSistema>;
export type EventoRenovacionRegistrada = Evento<"stc.renovacion-registrada", DatosRenovacion>;
export type EventoRenovacionActualizada = Evento<"stc.renovacion-actualizada", DatosRenovacionActualizada>;
