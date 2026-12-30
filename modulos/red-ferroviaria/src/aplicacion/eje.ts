// Eje georreferenciado de la red real, capa geográfica de la concesión y control de calibración contra las estaciones
// del anexo 2 (REQ-RED-024; técnico 25.2.14.2; PBCG 2.1.1.85 a 2.1.1.87; circular 5, C62).
//
// El eje y los puntos fijos son de `plataforma/red` (ADR 0009 §1): el caso de uso los escribe con sus funciones de
// escritura dentro de su propia transacción, que además registra el cambio (REQ-RED-033), audita y publica
// `red-ferroviaria.eje-registrado`. La capa y el control solo leen, con la fecha explícita (ADR 0009 §2): la capa lleva
// solo los tramos del alcance vigente ese día (REQ-RED-001) y las coordenadas se piden en WGS 84 o en POSGAR 07.
import { auditar } from "@crm/auditoria";
import { enTransaccion, type Kysely, sql, type Transaction } from "@crm/db";
import { publicar } from "@crm/eventos";
import { ErrorDeDominio, noEncontrado, type Reloj, relojDelSistema } from "@crm/nucleo";
import {
  type Coordenadas,
  EPSG_WGS84,
  epsgPosgar07,
  type FajaPosgar07,
  fajaPosgar07,
  kmACoordenada,
  registrarEje,
  registrarPuntoFijo,
  type TablasDeRed,
  tramoEntre,
  vigenteEn,
} from "@crm/red";
import type { RawBuilder } from "kysely";
import { type Conexion, type EjeDelRamal, EVENTOS_DE_RED_FERROVIARIA } from "../contratos.ts";
import type { TablasDeRedFerroviaria } from "../db/esquema.ts";
import {
  type DatosDeEje,
  estacionesParaCalibrar,
  type SistemaDeCoordenadas,
  validarEje,
  validarSistema,
  validarUmbralDeCalibracion,
} from "../dominio/eje.ts";
import { SITUACIONES_NO_OPERATIVAS } from "../dominio/situacion.ts";
import { cambioSinFundamento } from "../dominio/textosEnLaAuditoria.ts";
import {
  type DatosDelCambio,
  esFechaCivil,
  type FechaCivil,
  fechaCivilEnArgentina,
  validarCambio,
} from "../dominio/vigencia.ts";
import { insertarCambio } from "./capas.ts";
import { noDadoDeBaja } from "./dadosDeBaja.ts";
import { posicionALaFecha } from "./datosDeEstacion.ts";
import { fechaInvalida } from "./puntos.ts";
import { tramosALaFecha } from "./redALaFecha.ts";
import { situacionesALaFecha } from "./situacion.ts";
import type { ContextoDeEscritura } from "./tramos.ts";

type Tablas = TablasDeRedFerroviaria & Pick<TablasDeRed, "red.ramales">;

const recurso = (ramal: string) => `eje/${ramal}`;

/**
 * Registra el eje georreferenciado de un ramal desde `vigenteDesde` (o la fecha del acto), con el km de su primer y su
 * último vértice, que quedan como puntos fijos de la calibración (técnico 25.2.14.2). El eje que regía queda con su
 * baja y ningún km guardado cambia. Rechaza un eje inválido (`eje-invalido`, 422), un cambio sin acto ni fundamento
 * (`cambio-invalido`, 422), un ramal que no está en la red (404) y una versión que no es posterior a la vigente
 * (`vigencia-superpuesta`, 409).
 */
