// Ubicación por ramal y km (REQ-PLA-007): el km es la fuente de verdad y las coordenadas se derivan del eje
// calibrado con puntos fijos (técnico 25.2.14.2). El eje se recorre en POSGAR 07 / Gauss-Krüger faja 5
// (EPSG 5347, metros planos del marco oficial); la calibración absorbe la deformación de la proyección.
// Solo se traen los puntos fijos vecinos al valor buscado y los de los extremos, por índice: la conversión no
// depende de cuántos puntos fijos tenga el ramal.
import { noEncontrado } from "@crm/nucleo";
import { type QueryExecutorProvider, type RawBuilder, sql } from "kysely";
import { fraccionEnKm, kmEnFraccion, type PuntoDeCalibracion } from "./calibracion.ts";
import { ubicacionInvalida } from "./errores.ts";

/** Cualquier instancia de Kysely o transacción, sea cual sea el esquema del módulo que la usa. */
export type EjecutorSql = QueryExecutorProvider;

/** POSGAR 2007 / Argentina 5 (Gauss-Krüger, meridiano central 60° O). */
export const SRID_POSGAR07 = 5347;

export type Coordenada =
  | { sistema: "wgs84"; lng: number; lat: number }
  | { sistema: "posgar07"; este: number; norte: number };

export type Ubicacion = {
  ramal: string;
  km: number;
  wgs84: { lng: number; lat: number };
  posgar07: { este: number; norte: number; srid: typeof SRID_POSGAR07 };
};

export type KmDeUnaCoordenada = {
  ramal: string;
  km: number;
  /** Distancia en metros de la coordenada al eje del ramal. */
  desvioM: number;
};

/** Un tramo de un ramal entre dos km, incluidos los extremos. */
export type Tramo = { ramal: string; kmDesde: number; kmHasta: number };

export type GeometriaGeoJson =
  | { type: "LineString"; coordinates: [number, number][] }
  | { type: "Point"; coordinates: [number, number] };

export type TramoDelEje = Tramo & {
  /** Geometría del tramo en WGS84 (GeoJSON, 7 decimales: ~1 cm). */
  geometria: GeometriaGeoJson;
  /** Largo real del tramo sobre el elipsoide, en metros. */
  longitudM: number;
  estaciones: { id: string; nombre: string; km: number }[];
};

function exigirFinito(campo: string, valor: number, mensaje: string) {
  if (!Number.isFinite(valor)) throw ubicacionInvalida(campo, mensaje);
}

/** Puntos fijos alrededor de `valor` (por km o por fracción) y los dos de cada extremo. */
async function puntosVecinos(
  db: EjecutorSql,
  ramal: string,
  columna: "km" | "fraccion",
  valor: number,
): Promise<PuntoDeCalibracion[]> {
  const c = sql.ref(`p.${columna}`);
  const desde = sql`select p.km, p.fraccion from red.puntos_fijos p where p.ramal = r.id`;
  const { rows } = await sql<{ puntos: PuntoDeCalibracion[] | null }>`
    select (
      select json_agg(json_build_object('km', v.km, 'fraccion', v.fraccion))
      from (
        (${desde} and ${c} <= ${valor} order by ${c} desc limit 2)
        union (${desde} and ${c} > ${valor} order by ${c} asc limit 2)
        union (${desde} order by ${c} asc limit 2)
        union (${desde} order by ${c} desc limit 2)
      ) v
    ) as puntos
    from red.ramales r
    where r.id = ${ramal}`.execute(db);
  const [fila] = rows;
  if (!fila) throw noEncontrado("Ramal", ramal);
  return (fila.puntos ?? []).map((p) => ({ km: Number(p.km), fraccion: Number(p.fraccion) }));
}

async function fraccionDelKm(db: EjecutorSql, ramal: string, km: number) {
  return fraccionEnKm(ramal, await puntosVecinos(db, ramal, "km", km), km);
}

/** Coordenadas de un km de un ramal, en WGS84 y en POSGAR 07. */
export async function kmACoordenada(db: EjecutorSql, ramal: string, km: number): Promise<Ubicacion> {
  exigirFinito("km", km, "El km tiene que ser un número");
  const fraccion = await fraccionDelKm(db, ramal, km);
  const { rows } = await sql<{ este: number; norte: number; lng: number; lat: number }>`
    select ST_X(p.g) as este, ST_Y(p.g) as norte, ST_X(w.g) as lng, ST_Y(w.g) as lat
    from red.ramales r
    cross join lateral (select ST_LineInterpolatePoint(r.eje_posgar, ${fraccion}::float8) as g) p
    cross join lateral (select ST_Transform(p.g, 4326) as g) w
    where r.id = ${ramal}`.execute(db);
  const [fila] = rows;
  if (!fila) throw noEncontrado("Ramal", ramal);
  return {
    ramal,
    km,
    wgs84: { lng: fila.lng, lat: fila.lat },
    posgar07: { este: fila.este, norte: fila.norte, srid: SRID_POSGAR07 },
  };
}

