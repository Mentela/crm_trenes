// Geometrías y marcos de referencia de la red. Las geometrías se escriben en WGS84 en las columnas PostGIS del
// esquema `red`, siempre como parámetros (GeoJSON o números), nunca armando SQL con texto. Técnico 25.2.14.2: las
// coordenadas oficiales son POSGAR 07 / Gauss-Krüger, en la faja que corresponda a cada punto.
import { sql } from "@crm/db";
import type { RawBuilder } from "kysely";
import { ubicacionInvalida } from "./errores.ts";
import type { Geometria } from "./esquema.ts";

export const EPSG_WGS84 = 4326;
/**
 * POSGAR 07 faja 5 (meridiano central 60° O). Es el plano métrico donde se guardan los ejes y se miden las posiciones
 * sobre ellos; la salida de coordenadas usa la faja de cada punto (`fajaPosgar07`).
 */
export const EPSG_POSGAR07_FAJA5 = 5347;

/** Coordenada geográfica WGS84 en grados decimales. */
export type Wgs84 = { lon: number; lat: number };

/** Coordenada plana POSGAR 07 / Gauss-Krüger en metros: `x` al este (con el número de faja como prefijo del falso
 * este: 5.500.000 es el meridiano central de la faja 5) e `y` al norte. */
export type Posgar07 = { x: number; y: number };

/** Faja de POSGAR 07: 1 (meridiano central 72° O) a 7 (54° O). */
export type FajaPosgar07 = 1 | 2 | 3 | 4 | 5 | 6 | 7;

/** Coordenada de entrada, en WGS84 o en POSGAR 07 (la faja sale del prefijo de `x`). */
export type Coordenada = { wgs84: Wgs84 } | { posgar07: Posgar07 };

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

/**
 * Técnico 25.2.14.2: faja de POSGAR 07 que corresponde a la longitud, la del meridiano central más cercano. En el
 * límite entre dos fajas va la del este; fuera del país, la faja extrema. La misma regla está en la base
 * (`red.faja_posgar07`).
 */
export function fajaPosgar07(lon: number): FajaPosgar07 {
  if (!Number.isFinite(lon)) {
    throw ubicacionInvalida(`${lon} no es una longitud válida`, [{ campo: "lon", mensaje: "Tiene que ser un número" }]);
  }
  return Math.min(7, Math.max(1, Math.floor((lon + 76.5) / 3))) as FajaPosgar07;
}

/** EPSG de cada faja de POSGAR 07: 5343 (faja 1) a 5349 (faja 7). */
export const epsgPosgar07 = (faja: FajaPosgar07): number => 5342 + faja;

/** Faja de una coordenada POSGAR 07, por el prefijo de su falso este (`x` de 1.000.000 a 7.999.999). */
export function fajaPosgar07DeX(x: number): FajaPosgar07 {
  const faja = Math.floor(x / 1_000_000);
  if (!Number.isFinite(x) || faja < 1 || faja > 7) {
    throw ubicacionInvalida("Coordenada POSGAR 07 fuera de las fajas 1 a 7", [
      { campo: "posgar07.x", mensaje: "La x lleva la faja como prefijo: de 1.000.000 a 7.999.999 metros" },
    ]);
  }
  return faja as FajaPosgar07;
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

/** Punto WGS84 de una coordenada dada en WGS84 o en POSGAR 07 (en su faja). */
export function puntoDeCoordenada(coordenada: Coordenada): RawBuilder<Geometria> {
  if ("wgs84" in coordenada) return puntoWgs84(coordenada.wgs84);
  const { x, y } = coordenada.posgar07;
  if (!Number.isFinite(x) || !Number.isFinite(y)) {
    throw ubicacionInvalida("Coordenada POSGAR 07 inválida", [
      { campo: "posgar07", mensaje: "x e y tienen que ser números finitos, en metros" },
    ]);
  }
  const epsg = epsgPosgar07(fajaPosgar07DeX(x));
  return sql<Geometria>`public.st_transform(public.st_setsrid(public.st_makepoint(${x}::float8, ${y}::float8),
    ${sql.lit(epsg)}), ${sql.lit(EPSG_WGS84)})`;
}
