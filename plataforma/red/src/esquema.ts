// Tipos Kysely del esquema `red` (db/migraciones). Las geometrías se leen como EWKB hexadecimal; para escribirlas
// usá lineaWgs84 / puntoWgs84 (geometria.ts). Los km son numeric(10, 3): se escriben como número y pg los devuelve
// como texto; las funciones de ubicacion.ts ya los devuelven como número.
import type { ColumnType, GeneratedAlways } from "kysely";

/** Geometría PostGIS: se lee como EWKB hexadecimal y se escribe con una expresión SQL o en EWKT. */
export type Geometria = ColumnType<string, string, string>;
/** Km con precisión de metro (numeric(10, 3)). */
export type Km = ColumnType<string, number | string, number | string>;

export interface TablaLineas {
  codigo: string;
  nombre: string;
}

export interface TablaRamales {
  id: string;
  linea: string;
  nombre: string;
  /** Eje en WGS84 (EPSG 4326). */
  eje: Geometria;
  /** Eje en POSGAR 07 / Gauss-Krüger faja 5 (EPSG 5347), derivado de `eje`. */
  eje_posgar: GeneratedAlways<string>;
}

export interface TablaPuntosFijos {
  id: GeneratedAlways<string>;
  ramal: string;
  km: Km;
  /** Punto en WGS84 (EPSG 4326). */
  ubicacion: Geometria;
  /** Dónde cae el punto sobre el eje (0 a 1); lo calcula la base. */
  fraccion: GeneratedAlways<number>;
}

export interface TablaEstaciones {
  id: GeneratedAlways<string>;
  ramal: string;
  nombre: string;
  km: Km;
}

export interface EsquemaRed {
  "red.lineas": TablaLineas;
  "red.ramales": TablaRamales;
  "red.puntos_fijos": TablaPuntosFijos;
  "red.estaciones": TablaEstaciones;
}
