// Ubicación por ramal y km (REQ-PLA-007; técnico 25.2.14.2). El km es la fuente de verdad: las coordenadas se derivan
// del eje del ramal calibrado con puntos fijos y se expresan en WGS84 y en POSGAR 07, en la faja que corresponde al
// punto (REQ-RED-024). Toda consulta recibe la fecha explícita y lee el eje, los puntos fijos y los km de estaciones
// que regían ese día (REQ-RED-033). Un ramal sin eje a esa fecha se sigue ubicando por km (ADR 0009 §1).
// Las posiciones sobre el eje se miden en POSGAR 07 faja 5, que es plano y métrico: así la fracción de longitud es
// proporcional a la distancia recorrida, cosa que no pasa midiendo en grados. Cada consulta trae solo los puntos
// fijos vecinos al km o a la posición (por índice), nunca toda la calibración del ramal.
import { sql } from "@crm/db";
import { noEncontrado } from "@crm/nucleo";
import type { QueryExecutorProvider } from "kysely";
import { fraccionAKm, kmAFraccion, type PuntoFijo } from "./calibracion.ts";
import { kmFueraDelRamal, ramalSinCalibrar, ramalSinEje, ubicacionInvalida } from "./errores.ts";
import { type FechaDeVigencia, validarFecha, vigenteEn } from "./fechas.ts";
import {
  type Coordenada,
  EPSG_POSGAR07_FAJA5,
  EPSG_WGS84,
  epsgPosgar07,
  type FajaPosgar07,
  type Posgar07,
  puntoDeCoordenada,
  type Wgs84,
} from "./geometria.ts";

/** Cualquier Kysely o transacción, sea cual sea el esquema del módulo que consulta. */
export type Conexion = QueryExecutorProvider;

export type Coordenadas = {
  wgs84: Wgs84;
  /** En la faja de POSGAR 07 que corresponde a la longitud del punto, con su EPSG (5343 a 5349). */
  posgar07: Posgar07 & { faja: FajaPosgar07; epsg: number };
};

/** Km de un ramal a una fecha. Si el ramal no tiene eje vigente ese día, `sinEje` y sin coordenadas. */
export type UbicacionEnRamal = { ramal: string; km: number; fecha: FechaDeVigencia } & (
  | { sinEje: true }
  | ({ sinEje: false } & Coordenadas)
);

export type KmDeCoordenada = {
  ramal: string;
  km: number;
  fecha: FechaDeVigencia;
  /** Distancia en metros de la coordenada consultada al eje. */
  desvioM: number;
  /** Punto del eje más cercano a la coordenada consultada. */
  enEje: Coordenadas;
};

export type Tramo = { ramal: string; kmDesde: number; kmHasta: number };

export type TramoDeRamal = Tramo & {
  fecha: FechaDeVigencia;
  /** Longitud geodésica del tramo en metros sobre el eje; sin eje, la diferencia de progresivas. */
  longitudM: number;
  /** Geometría GeoJSON del tramo en WGS84, en el sentido de `kmDesde` a `kmHasta`; `null` si no hay eje a la fecha. */
  geometria: { type: "LineString"; coordinates: [number, number][] } | null;
  /** Estaciones del tramo a la fecha, extremos incluidos, en el sentido de `kmDesde` a `kmHasta`. */
  estaciones: { id: string; nombre: string; km: number }[];
};

/** Margen numérico para un km que cae justo en un extremo del eje. */
const TOLERANCIA = 1e-9;

function validarRamal(ramal: string) {
  if (typeof ramal !== "string" || ramal.trim() === "") {
    throw ubicacionInvalida("Falta el ramal", [{ campo: "ramal", mensaje: "Indicá el ramal" }]);
  }
}

export function validarKm(km: number, campo = "km") {
  if (typeof km !== "number" || !Number.isFinite(km)) {
    throw ubicacionInvalida(`${String(km)} no es un km válido`, [{ campo, mensaje: "El km tiene que ser un número" }]);
  }
}

export async function exigirRamal(db: Conexion, ramal: string) {
  const { rows } = await sql`select 1 from red.ramales where id = ${ramal}`.execute(db);
  if (rows.length === 0) throw noEncontrado("Ramal", ramal);
}

/** Id de la versión del eje del ramal que rige en la fecha, si hay. */
async function ejeVigente(db: Conexion, ramal: string, fecha: FechaDeVigencia) {
  const { rows } = await sql<{ id: string }>`
    select e.id::text as id from red.ejes e where e.ramal = ${ramal} and ${vigenteEn("e", fecha)}`.execute(db);
  return rows[0]?.id;
}