export async function registrarEjeDeRamal<E>(
  db: Kysely<E> | Transaction<E>,
  entrada: DatosDeEje & DatosDelCambio,
  contexto: ContextoDeEscritura,
  reloj: Reloj = relojDelSistema,
): Promise<EjeDelRamal> {
  const hoy = fechaCivilEnArgentina(reloj.ahora());
  const eje = validarEje(entrada);
  const cambio = validarCambio(entrada, { autor: contexto.actor, hoy });
  return enTransaccion(db as unknown as Kysely<Tablas>, async (trx) => {
    const ramal = await trx.selectFrom("red.ramales").select("linea").where("id", "=", eje.ramal).executeTakeFirst();
    if (!ramal) throw noEncontrado("Ramal", eje.ramal);
    const vigenteDesde = cambio.vigenteDesde;
    const { id: ejeId } = await registrarEje(trx, { ramal: eje.ramal, vertices: eje.vertices, vigenteDesde });
    // Técnico 25.2.14.2: el km se pasa a coordenadas con puntos fijos de km conocido; los extremos del eje son los
    // primeros, y los puntos fijos de obra (REQ-RED-025) afinan la calibración después.
    const extremos = [
      { km: eje.kmInicial, vertice: eje.vertices[0] as [number, number] },
      { km: eje.kmFinal, vertice: eje.vertices.at(-1) as [number, number] },
    ];
    for (const { km, vertice } of extremos) {
      const [lon, lat] = vertice;
      await registrarPuntoFijo(trx, { ramal: eje.ramal, km, ubicacion: { wgs84: { lon, lat } }, vigenteDesde });
    }
    await insertarCambio(trx, recurso(eje.ramal), "eje", cambio);

    const registrado: EjeDelRamal = {
      ejeId,
      linea: ramal.linea,
      ramal: eje.ramal,
      kmInicial: eje.kmInicial,
      kmFinal: eje.kmFinal,
      vigenteDesde,
      cambio,
    };
    await auditar<Tablas>(trx, {
      actor: contexto.actor,
      accion: "registrar-eje",
      recurso: `red-ferroviaria.${recurso(eje.ramal)}`,
      despues: { ...registrado, vertices: eje.vertices.length },
    });
    await publicar(trx, {
      ...EVENTOS_DE_RED_FERROVIARIA.ejeRegistrado,
      datos: { ...registrado, cambio: cambioSinFundamento(cambio) },
    });
    return registrado;
  });
}

/** Un tramo de la capa, con su situación a la fecha resumida en `operativo` (REQ-RED-005). */
export type TramoDeLaCapa = {
  tramoId: string;
  linea: string;
  ramal: string;
  kmDesde: number;
  kmHasta: number;
  operativo: boolean;
};

/** Por qué un tramo del alcance no tiene geometría a la fecha: hay que georreferenciarlo o calibrar su eje. */
export type MotivoSinGeometria = "sin-eje" | "sin-calibrar" | "km-fuera-del-eje";

export type SistemaDeLaCapa =
  | { nombre: "wgs84"; epsg: number }
  | { nombre: "posgar07"; epsg: number; faja: FajaPosgar07 };

/** La capa geográfica de la concesión a una fecha, en GeoJSON, con los tramos del alcance que no tienen geometría. */
export type CapaDeLaConcesion = {
  type: "FeatureCollection";
  fecha: FechaCivil;
  sistema: SistemaDeLaCapa;
  features: {
    type: "Feature";
    /** En el sentido de `kmDesde` a `kmHasta`; en WGS 84 `[lon, lat]`, en POSGAR 07 `[x, y]` en metros. */
    geometry: { type: "LineString"; coordinates: [number, number][] };
    properties: TramoDeLaCapa & { longitudM: number };
  }[];
  sinGeometria: (TramoDeLaCapa & { motivo: MotivoSinGeometria })[];
};

/** Los errores de `plataforma/red` que dicen que el tramo no se puede ubicar sobre el eje, y el motivo de cada uno. */
const MOTIVOS: Record<string, MotivoSinGeometria> = {
  "ramal-sin-calibrar": "sin-calibrar",
  // Puntos fijos que no avanzan en el mismo sentido sobre el eje: la calibración está mal y hay que revisarla.
  "calibracion-invalida": "sin-calibrar",
  "km-fuera-del-ramal": "km-fuera-del-eje",
};

