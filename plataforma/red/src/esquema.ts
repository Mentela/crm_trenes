// Tablas del esquema `red` (db/migraciones/0001-lineas-ramales-estaciones.sql) para Kysely. Las escrituras de la red
// real las hará `modulos/red` con auditoría y outbox; acá están los tipos para leerla y para sembrarla en tests.
import type { ColumnType, GeneratedAlways } from "kysely";

/** Geometría PostGIS tal como la devuelve pg (EWKB en hexadecimal). Se escribe con `lineaWgs84` o `puntoWgs84`. */
export type Geometria = string & { readonly __geometria: true };

/** Km de una progresiva: `numeric(9, 3)` (resolución de 1 m). pg lo devuelve como texto. */
export type Km = ColumnType<string, string | number, string | number>;

export type TablasDeRed = {
  "red.lineas": { codigo: string; nombre: string };
  "red.ramales": {
    id: string;
    linea: string;
    nombre: string;
    /** Eje en WGS84 (EPSG 4326). */
    eje: Geometria;
    /** Eje en POSGAR 07 / Gauss-Krüger faja 5 (EPSG 5347), derivado del anterior. */
    eje_posgar: GeneratedAlways<Geometria>;
  };
  "red.puntos_fijos": {
    ramal: string;
    km: Km;
    ubicacion: Geometria;
    /** Posición del punto sobre el eje (0 a 1); la mantiene la base. */
    fraccion: GeneratedAlways<number>;
  };
  "red.estaciones": { id: GeneratedAlways<string>; ramal: string; nombre: string; km: Km };
};