/** Los dos puntos fijos vigentes de cada lado del valor (por km o por posición sobre la versión `eje` del eje). */
async function puntosVecinos(
  db: Conexion,
  consulta: { ramal: string; eje: string; fecha: FechaDeVigencia; por: "km" | "fraccion"; valor: number },
) {
  const { ramal, eje, fecha, por, valor } = consulta;
  const columna = sql.ref(por === "km" ? "p.km" : "c.fraccion");
  const vecinos = (lado: "antes" | "despues") => sql<PuntoFijo>`
    select p.km::float8 as km, c.fraccion
      from red.puntos_fijos p
      join red.calibracion c on c.punto_fijo = p.id and c.eje = ${eje}
     where p.ramal = ${ramal} and ${vigenteEn("p", fecha)}
       and ${lado === "antes" ? sql`${columna} <= ${valor}` : sql`${columna} > ${valor}`}
     order by ${columna} ${lado === "antes" ? sql`desc` : sql`asc`} limit 2`;
  const { rows } = await sql<PuntoFijo>`(${vecinos("antes")}) union all (${vecinos("despues")})`.execute(db);
  if (rows.length < 2) throw ramalSinCalibrar(ramal);
  return rows;
}

/** Fracción de la versión `eje` del eje donde cae el km; fuera del eje, error. */
async function fraccionDelKm(db: Conexion, ramal: string, eje: string, km: number, fecha: FechaDeVigencia) {
  const fraccion = kmAFraccion(km, await puntosVecinos(db, { ramal, eje, fecha, por: "km", valor: km }));
  if (fraccion < -TOLERANCIA || fraccion > 1 + TOLERANCIA) throw kmFueraDelRamal(ramal, km);
  return Math.min(1, Math.max(0, fraccion));
}

type FilaDeCoordenadas = { lon: number; lat: number; faja: FajaPosgar07; x: number; y: number };

const aCoordenadas = (fila: FilaDeCoordenadas): Coordenadas => ({
  wgs84: { lon: fila.lon, lat: fila.lat },
  posgar07: { x: fila.x, y: fila.y, faja: fila.faja, epsg: epsgPosgar07(fila.faja) },
});

/**
 * Para un punto `p` en EPSG 5347 de la consulta de la que se cuelga: lo pasa a WGS84 (`w.g`), elige su faja de
 * POSGAR 07 (`f.faja`, con `red.faja_posgar07`) y lo expresa en ella (`k.gk`). EPSG de la faja n: 5342 + n.
 */
const lateralesDeCoordenadas = sql`
  cross join lateral (select public.st_transform(p, ${sql.lit(EPSG_WGS84)}) as g) as w
  cross join lateral (select red.faja_posgar07(public.st_x(w.g)) as faja) as f
  cross join lateral (select public.st_transform(p, 5342 + f.faja) as gk) as k`;

const columnasDeCoordenadas = sql`public.st_x(w.g) as lon, public.st_y(w.g) as lat, f.faja,
  public.st_x(k.gk) as x, public.st_y(k.gk) as y`;

/** Coordenadas, en WGS84 y POSGAR 07, del punto del ramal en el km dado, con la calibración vigente a la fecha. */
export async function kmACoordenada(
  db: Conexion,
  consulta: { ramal: string; km: number; fecha: FechaDeVigencia },
): Promise<UbicacionEnRamal> {
  const { ramal, km, fecha } = consulta;
  validarRamal(ramal);
  validarKm(km);
  validarFecha(fecha);
  const eje = await ejeVigente(db, ramal, fecha);
  if (!eje) {
    await exigirRamal(db, ramal);
    return { ramal, km, fecha, sinEje: true };
  }
  const fraccion = await fraccionDelKm(db, ramal, eje, km, fecha);
  const { rows } = await sql<FilaDeCoordenadas>`
    select ${columnasDeCoordenadas}
      from (select public.st_lineinterpolatepoint(eje_posgar, ${fraccion}::float8) as p
              from red.ejes where id = ${eje}) as punto
      ${lateralesDeCoordenadas}`.execute(db);
  return { ramal, km, fecha, sinEje: false, ...aCoordenadas(rows[0] as FilaDeCoordenadas) };
}