function motivoDe(error: unknown): MotivoSinGeometria {
  if (error instanceof ErrorDeDominio && MOTIVOS[error.codigo]) return MOTIVOS[error.codigo] as MotivoSinGeometria;
  throw error;
}

/**
 * Capa geográfica de la concesión a `fecha` (circular 5, C62; PBCG 2.1.1.85 a 2.1.1.87): un `Feature` por cada tramo
 * del alcance vigente ese día (REQ-RED-001), con la geometría del eje entre sus km, y la lista de los tramos que no
 * la tienen (sin eje, sin calibrar o con km fuera del eje). En WGS 84 por omisión o en POSGAR 07: en la faja pedida o,
 * si no se pide, en la que corresponde al centro de la capa (toda la capa en una sola faja). Con `ramales`, solo los
 * tramos de esos ramales (el alcance del usuario, en las lecturas HTTP). Rechaza una fecha (`ubicacion-invalida`) o un
 * sistema inválidos (`sistema-de-coordenadas-invalido`), los dos 400.
 */
export async function capaDeLaConcesion(
  conexion: Conexion,
  consulta: {
    fecha: FechaCivil;
    linea?: string;
    ramales?: ReadonlySet<string>;
    sistema?: SistemaDeCoordenadas;
    faja?: FajaPosgar07;
  },
): Promise<CapaDeLaConcesion> {
  if (!esFechaCivil(consulta?.fecha)) throw fechaInvalida();
  const { fecha } = consulta;
  const pedido = validarSistema(consulta.sistema, consulta.faja);
  const tramos = (await tramosALaFecha(conexion, { fecha })).filter(
    (t) =>
      (consulta.linea === undefined || t.linea === consulta.linea) &&
      (consulta.ramales === undefined || consulta.ramales.has(t.ramal)),
  );
  const situaciones =
    tramos.length === 0 ? [] : await situacionesALaFecha(conexion, { fecha, tramoIds: tramos.map((t) => t.tramoId) });
  const noOperativos = new Set(
    situaciones.filter((s) => SITUACIONES_NO_OPERATIVAS.includes(s.situacion)).map((s) => s.tramoId),
  );

  const features: CapaDeLaConcesion["features"] = [];
  const sinGeometria: CapaDeLaConcesion["sinGeometria"] = [];
  for (const t of tramos) {
    const propiedades: TramoDeLaCapa = {
      tramoId: t.tramoId,
      linea: t.linea,
      ramal: t.ramal,
      kmDesde: t.kmDesde,
      kmHasta: t.kmHasta,
      operativo: !noOperativos.has(t.tramoId),
    };
    let geometria: Awaited<ReturnType<typeof tramoEntre>>;
    try {
      geometria = await tramoEntre(conexion, { ramal: t.ramal, kmDesde: t.kmDesde, kmHasta: t.kmHasta, fecha });
    } catch (error) {
      sinGeometria.push({ ...propiedades, motivo: motivoDe(error) });
      continue;
    }
    if (geometria.geometria === null) {
      sinGeometria.push({ ...propiedades, motivo: "sin-eje" });
      continue;
    }
    features.push({
      type: "Feature",
      geometry: geometria.geometria,
      properties: { ...propiedades, longitudM: geometria.longitudM },
    });
  }

  if (pedido.sistema === "wgs84") {
    return { type: "FeatureCollection", fecha, sistema: { nombre: "wgs84", epsg: EPSG_WGS84 }, features, sinGeometria };
  }
  const faja = pedido.faja ?? fajaDelCentro(features);
  const epsg = epsgPosgar07(faja);
  for (const f of features) f.geometry = await aPosgar07(conexion, f.geometry, epsg);
  return { type: "FeatureCollection", fecha, sistema: { nombre: "posgar07", epsg, faja }, features, sinGeometria };
}

