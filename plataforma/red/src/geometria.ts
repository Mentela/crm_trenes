// Expresiones SQL para escribir geometrías del esquema `red` desde coordenadas WGS84 [lng, lat].
// Los valores viajan como parámetros: nada de SQL armado con strings.
import { type RawBuilder, sql } from "kysely";

export type LngLat = readonly [lng: number, lat: number];

/** Punto en WGS84 (EPSG 4326). */
export const puntoWgs84 = ([lng, lat]: LngLat): RawBuilder<string> =>
  sql<string>`ST_SetSRID(ST_MakePoint(${lng}::float8, ${lat}::float8), 4326)`;

/** LineString en WGS84 (EPSG 4326), en el sentido creciente del km. */
export const lineaWgs84 = (coordenadas: readonly LngLat[]): RawBuilder<string> =>
  sql<string>`ST_SetSRID(ST_GeomFromGeoJSON(${JSON.stringify({ type: "LineString", coordinates: coordenadas })}), 4326)`;
