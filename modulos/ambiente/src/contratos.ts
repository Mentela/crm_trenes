// Lo único que otro módulo puede importar de ambiente (ADR 0001 y 0009): los eventos que publica, con su nombre,
// versión y forma, y los tipos públicos de la línea de base. Solo tipos y constantes: nada de implementación. La
// documentación de cada evento está en SPEC.md. Un suscriptor de otro módulo valida los datos por nombre con su propio
// esquema y tolera campos de más (ADR 0009 §3).
import type { Evento } from "@crm/eventos";
import type { OrigenDeCaptura } from "./dominio/captura.ts";
import type { TipoDePasivo } from "./dominio/catalogos.ts";

export type { OrigenDeCaptura } from "./dominio/captura.ts";
export type { TipoDePasivo } from "./dominio/catalogos.ts";

/** Nombre y versión vigente de cada evento del módulo. Un cambio incompatible de la forma sube la versión. */
export const EVENTOS_DE_AMBIENTE = {
  puntoDeLineaDeBaseRegistrado: { tipo: "ambiente.punto-de-linea-de-base-registrado", version: 1 },
  puntoDeLineaDeBaseActualizado: { tipo: "ambiente.punto-de-linea-de-base-actualizado", version: 1 },
  pasivoDeLineaDeBaseRegistrado: { tipo: "ambiente.pasivo-de-linea-de-base-registrado", version: 1 },
  pasivoDeLineaDeBaseActualizado: { tipo: "ambiente.pasivo-de-linea-de-base-actualizado", version: 1 },
} as const;

/** Lo que se publica de cada foto: su huella y cuándo se tomó, nunca el contenido. */
export type FotoPublicada = {
  fotoId: string;
  /** SHA-256 del contenido, en hexadecimal. */
  huella: string;
  /** ISO 8601 con zona horaria: la hora de captura, no la de carga. */
  tomadaEn: string;
  origenFecha: OrigenDeCaptura;
};

/** Empresa y ubicación del recurso: con esto autoriza quien recibe (contrato 7.2.10.2). */
type Alcance = { empresaId: string; linea: string; ramal: string };

export type DatosPuntoDeLineaDeBase = Alcance & {
  puntoId: string;
  /** Kilómetro con tres decimales: la fuente de verdad de la ubicación. */
  km: number;
  descripcion: string;
  /** `AAAA-MM-DD`, anterior a la TdP. */
  relevadoEl: string;
  /** `AAAA-MM-DD`: fin de la concesión más 10 años (contrato 24.3.3). */
  conservarHasta: string;
  fotos: FotoPublicada[];
};

export type DatosPasivoDeLineaDeBase = Alcance & {
  pasivoId: string;
  kmInicio: number;
  kmFin: number;
  tipo: TipoDePasivo;
  /** Obligatoria si el tipo es `otro`. */
  descripcion: string | null;
  extensionEstimadaM: number;
  relevadoEl: string;
  conservarHasta: string;
  fotos: FotoPublicada[];
};

export type Cambios = {
  /** Campos que cambiaron respecto de la versión anterior. */
  cambios: string[];
  /** Versión del registro después del cambio. */
  version: number;
};

export type EventoPuntoDeLineaDeBaseRegistrado = Evento<
  "ambiente.punto-de-linea-de-base-registrado",
  DatosPuntoDeLineaDeBase
>;
export type EventoPuntoDeLineaDeBaseActualizado = Evento<
  "ambiente.punto-de-linea-de-base-actualizado",
  DatosPuntoDeLineaDeBase & Cambios
>;
export type EventoPasivoDeLineaDeBaseRegistrado = Evento<
  "ambiente.pasivo-de-linea-de-base-registrado",
  DatosPasivoDeLineaDeBase
>;
export type EventoPasivoDeLineaDeBaseActualizado = Evento<
  "ambiente.pasivo-de-linea-de-base-actualizado",
  DatosPasivoDeLineaDeBase & Cambios
>;
