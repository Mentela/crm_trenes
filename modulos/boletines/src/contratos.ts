// Lo único que otro módulo puede importar de boletines (ADR 0001 y 0009): los eventos que publica y sus tipos. La
// documentación de cada uno está en SPEC.md. Todos son internos: ninguno se declara con `eventoExterno` (SO-001 IV.3.1.3).
import type { Evento } from "@crm/eventos";
import type { FuncionDesignada, TipoDeBoletin } from "./dominio/catalogos.ts";

export type { FuncionDesignada, TipoDeBoletin } from "./dominio/catalogos.ts";

/** Nombre y versión vigente de cada evento. Un cambio incompatible de la forma sube la versión. */
export const EVENTOS_DE_BOLETINES = {
  novedadEmitida: { tipo: "boletines.novedad.emitida", version: 1 },
  designacionCreada: { tipo: "boletines.designacion.creada", version: 1 },
  vigenciaCambiada: { tipo: "boletines.designacion.vigencia-cambiada", version: 1 },
  designacionRevocada: { tipo: "boletines.designacion.revocada", version: 1 },
} as const;

/** Un boletín emitido, sin su texto ni su autor (Ley 25.326, art. 4; SO-001 IV.3.1.3): se leen con permiso, por su id. */
export type DatosNovedadEmitida = {
  boletinId: string;
  /** Correlativo de la línea. */
  numero: number;
  tipo: TipoDeBoletin;
  empresaId: string;
  /** En uno de incidente, la del suceso: puede no ser de la concesión. */
  linea: string;
  ramal: string;
  /** Con tres decimales. */
  km: number;
  /** ISO 8601 en UTC. */
  emitidoEn: string;
  /** Solo en uno de incidente. */
  sucesoId: string | null;
};

/** Una designación, para quien necesite proyectarla (ADR 0012). */
export type DatosDesignacion = {
  designacionId: string;
  empresaId: string;
  linea: string;
  funcion: FuncionDesignada;
  /** Reservado: identifica a una persona. */
  usuarioId: string;
  /** `AAAA-MM-DD`, hora argentina. */
  vigenteDesde: string;
  vigenteHasta: string | null;
  /** ISO 8601 en UTC. */
  revocadaEn: string | null;
  version: number;
};

export type NovedadEmitida = Evento<"boletines.novedad.emitida", DatosNovedadEmitida>;
export type DesignacionCreada = Evento<"boletines.designacion.creada", DatosDesignacion>;
export type VigenciaCambiada = Evento<"boletines.designacion.vigencia-cambiada", DatosDesignacion>;
export type DesignacionRevocada = Evento<"boletines.designacion.revocada", DatosDesignacion>;
