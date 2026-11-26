// Ubicación por ramal y km (REQ-PLA-007; técnico 25.2.14.2). El km es la fuente de verdad: las coordenadas se derivan
// del eje del ramal calibrado con puntos fijos y se expresan en WGS84 y en POSGAR 07 (Gauss-Krüger faja 5).
// Las posiciones sobre el eje se miden en POSGAR 07, que es plano y métrico: así la fracción de longitud es
// proporcional a la distancia recorrida, cosa que no pasa midiendo en grados. Cada consulta trae solo los puntos
// fijos vecinos al km o a la posición (por índice), nunca toda la calibración del ramal.
import { sql } from "@crm/db";
import { noEncontrado } from "@crm/nucleo";
import type { QueryExecutorProvider, RawBuilder } from "kysely";
import { fraccionAKm, kmAFraccion, type PuntoFijo } from "./calibracion.ts";
import { kmFueraDelRamal, ramalSinCalibrar, ubicacionInvalida } from "./errores.ts";
import { EPSG_POSGAR07_FAJA5, EPSG_WGS84, validarWgs84, type Wgs84 } from "./geometria.ts";

/** Cualquier Kysely o transacción, sea cual sea el esquema del módulo que consulta. */
export type Conexion = QueryExecutorProvider;

/** Coordenada plana POSGAR 07 / Gauss-Krüger faja 5 en metros: `x` al este, `y` al norte. */
export type Posgar07 = { x: number; y: number };

export type Coordenadas = { wgs84: Wgs84; posgar07: Posgar07 & { epsg: typeof EPSG_POSGAR07_FAJA5 } };

/** Coordenada de entrada, en WGS84 o en POSGAR 07 (faja 5). */
export type Coordenada = { wgs84: Wgs84 } | { posgar07: Posgar07 };

export type UbicacionEnRamal = { ramal: string; km: number } & Coordenadas;

export type KmDeCoordenada = {
  ramal: string;
  km: number;
  /** Distancia en metros de la coordenada consultada al eje. */
  desvioM: number;
  /** Punto del eje más cercano a la coordenada consultada. */
  enEje: Coordenadas;
};

export type Tramo = { ramal: string; kmDesde: number; kmHasta: number };

export type TramoDeRamal = Tramo & {
  /** Longitud geodésica del tramo en metros. */
  longitudM: number;
  /** Geometría GeoJSON del tramo en WGS84, en el sentido de `kmDesde` a `kmHasta`. */
  geometria: { type: "LineString"; coordinates: [number, number][] };
  /** Estaciones del tramo, extremos incluidos, en el sentido de `kmDesde` a `kmHasta`. */
  estaciones: { id: string; nombre: string; km: number }[];
};

/** Margen numérico para un km que cae justo en un extremo del eje. */
const TOLERANCIA = 1e-9;

function validarRamal(ramal: string) {
  if (typeof ramal !== "string" || ramal.trim() === "") {
    throw ubicacionInvalida("Falta el ramal", [{ campo: "ramal", mensaje: "Indicá el ramal" }]);
  }
}

function validarKm(km: number, campo = "km") {
  if (typeof km !== "number" || !Number.isFinite(km)) {
    throw ubicacionInvalida(`${String(km)} no es un km válido`, [{ campo, mensaje: "El km tiene que ser un número" }]);
  }
}

async function exigirRamal(db: Conexion, ramal: string) {
  const { rows } = await sql`select 1 from red.ramales where id = ${ramal}`.execute(db);
  if (rows.length === 0) throw noEncontrado("Ramal", ramal);
}

/** Los dos puntos fijos de cada lado del valor (por km o por posición sobre el eje). */
async function puntosVecinos(db: Conexion, ramal: string, por: "km" | "fraccion", valor: number) {
  const columna = sql.ref(por);
  const { rows } = await sql<PuntoFijo>`
    (select km::float8 as km, fraccion from red.puntos_fijos
      where ramal = ${ramal} and ${columna} <= ${valor} order by ${columna} desc limit 2)
    union all
    (select km::float8 as km, fraccion from red.puntos_fijos
      where ramal = ${ramal} and ${columna} > ${valor} order by ${columna} limit 2)`.execute(db);
  if (rows.length < 2) {
    await exigirRamal(db, ramal);
    throw ramalSinCalibrar(ramal);
  }
  return rows;
}

/** Fracción del eje donde cae el km; fuera del eje, error. */
async function fraccionDelKm(db: Conexion, ramal: string, km: number) {
  const fraccion = kmAFraccion(km, await puntosVecinos(db, ramal, "km", km));
  if (fraccion < -TOLERANCIA || fraccion > 1 + TOLERANCIA) throw kmFueraDelRamal(ramal, km);
  return Math.min(1, Math.max(0, fraccion));
}

type FilaDeCoordenadas = { x: number; y: number; lon: number; lat: number };

const aCoordenadas = (fila: FilaDeCoordenadas): Coordenadas => ({
  wgs84: { lon: fila.lon, lat: fila.lat },
  posgar07: { x: fila.x, y: fila.y, epsg: EPSG_POSGAR07_FAJA5 },
});

/** Columnas x, y (POSGAR 07) y lon, lat (WGS84) de un punto `p` en EPSG 5347. */
const columnasDeCoordenadas = sql`public.st_x(p) as x, public.st_y(p) as y,
  public.st_x(public.st_transform(p, ${sql.lit(EPSG_WGS84)})) as lon,
  public.st_y(public.st_transform(p, ${sql.lit(EPSG_WGS84)})) as lat`;

