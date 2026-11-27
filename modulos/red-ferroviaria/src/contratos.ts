// Lo único que otro módulo puede importar de red ferroviaria (ADR 0001 y 0009): los eventos que publica, con su
// nombre, versión y forma, y los tipos públicos de los tramos. Solo tipos, constantes, interfaces de puertos y
// funciones puras de `dominio/`; nunca la implementación (el puerto `ConsultasDeRed` llega con T1-04). La
// documentación de cada evento está en SPEC.md.
import type { Evento } from "@crm/eventos";
import type { FechaCivil, OrigenDelTramo } from "./dominio/tramos.ts";

export type { FechaCivil, OrigenDelTramo, SituacionEnLaConcesion } from "./dominio/tramos.ts";
export { FUERA_DE_LA_CONCESION } from "./dominio/tramos.ts";

/** Nombre y versión vigente de cada evento del módulo. Un cambio incompatible de la forma sube la versión. */
export const EVENTOS_DE_RED_FERROVIARIA = {
  tramoRegistrado: { tipo: "red-ferroviaria.tramo-registrado", version: 1 },
} as const;

/** Un tramo concesionado de un ramal, con el origen que lo respalda y su vigencia (REQ-RED-001). */
export type TramoConcesionado = {
  tramoId: string;
  linea: string;
  ramal: string;
  /** Progresivas globales del ramal, con tres decimales; pueden ser descendentes. */
  kmDesde: number;
  kmHasta: number;
  origen: OrigenDelTramo;
  /** Desde cuándo rige (inclusive) y su baja (exclusive; `null` mientras rige). */
  vigenteDesde: FechaCivil;
  vigenteHasta: FechaCivil | null;
};

export type DatosTramoRegistrado = TramoConcesionado;

export type EventoTramoRegistrado = Evento<"red-ferroviaria.tramo-registrado", DatosTramoRegistrado>;

/** Rutas reservadas de cada evento (`reservados` de `publicar`): la red no tiene datos personales. */
export const RESERVADOS_DE_RED_FERROVIARIA = {} as const;