/**
 * Técnico 25.2.14.2: la faja que corresponde es la del meridiano central más cercano; para una capa entera, la del
 * centro de su extensión en longitud. Sin tramos con geometría, la faja 5, la del plano donde se guardan los ejes.
 */
function fajaDelCentro(features: CapaDeLaConcesion["features"]): FajaPosgar07 {
  // Sin `Math.min(...)`: una capa de toda la red tiene más vértices que los argumentos que admite una llamada.
  let oeste = Number.POSITIVE_INFINITY;
  let este = Number.NEGATIVE_INFINITY;
  for (const f of features) {
    for (const [lon] of f.geometry.coordinates) {
      oeste = Math.min(oeste, lon);
      este = Math.max(este, lon);
    }
  }
  if (!Number.isFinite(oeste)) return 5;
  return fajaPosgar07((oeste + este) / 2);
}

async function aPosgar07(
  conexion: Conexion,
  geometria: CapaDeLaConcesion["features"][number]["geometry"],
  epsg: number,
): Promise<CapaDeLaConcesion["features"][number]["geometry"]> {
  const { rows } = await sql<{ geometria: CapaDeLaConcesion["features"][number]["geometry"] }>`
    select public.st_asgeojson(public.st_transform(
             public.st_setsrid(public.st_geomfromgeojson(${JSON.stringify(geometria)}), ${sql.lit(EPSG_WGS84)}),
             ${epsg}::integer))::json as geometria`.execute(conexion);
  return (rows[0] as { geometria: CapaDeLaConcesion["features"][number]["geometry"] }).geometria;
}

/** La posición de una estación del anexo 2 comparada con la que da su km sobre el eje, en metros. */
export type MedicionDeCalibracion = {
  estacionId: string;
  nombre: string;
  linea: string;
  ramal: string;
  km: number;
  /** La posición que imprime el anexo 2, en WGS 84 y en POSGAR 07 con su faja. */
  anexo2: Coordenadas;
  /** La posición que da el km de la estación sobre el eje calibrado vigente a la fecha. */
  sobreElEje: Coordenadas;
  /** Distancia geodésica entre las dos, en metros (al centímetro). */
  distanciaM: number;
};

export type ControlDeCalibracion = {
  fecha: FechaCivil;
  umbralM: number;
  /** Todas las estaciones con coordenadas del anexo 2 que se pudieron medir, por ramal y km. */
  estaciones: MedicionDeCalibracion[];
  /** Las que superan el umbral, de la más lejana a la más cercana: hay que calibrar el eje o revisar el anexo. */
  paraCalibrar: MedicionDeCalibracion[];
  /** Las que tienen coordenadas del anexo 2 pero su km no se puede ubicar sobre el eje a la fecha. */
  sinPosicionSobreElEje: {
    estacionId: string;
    nombre: string;
    linea: string;
    ramal: string;
    km: number;
    motivo: MotivoSinGeometria;
  }[];
};

type FilaDeEstacion = {
  estacion_id: string;
  nombre: string;
  linea: string;
  ramal: string;
  km: number;
  lon: number;
  lat: number;
};

/**
 * Control de calibración del eje contra las estaciones con coordenadas del anexo 2, o con las que las corrigieron
 * (T1-420; REQ-RED-024): para cada una, con su posición y su km de `fecha`, la distancia entre esa posición y la que da su
 * km sobre el eje; las que superan
 * `umbralM` (metros) salen para calibrar. Contrato 5.2.7: nada se corrige solo. Rechaza un umbral inválido
 * (`umbral-invalido`) y una fecha inválida (`ubicacion-invalida`), los dos 400.
 */