/** Coordenadas, en WGS84 y POSGAR 07, del punto del ramal en el km dado. */
export async function kmACoordenada(db: Conexion, ramal: string, km: number): Promise<UbicacionEnRamal> {
  validarRamal(ramal);
  validarKm(km);
  const fraccion = await fraccionDelKm(db, ramal, km);
  const { rows } = await sql<FilaDeCoordenadas>`
    select ${columnasDeCoordenadas}
      from (select public.st_lineinterpolatepoint(eje_posgar, ${fraccion}::float8) as p
              from red.ramales where id = ${ramal}) as punto`.execute(db);
  const [fila] = rows;
  if (!fila) throw noEncontrado("Ramal", ramal);
  return { ramal, km, ...aCoordenadas(fila) };
}

function puntoPosgar(coordenada: Coordenada): RawBuilder<unknown> {
  if ("wgs84" in coordenada) {
    validarWgs84(coordenada.wgs84);
    const { lon, lat } = coordenada.wgs84;
    return sql`public.st_transform(public.st_setsrid(public.st_makepoint(${lon}::float8, ${lat}::float8),
      ${sql.lit(EPSG_WGS84)}), ${sql.lit(EPSG_POSGAR07_FAJA5)})`;
  }
  const { x, y } = coordenada.posgar07;
  if (!Number.isFinite(x) || !Number.isFinite(y)) {
    throw ubicacionInvalida("Coordenada POSGAR 07 inválida", [
      { campo: "posgar07", mensaje: "x e y tienen que ser números finitos, en metros" },
    ]);
  }
  return sql`public.st_setsrid(public.st_makepoint(${x}::float8, ${y}::float8), ${sql.lit(EPSG_POSGAR07_FAJA5)})`;
}

/** Km del punto del eje más cercano a la coordenada, con el desvío y ese punto del eje. */
export async function coordenadaAKm(db: Conexion, ramal: string, coordenada: Coordenada): Promise<KmDeCoordenada> {
  validarRamal(ramal);
  const consultado = puntoPosgar(coordenada);
  const { rows } = await sql<FilaDeCoordenadas & { fraccion: number; desvio: number }>`
    select ${columnasDeCoordenadas}, fraccion, desvio
      from (select public.st_closestpoint(r.eje_posgar, c.punto) as p,
                   public.st_linelocatepoint(r.eje_posgar, c.punto) as fraccion,
                   public.st_distance(r.eje_posgar, c.punto) as desvio
              from red.ramales r, (select ${consultado} as punto) as c
             where r.id = ${ramal}) as proyectado`.execute(db);
  const [fila] = rows;
  if (!fila) throw noEncontrado("Ramal", ramal);
  const km = fraccionAKm(fila.fraccion, await puntosVecinos(db, ramal, "fraccion", fila.fraccion));
  return { ramal, km, desvioM: fila.desvio, enEje: aCoordenadas(fila) };
}

/** Geometría, longitud y estaciones del ramal entre dos km, en el sentido de `kmDesde` a `kmHasta`. */
export async function tramoEntre(db: Conexion, ramal: string, kmDesde: number, kmHasta: number): Promise<TramoDeRamal> {
  validarRamal(ramal);
  validarKm(kmDesde, "kmDesde");
  validarKm(kmHasta, "kmHasta");
  if (kmDesde === kmHasta) throw ubicacionInvalida("Un tramo necesita dos km distintos");
  const desde = await fraccionDelKm(db, ramal, kmDesde);
  const hasta = await fraccionDelKm(db, ramal, kmHasta);

  const { rows } = await sql<{ geometria: TramoDeRamal["geometria"]; longitud: number }>`
    select public.st_asgeojson(t)::json as geometria, public.st_length(t::public.geography) as longitud
      from (select public.st_transform(
                     case when ${desde > hasta} then public.st_reverse(s) else s end, ${sql.lit(EPSG_WGS84)}) as t
              from (select public.st_linesubstring(eje_posgar, ${Math.min(desde, hasta)}::float8,
                             ${Math.max(desde, hasta)}::float8) as s
                      from red.ramales where id = ${ramal}) as substring) as tramo`.execute(db);
  const [fila] = rows;
  if (!fila) throw noEncontrado("Ramal", ramal);

  const sentido = kmDesde < kmHasta ? sql`asc` : sql`desc`;
  const estaciones = await sql<TramoDeRamal["estaciones"][number]>`
    select id::text as id, nombre, km::float8 as km from red.estaciones
     where ${enTramo({ ramal, kmDesde, kmHasta })}
     order by km ${sentido}, id`.execute(db);

  return { ramal, kmDesde, kmHasta, longitudM: fila.longitud, geometria: fila.geometria, estaciones: estaciones.rows };
}

/**
 * Condición SQL «está en este tramo» sobre las columnas de ramal y km de cualquier tabla, para que cada módulo traiga
 * sus elementos de un tramo por índice (ramal, km): `.where(enTramo(tramo, { ramal: "e.ramal", km: "e.km" }))`.
 * Incluye los extremos y acepta el tramo en cualquier sentido.
 */
export function enTramo(tramo: Tramo, columnas: { ramal: string; km: string } = { ramal: "ramal", km: "km" }) {
  validarRamal(tramo.ramal);
  validarKm(tramo.kmDesde, "kmDesde");
  validarKm(tramo.kmHasta, "kmHasta");
  const desde = Math.min(tramo.kmDesde, tramo.kmHasta);
  const hasta = Math.max(tramo.kmDesde, tramo.kmHasta);
  return sql<boolean>`(${sql.ref(columnas.ramal)} = ${tramo.ramal}
    and ${sql.ref(columnas.km)} between ${desde} and ${hasta})`;
}