/** Km del punto del eje más cercano a la coordenada, con el desvío y ese punto del eje, con el eje vigente a la fecha. */
export async function coordenadaAKm(
  db: Conexion,
  consulta: { ramal: string; coordenada: Coordenada; fecha: FechaDeVigencia },
): Promise<KmDeCoordenada> {
  const { ramal, coordenada, fecha } = consulta;
  validarRamal(ramal);
  validarFecha(fecha);
  const consultado = puntoDeCoordenada(coordenada);
  const eje = await ejeVigente(db, ramal, fecha);
  if (!eje) {
    await exigirRamal(db, ramal);
    throw ramalSinEje(ramal, fecha);
  }
  const { rows } = await sql<FilaDeCoordenadas & { fraccion: number; desvio: number }>`
    select ${columnasDeCoordenadas}, fraccion, desvio
      from (select public.st_closestpoint(e.eje_posgar, c.punto) as p,
                   public.st_linelocatepoint(e.eje_posgar, c.punto) as fraccion,
                   public.st_distance(e.eje_posgar, c.punto) as desvio
              from red.ejes e,
                   (select public.st_transform(${consultado}, ${sql.lit(EPSG_POSGAR07_FAJA5)}) as punto) as c
             where e.id = ${eje}) as proyectado
      ${lateralesDeCoordenadas}`.execute(db);
  const fila = rows[0] as FilaDeCoordenadas & { fraccion: number; desvio: number };
  const vecinos = await puntosVecinos(db, { ramal, eje, fecha, por: "fraccion", valor: fila.fraccion });
  return { ramal, km: fraccionAKm(fila.fraccion, vecinos), fecha, desvioM: fila.desvio, enEje: aCoordenadas(fila) };
}

/**
 * Geometría, longitud y estaciones del ramal entre dos km a la fecha, en el sentido de `kmDesde` a `kmHasta`. Sin eje
 * a esa fecha, el tramo sale igual por progresivas, sin geometría. No trae una estación mal cargada cuyo nombre se liberó
 * (T1-528): si no, saldría dos veces, con la que la reemplaza.
 */
export async function tramoEntre(db: Conexion, consulta: Tramo & { fecha: FechaDeVigencia }): Promise<TramoDeRamal> {
  const { ramal, kmDesde, kmHasta, fecha } = consulta;
  validarRamal(ramal);
  validarKm(kmDesde, "kmDesde");
  validarKm(kmHasta, "kmHasta");
  validarFecha(fecha);
  if (kmDesde === kmHasta) throw ubicacionInvalida("Un tramo necesita dos km distintos");

  const eje = await ejeVigente(db, ramal, fecha);
  let geometria: TramoDeRamal["geometria"] = null;
  // Sin eje, la longitud es la diferencia de progresivas, redondeada al milímetro.
  let longitudM = Math.round(Math.abs(kmHasta - kmDesde) * 1e6) / 1e3;
  if (eje) {
    const desde = await fraccionDelKm(db, ramal, eje, kmDesde, fecha);
    const hasta = await fraccionDelKm(db, ramal, eje, kmHasta, fecha);
    const { rows } = await sql<{ geometria: NonNullable<TramoDeRamal["geometria"]>; longitud: number }>`
      select public.st_asgeojson(t)::json as geometria, public.st_length(t::public.geography) as longitud
        from (select public.st_transform(
                       case when ${desde > hasta} then public.st_reverse(s) else s end, ${sql.lit(EPSG_WGS84)}) as t
                from (select public.st_linesubstring(eje_posgar, ${Math.min(desde, hasta)}::float8,
                               ${Math.max(desde, hasta)}::float8) as s
                        from red.ejes where id = ${eje}) as substring) as tramo`.execute(db);
    const fila = rows[0] as { geometria: NonNullable<TramoDeRamal["geometria"]>; longitud: number };
    geometria = fila.geometria;
    longitudM = fila.longitud;
  } else {
    await exigirRamal(db, ramal);
  }

  const sentido = kmDesde < kmHasta ? sql`asc` : sql`desc`;
  const estaciones = await sql<TramoDeRamal["estaciones"][number]>`
    select e.id::text as id, e.nombre, k.km::float8 as km
      from red.km_de_estaciones k
      join red.estaciones e on e.id = k.estacion
     where ${enTramo({ ramal, kmDesde, kmHasta }, { ramal: "k.ramal", km: "k.km" })} and ${vigenteEn("k", fecha)}
       and not e.nombre_liberado
     order by k.km ${sentido}, e.id`.execute(db);

  return { ramal, kmDesde, kmHasta, fecha, longitudM, geometria, estaciones: estaciones.rows };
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