export async function calibracionContraEstaciones(
  conexion: Conexion,
  consulta: { fecha: FechaCivil; umbralM: number; linea?: string; ramal?: string },
): Promise<ControlDeCalibracion> {
  if (!esFechaCivil(consulta?.fecha)) throw fechaInvalida();
  const umbralM = validarUmbralDeCalibracion(consulta.umbralM);
  const { fecha } = consulta;
  const condiciones: RawBuilder<boolean>[] = [vigenteEn("k", fecha), noDadoDeBaja("estacion", sql`e.id`)];
  if (consulta.linea !== undefined) condiciones.push(sql<boolean>`r.linea = ${consulta.linea}`);
  if (consulta.ramal !== undefined) condiciones.push(sql<boolean>`k.ramal = ${consulta.ramal}`);
  const { rows } = await sql<FilaDeEstacion>`
    select e.id::text as estacion_id, e.nombre, r.linea, k.ramal, k.km::float8 as km,
           c.longitud::float8 as lon, c.latitud::float8 as lat
      from red.km_de_estaciones k
      join red.estaciones e on e.id = k.estacion
      join red.ramales r on r.id = k.ramal
      join lateral ${posicionALaFecha(sql`e.id`, fecha)} c on true
     where ${sql.join(condiciones, sql` and `)}
     order by k.ramal, k.km, e.id`.execute(conexion);

  const estaciones: MedicionDeCalibracion[] = [];
  const sinPosicionSobreElEje: ControlDeCalibracion["sinPosicionSobreElEje"] = [];
  for (const f of rows) {
    const estacion = { estacionId: f.estacion_id, nombre: f.nombre, linea: f.linea, ramal: f.ramal, km: f.km };
    let sobreElEje: Awaited<ReturnType<typeof kmACoordenada>>;
    try {
      sobreElEje = await kmACoordenada(conexion, { ramal: f.ramal, km: f.km, fecha });
    } catch (error) {
      sinPosicionSobreElEje.push({ ...estacion, motivo: motivoDe(error) });
      continue;
    }
    if (sobreElEje.sinEje) {
      sinPosicionSobreElEje.push({ ...estacion, motivo: "sin-eje" });
      continue;
    }
    const medida = await medir(conexion, { lon: f.lon, lat: f.lat }, sobreElEje.wgs84);
    estaciones.push({
      ...estacion,
      anexo2: medida.anexo2,
      sobreElEje: { wgs84: sobreElEje.wgs84, posgar07: sobreElEje.posgar07 },
      distanciaM: medida.distanciaM,
    });
  }
  return {
    fecha,
    umbralM,
    estaciones,
    paraCalibrar: estacionesParaCalibrar(estaciones, umbralM),
    sinPosicionSobreElEje,
  };
}

/** La posición del anexo 2 en POSGAR 07 (en su faja, `red.faja_posgar07`) y su distancia geodésica al punto del eje. */
async function medir(
  conexion: Conexion,
  anexo2: { lon: number; lat: number },
  enEje: { lon: number; lat: number },
): Promise<{ anexo2: Coordenadas; distanciaM: number }> {
  const { rows } = await sql<{ faja: FajaPosgar07; x: number; y: number; distancia: number }>`
    select f.faja, public.st_x(k.gk) as x, public.st_y(k.gk) as y,
           public.st_distance(p.a::public.geography,
             public.st_setsrid(public.st_makepoint(${enEje.lon}::float8, ${enEje.lat}::float8), ${sql.lit(EPSG_WGS84)})
               ::public.geography) as distancia
      from (select public.st_setsrid(public.st_makepoint(${anexo2.lon}::float8, ${anexo2.lat}::float8),
                     ${sql.lit(EPSG_WGS84)}) as a) as p
      cross join lateral (select red.faja_posgar07(${anexo2.lon}::float8) as faja) as f
      cross join lateral (select public.st_transform(p.a, 5342 + f.faja) as gk) as k`.execute(conexion);
  const fila = rows[0] as { faja: FajaPosgar07; x: number; y: number; distancia: number };
  return {
    anexo2: { wgs84: anexo2, posgar07: { x: fila.x, y: fila.y, faja: fila.faja, epsg: epsgPosgar07(fila.faja) } },
    distanciaM: Math.round(fila.distancia * 100) / 100,
  };
}
