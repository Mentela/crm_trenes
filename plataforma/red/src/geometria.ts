// Geometrías WGS84 para escribir en las columnas PostGIS del esquema `red`, siempre como parámetros (GeoJSON), nunca
// armando SQL con texto.
import { sql } from "@crm/db";
import type { RawBuilder } from "kysely";
import { ubicacionInvalida } from "./errores.ts";
import type { Geometria } from "./esquema.ts";

export const EPSG_WGS84 = 4326;
/** Técnico 25.2.14.2: POSGAR 07, proyección Gauss-Krüger faja 5 (meridiano central 60° O). */
export const EPSG_POSGAR07_FAJA5 = 5347;

/** Coordenada geográfica WGS84 en grados decimales. */
export type Wgs84 = { lon: number; lat: number };

/** Valida longitud y latitud; `campo` nombra la entrada en el error. */
export function validarWgs84(punto: Wgs84, campo = "wgs84"): void {
  const errores: { campo: string; mensaje: string }[] = [];
  if (!Number.isFinite(punto.lon) || Math.abs(punto.lon) > 180) {
    errores.push({ campo: `${campo}.lon`, mensaje: "La longitud va de -180 a 180 grados" });
  }
  if (!Number.isFinite(punto.lat) || Math.abs(punto.lat) > 90) {
    errores.push({ campo: `${campo}.lat`, mensaje: "La latitud va de -90 a 90 grados" });
  }
  if (errores.length) throw ubicacionInvalida("Coordenada WGS84 fuera de rango", errores);
}

const desdeGeoJson = (geojson: object) =>
  sql<Geometria>`public.st_setsrid(public.st_geomfromgeojson(${JSON.stringify(geojson)}), ${sql.lit(EPSG_WGS84)})`;

/** Línea WGS84 de al menos dos vértices `[lon, lat]`. */
export function lineaWgs84(vertices: readonly (readonly [number, number])[]): RawBuilder<Geometria> {
  if (vertices.length < 2) throw ubicacionInvalida("Una línea necesita al menos dos vértices");
  vertices.forEach(([lon, lat], i) => {
    validarWgs84({ lon, lat }, `vertices[${i}]`);
  });
  return desdeGeoJson({ type: "LineString", coordinates: vertices });
}

/** Punto WGS84. */
export function puntoWgs84(punto: Wgs84): RawBuilder<Geometria> {
  validarWgs84(punto);
  return desdeGeoJson({ type: "Point", coordinates: [punto.lon, punto.lat] });
}