/** Punto en POSGAR 07 a partir de una coordenada en cualquiera de los dos marcos, validada. */
function puntoPosgar07(coordenada: Coordenada): RawBuilder<unknown> {
  if (coordenada.sistema === "wgs84") {
    const { lng, lat } = coordenada;
    if (!Number.isFinite(lng) || lng < -180 || lng > 180) {
      throw ubicacionInvalida("lng", "La longitud va de -180 a 180");
    }
    if (!Number.isFinite(lat) || lat < -90 || lat > 90) throw ubicacionInvalida("lat", "La latitud va de -90 a 90");
    return sql`ST_Transform(ST_SetSRID(ST_MakePoint(${lng}::float8, ${lat}::float8), 4326), ${sql.lit(SRID_POSGAR07)})`;
  }
  const { este, norte } = coordenada;
  exigirFinito("este", este, "El este tiene que ser un número");
  exigirFinito("norte", norte, "El norte tiene que ser un número");
  return sql`ST_SetSRID(ST_MakePoint(${este}::float8, ${norte}::float8), ${sql.lit(SRID_POSGAR07)})`;
}

/** Km del punto del eje más cercano a la coordenada, y cuánto se desvía la coordenada del eje. */
export async function coordenadaAKm(
  db: EjecutorSql,
  ramal: string,
  coordenada: Coordenada,
): Promise<KmDeUnaCoordenada> {
  const punto = puntoPosgar07(coordenada);
  const { rows } = await sql<{ fraccion: number; desvio_m: number }>`
    select ST_LineLocatePoint(r.eje_posgar, p.g) as fraccion,
           ST_Distance(
             ST_Transform(p.g, 4326)::geography,
             ST_Transform(ST_ClosestPoint(r.eje_posgar, p.g), 4326)::geography
           ) as desvio_m
    from red.ramales r
    cross join (select ${punto} as g) p
    where r.id = ${ramal}`.execute(db);
  const [fila] = rows;
  if (!fila) throw noEncontrado("Ramal", ramal);
  const km = kmEnFraccion(ramal, await puntosVecinos(db, ramal, "fraccion", fila.fraccion), fila.fraccion);
  return { ramal, km, desvioM: fila.desvio_m };
}

/** Geometría, largo y estaciones del tramo de un ramal entre dos km (incluidos). */
export async function tramoEntre(
  db: EjecutorSql,
  ramal: string,
  kmDesde: number,
  kmHasta: number,
): Promise<TramoDelEje> {
  exigirFinito("kmDesde", kmDesde, "El km de inicio tiene que ser un número");
  exigirFinito("kmHasta", kmHasta, "El km de fin tiene que ser un número");
  if (kmDesde > kmHasta) throw ubicacionInvalida("kmHasta", "El km de fin no puede ser menor que el de inicio");
  const desde = await fraccionDelKm(db, ramal, kmDesde);
  const hasta = await fraccionDelKm(db, ramal, kmHasta);
  // Con progresivas descendentes el km de inicio está más adelante en el eje: se corta al revés y se invierte,
  // así la geometría siempre va de kmDesde a kmHasta.
  const tramo = sql`ST_LineSubstring(r.eje_posgar, ${Math.min(desde, hasta)}::float8, ${Math.max(desde, hasta)}::float8)`;
  const orientado = desde <= hasta ? tramo : sql`ST_Reverse(${tramo})`;

  const { rows } = await sql<{ geometria: GeometriaGeoJson; longitud_m: number }>`
    select ST_AsGeoJSON(t.g, 7)::json as geometria, ST_Length(t.g::geography) as longitud_m
    from red.ramales r
    cross join lateral (select ST_Transform(${orientado}, 4326) as g) t
    where r.id = ${ramal}`.execute(db);
  const [fila] = rows;
  if (!fila) throw noEncontrado("Ramal", ramal);

  const { rows: estaciones } = await sql<{ id: string; nombre: string; km: number }>`
    select id::text as id, nombre, km::float8 as km
    from red.estaciones
    where ramal = ${ramal} and km between ${kmDesde} and ${kmHasta}
    order by km`.execute(db);

  return { ramal, kmDesde, kmHasta, geometria: fila.geometria, longitudM: fila.longitud_m, estaciones };
}

/**
 * Condición SQL "el elemento está en el tramo": mismo ramal y km entre los extremos, incluidos. Para que cada
 * módulo consulte sus propios elementos (pasos a nivel, obras, sucesos) guardados por ramal y km, con un índice
 * por (ramal, km). Sirve en `.where(enTramo(tramo))` de Kysely y dentro de un `sql` crudo.
 */
export function enTramo(tramo: Tramo, columnas: { ramal?: string; km?: string } = {}): RawBuilder<boolean> {
  const ramal = sql.ref(columnas.ramal ?? "ramal");
  const km = sql.ref(columnas.km ?? "km");
  return sql<boolean>`(${ramal} = ${tramo.ramal} and ${km} between ${tramo.kmDesde} and ${tramo.kmHasta})`;
}
