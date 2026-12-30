// Lecturas de la red para las rutas HTTP, con el alcance del usuario (ADR 0004; contrato 7.2.10.2). Solo leen: reciben
// el ejecutor y la fecha explícita (ADR 0009 §2, sin «ahora» implícito) y nunca devuelven el autor de un cambio, que es
// un dato personal. La red no es de una empresa: son datos maestros de la concesión, no reservados (ADR 0009 §2), así
// que la dimensión empresa del alcance no la restringe; la línea y el ramal sí, en la consulta (`condicionDeAlcance`,
// con la semántica de `filtroDeAlcance` de @crm/identidad). Lo que está fuera del alcance responde 404, como `exigir`:
// no se confirma que exista.
import { condicionDeAlcance, sql } from "@crm/db";
import { type Alcance, dentroDeAlcance, filtroDeAlcance, SIN_RESTRICCION, type Usuario } from "@crm/identidad";
import { ErrorDeDominio, noEncontrado, prohibido } from "@crm/nucleo";
import { type Coordenada, ubicacionInvalida } from "@crm/red";
import type {
  CambioConVigencia,
  Conexion,
  ConsultaDeFicha,
  FichaDeUbicacion,
  ObraDeArteParaRelevar,
  PasoANivelSinDato,
  SituacionDeLaFicha,
  VersionDeTramo,
} from "../contratos.ts";
import type { SuperestructuraSinDatoPorLinea } from "../dominio/activosLineales.ts";
import type { Capa, HuecosDeCapaPorLinea } from "../dominio/capas.ts";
import type { FueraDeTramo } from "../dominio/fueraDeTramo.ts";
import { loAdmiteLaBase } from "../dominio/inventarioDeInicio.ts";
import type { HuecoDeJurisdiccion } from "../dominio/jurisdiccion.ts";
import { diaDeLectura } from "../dominio/numeraciones.ts";
import { esFechaCivil, type FechaCivil } from "../dominio/vigencia.ts";
import type { KmSinZonaPorLinea } from "../dominio/zonas.ts";
import { superestructuraSinDato } from "./activosLineales.ts";
import { huecosDeCapasALaFecha, numeracionesDelRamal, segmentosDeCapaALaFecha } from "./capas.ts";
import {
  type CapaDeLaConcesion,
  type ControlDeCalibracion,
  calibracionContraEstaciones,
  capaDeLaConcesion,
} from "./eje.ts";
import { fueraDeTramoALaFecha } from "./fueraDeTramo.ts";
import { huecosDeJurisdiccion } from "./jurisdicciones.ts";
import { numeracionDeCadaRamal, numeracionDelRamal } from "./numeracionLeida.ts";
import { obrasDeArteParaRelevar } from "./obrasDeArte.ts";
import { pasosANivelSinDato } from "./pasosANivel.ts";
import { taparFundamentosDelRtv, vistaDelRtv } from "./quienVeAlRtv.ts";
import { leerVersiones, tramosALaFecha, versionesDelTramo } from "./redALaFecha.ts";
import { situacionesALaFecha } from "./situacion.ts";
import { type SegmentoPublico, segmentoSinAutor } from "./versionesDeSegmento.ts";
import { kmSinZonaALaFecha } from "./zonas.ts";

/** El alcance con que se lee la red: el del usuario para leer, sin la dimensión empresa. Sin rol que lea, 403. */
export function alcanceDeLaRed(usuario: Usuario): Alcance {
  const alcance = filtroDeAlcance(usuario, "leer");
  if (!alcance) throw prohibido();
  // Un alcance sin ninguna empresa no ve nada (se niega, nunca se abre): tampoco la red.
  if (alcance.empresas !== SIN_RESTRICCION && alcance.empresas.length === 0) {
    return { empresas: SIN_RESTRICCION, lineas: [], ramales: [] };
  }
  return { ...alcance, empresas: SIN_RESTRICCION };
}

/** La línea y el ramal están dentro del alcance de lectura del usuario (para un recurso ya leído). */
function cubre(usuario: Usuario, recurso: { linea: string; ramal?: string }): boolean {
  return dentroDeAlcance(
    { ...usuario, alcance: alcanceDeLaRed(usuario) },
    { tipo: "red", empresa: "", linea: recurso.linea, ramal: recurso.ramal },
  );
}

const fechaInvalida = () =>
  ubicacionInvalida("La fecha va como AAAA-MM-DD", [{ campo: "fecha", mensaje: "La fecha va como AAAA-MM-DD" }]);

function exigirFecha(fecha: unknown): asserts fecha is FechaCivil {
  if (!esFechaCivil(fecha)) throw fechaInvalida();
}

const cursorInvalido = () =>
  new ErrorDeDominio({
    codigo: "cursor-invalido",
    titulo: "Cursor inválido",
    estado: 400,
    detalle: "El cursor no es uno que haya devuelto este listado",
    errores: [{ campo: "cursor", mensaje: "Usá el valor de `siguiente` de la página anterior" }],
  });

export const aCursor = (valor: unknown[]) => Buffer.from(JSON.stringify(valor)).toString("base64url");

function deCursor(cursor: string): unknown[] {
  try {
    const valor = JSON.parse(Buffer.from(cursor, "base64url").toString("utf8"));
    if (Array.isArray(valor)) return valor;
  } catch {
    // Cae al error de abajo: un cursor que no se lee es un cursor inválido.
  }
  throw cursorInvalido();
}

/** El id que lleva el cursor de un listado ordenado por id. */
export function idDelCursor(cursor: string): string {
  const [id] = deCursor(cursor);
  if (typeof id !== "string" || !/^\d{1,18}$/.test(id)) throw cursorInvalido();
  return id;
}

/** Límite de un listado paginado: 100 por omisión, hasta 500. */
export const limiteDeListado = (limite: number | undefined) => Math.min(Math.max(Math.trunc(limite ?? 100), 1), 500);

// ---------------------------------------------------------------------------------------------------------------
// Ramales por línea

export type RamalesPorLinea = {
  lineas: { codigo: string; nombre: string; ramales: { id: string; nombre: string }[] }[];
};

/**
 * Los ramales de `plataforma/red` agrupados por línea, solo los que el usuario puede ver (la línea y el ramal de su
 * alcance, filtrados en SQL). Una línea sin ningún ramal visible no aparece. Es lo que pide el selector de alcance de
 * la web (T0-33). Sin paginar: la red tiene tres líneas y unas decenas de ramales por línea.
 */
export async function ramalesPorLinea(conexion: Conexion, usuario: Usuario): Promise<RamalesPorLinea> {
  const condicion = condicionDeAlcance(alcanceDeLaRed(usuario), { linea: "linea", ramal: "id" });
  const { rows } = await sql<{ linea: string; linea_nombre: string; ramal: string; ramal_nombre: string }>`
    select l.codigo as linea, l.nombre as linea_nombre, r.id as ramal, r.nombre as ramal_nombre
      from red.ramales r
      join red.lineas l on l.codigo = r.linea
     where ${condicion.enAlias("r")}
     order by l.codigo, r.nombre, r.id`.execute(conexion);
  const lineas: RamalesPorLinea["lineas"] = [];
  for (const fila of rows) {
    let linea = lineas.at(-1);
    if (linea?.codigo !== fila.linea) {
      linea = { codigo: fila.linea, nombre: fila.linea_nombre, ramales: [] };
      lineas.push(linea);
    }
    linea.ramales.push({ id: fila.ramal, nombre: fila.ramal_nombre });
  }
  return { lineas };
}

/** Los ramales visibles para el usuario, con su línea (de una línea, si se pide). */
async function ramalesVisibles(conexion: Conexion, usuario: Usuario, linea?: string): Promise<Map<string, string>> {
  const { lineas } = await ramalesPorLinea(conexion, usuario);
  return new Map(
    lineas
      .filter((l) => linea === undefined || l.codigo === linea)
      .flatMap((l) => l.ramales.map((r) => [r.id, l.codigo])),
  );
}

/** El ramal existe y está en el alcance del usuario; si no, 404 (no se confirma que exista en otro ramal o línea). */
async function exigirRamal(conexion: Conexion, usuario: Usuario, ramal: string): Promise<{ linea: string }> {
  const { rows } = await sql<{ linea: string }>`select linea from red.ramales where id = ${ramal}`.execute(conexion);
  const fila = rows[0];
  if (!fila || !cubre(usuario, { linea: fila.linea, ramal })) throw noEncontrado("Ramal", ramal);
  return fila;
}

/** Para una lectura de un ramal a una fecha: la fecha existe (400), el rol lee (403) y el ramal está a la vista (404). */
export async function exigirRamalALaVista(
  conexion: Conexion,
  usuario: Usuario,
  { fecha, ramal }: { fecha: FechaCivil; ramal: string },
): Promise<void> {
  exigirFecha(fecha);
  alcanceDeLaRed(usuario);
  await exigirRamal(conexion, usuario, ramal);
}

/** La línea está en el alcance del usuario; si no, 404. */
export function exigirLinea(usuario: Usuario, linea: string): void {
  const { lineas } = alcanceDeLaRed(usuario);
  if (lineas !== SIN_RESTRICCION && !lineas.includes(linea)) throw noEncontrado("Línea", linea);
}

// ---------------------------------------------------------------------------------------------------------------
// Tramos

/** El cambio de una versión sin su autor (dato personal). */
export type CambioPublico = Omit<CambioConVigencia, "autor">;

/** Una versión de un tramo como sale por HTTP: sin el autor del cambio que la creó. */
export type TramoPublico = Omit<VersionDeTramo, "cambio"> & { cambio: CambioPublico | null };

function sinAutor(version: VersionDeTramo): TramoPublico {
  if (!version.cambio) return { ...version, cambio: null };
  const { autor: _autor, ...cambio } = version.cambio;
  return { ...version, cambio };
}

export type FiltroDeTramos = { fecha: FechaCivil; linea?: string; ramal?: string; limite?: number; cursor?: string };

export type PaginaDeTramos = { fecha: FechaCivil; tramos: TramoPublico[]; siguiente: string | null };

/**
 * Los tramos concesionados que regían en `fecha` (REQ-RED-001 y REQ-RED-033), de una línea o un ramal o de todo lo que
 * el usuario ve, con el alcance en la consulta. Ordenados por ramal y km y paginados con cursor sobre ese orden.
 */
export async function tramosDelUsuario(
  conexion: Conexion,
  usuario: Usuario,
  filtro: FiltroDeTramos,
): Promise<PaginaDeTramos> {
  exigirFecha(filtro?.fecha);
  const alcance = alcanceDeLaRed(usuario);
  if (filtro.linea !== undefined) exigirLinea(usuario, filtro.linea);
  if (filtro.ramal !== undefined) await exigirRamal(conexion, usuario, filtro.ramal);
  const limite = limiteDeListado(filtro.limite);
  const condiciones = [
    sql<boolean>`daterange(t.vigente_desde, t.vigente_hasta) @> ${filtro.fecha}::date`,
    condicionDeAlcance(alcance, { linea: "linea", ramal: "ramal" }).enAlias("t"),
  ];
  if (filtro.linea !== undefined) condiciones.push(sql<boolean>`t.linea = ${filtro.linea}`);
  if (filtro.ramal !== undefined) condiciones.push(sql<boolean>`t.ramal = ${filtro.ramal}`);
  if (filtro.cursor !== undefined) {
    const [ramal, km, vigenteDesde, id] = deCursor(filtro.cursor);
    if (
      typeof ramal !== "string" ||
      !loAdmiteLaBase(ramal) ||
      typeof km !== "string" ||
      !/^-?\d{1,6}(\.\d{1,3})?$/.test(km) ||
      !esFechaCivil(vigenteDesde) ||
      typeof id !== "string" ||
      !/^\d{1,18}$/.test(id)
    ) {
      throw cursorInvalido();
    }
    condiciones.push(
      sql<boolean>`(t.ramal, least(t.km_desde, t.km_hasta), t.vigente_desde, t.id) >
                   (${ramal}, ${km}::numeric, ${vigenteDesde}::date, ${id}::bigint)`,
    );
  }
  const versiones = await leerVersiones(conexion, sql<boolean>`${sql.join(condiciones, sql` and `)}`, {
    limite: limite + 1,
  });
  const pagina = versiones.slice(0, limite);
  const ultima = pagina.at(-1);
  const siguiente =
    versiones.length > limite && ultima
      ? aCursor([ultima.ramal, String(Math.min(ultima.kmDesde, ultima.kmHasta)), ultima.vigenteDesde, ultima.versionId])
      : null;
  return { fecha: filtro.fecha, tramos: pagina.map(sinAutor), siguiente };
}

/** Una versión con la numeración de sus km: la de hoy si rige y, si no, la de sus últimos días o la de su comienzo. */
export type VersionDeTramoLeida = TramoPublico & { numeracion: string };

/** Todas las versiones de un tramo (REQ-RED-003 y REQ-RED-033), si es de una línea y un ramal que el usuario ve. */
export async function versionesDelTramoDelUsuario(
  conexion: Conexion,
  usuario: Usuario,
  tramoId: string,
  hoy: FechaCivil,
): Promise<{ tramoId: string; versiones: VersionDeTramoLeida[] }> {
  const numeracionDe = await numeracionDeCadaRamal(conexion);
  const versiones = await versionesDelTramo(conexion, { tramoId });
  const primera = versiones[0];
  if (!primera || !cubre(usuario, primera)) throw noEncontrado("Tramo", tramoId);
  const n = await numeracionesDelRamal(conexion, primera.ramal);
  const leida = (v: VersionDeTramo) => ({ ...sinAutor(v), numeracion: numeracionDe(v.ramal, diaDeLectura(n, v, hoy)) });
  return { tramoId, versiones: versiones.map(leida) };
}

// ---------------------------------------------------------------------------------------------------------------
// Situación de los tramos de un ramal

export type ConsultaDeSituaciones = { fecha: FechaCivil; ramal: string };

export type SituacionesDelRamal = { fecha: FechaCivil; ramal: string; situaciones: SituacionDeLaFicha[] };

/**
 * La situación que regía en `fecha` de cada tramo concesionado del ramal (REQ-RED-005: a una fecha pasada, la que
 * regía ese día), en un solo pedido y en el orden de los tramos por km: es lo que pinta la tira del ramal. Un tramo sin
 * situación cargada no aparece. Sin el cambio que la creó, que trae su autor (dato personal). Un ramal fuera del
 * alcance responde 404.
 */
export async function situacionesDelUsuario(
  conexion: Conexion,
  usuario: Usuario,
  consulta: ConsultaDeSituaciones,
): Promise<SituacionesDelRamal> {
  exigirFecha(consulta?.fecha);
  alcanceDeLaRed(usuario);
  const { fecha, ramal } = consulta;
  await exigirRamal(conexion, usuario, ramal);
  const tramos = await tramosALaFecha(conexion, { fecha, ramal });
  const situaciones =
    tramos.length === 0 ? [] : await situacionesALaFecha(conexion, { fecha, tramoIds: tramos.map((t) => t.tramoId) });
  const porTramo = new Map(situaciones.map(({ cambio: _cambio, ...situacion }) => [situacion.tramoId, situacion]));
  return {
    fecha,
    ramal,
    situaciones: tramos.flatMap((t) => porTramo.get(t.tramoId) ?? []),
  };
}

// ---------------------------------------------------------------------------------------------------------------
// Segmentos de las capas de la vía de un ramal

export type ConsultaDeSegmentos = { fecha: FechaCivil; ramal: string; capa?: Capa };

export type SegmentosDelRamal = { fecha: FechaCivil; ramal: string; numeracion: string; segmentos: SegmentoPublico[] };

/**
 * Los segmentos de las capas de la vía de un ramal que regían en `fecha` (REQ-RED-008 y REQ-RED-033), con su versión, que
 * es lo que pide una corrección, la numeración de los km a esa fecha y sin el autor del cambio. El fundamento de una
 * decisión del RTV sale solo para quien lo ve (`quienVeAlRtv.ts`). Un ramal fuera del alcance responde 404.
 */
export async function segmentosDelUsuario(
  conexion: Conexion,
  usuario: Usuario,
  { fecha, ramal, capa }: ConsultaDeSegmentos,
  { empresaConcesionaria, hoy }: { empresaConcesionaria: string; hoy: FechaCivil },
): Promise<SegmentosDelRamal> {
  exigirFecha(fecha);
  alcanceDeLaRed(usuario);
  await exigirRamal(conexion, usuario, ramal);
  const numeracion = await numeracionDelRamal(conexion, ramal, fecha);
  const segmentos = await segmentosDeCapaALaFecha(conexion, { fecha, ramal, ...(capa === undefined ? {} : { capa }) });
  const ver = await vistaDelRtv(conexion, usuario, { ramal, hoy, empresaConcesionaria });
  const vistos = await taparFundamentosDelRtv(conexion, ver, segmentos.map(segmentoSinAutor));
  return { fecha, ramal, numeracion, segmentos: vistos };
}

// ---------------------------------------------------------------------------------------------------------------
// Ficha de una ubicación

export type ConsultaDeFichaHttp = {
  fecha: FechaCivil;
  distanciaKm: number;
  ramal?: string;
  km?: number;
  lon?: number;
  lat?: number;
  x?: number;
  y?: number;
  tomaDePosesion?: FechaCivil;
};

/** La consulta de la ficha a partir de los parámetros: ramal y km, o una coordenada WGS 84 (lon, lat) o POSGAR 07 (x, y). */
function consultaDeFicha(consulta: ConsultaDeFichaHttp): ConsultaDeFicha {
  const { fecha, distanciaKm, tomaDePosesion, ramal } = consulta;
  const comunes = { fecha, distanciaKm, ...(tomaDePosesion === undefined ? {} : { tomaDePosesion }) };
  const wgs84 = consulta.lon !== undefined || consulta.lat !== undefined;
  const posgar07 = consulta.x !== undefined || consulta.y !== undefined;
  const incompleta = (campos: string[]) =>
    ubicacionInvalida(
      "La coordenada va completa: lon y lat (WGS 84) o x e y (POSGAR 07)",
      campos.map((campo) => ({ campo, mensaje: "Indicá la coordenada completa" })),
    );
  if (wgs84 && posgar07) throw incompleta(["lon", "x"]);
  let coordenada: Coordenada | undefined;
  if (wgs84) {
    if (consulta.lon === undefined || consulta.lat === undefined) throw incompleta(["lon", "lat"]);
    coordenada = { wgs84: { lon: consulta.lon, lat: consulta.lat } };
  } else if (posgar07) {
    if (consulta.x === undefined || consulta.y === undefined) throw incompleta(["x", "y"]);
    coordenada = { posgar07: { x: consulta.x, y: consulta.y } };
  }
  if (coordenada) {
    if (consulta.km !== undefined) {
      throw ubicacionInvalida("La ubicación va por ramal y km o por coordenada, no las dos", [
        { campo: "km", mensaje: "Con una coordenada no va el km" },
      ]);
    }
    return { ...comunes, coordenada, ...(ramal === undefined ? {} : { ramal }) };
  }
  return { ...comunes, ramal: ramal as string, km: consulta.km as number };
}

/**
 * La ficha de una ubicación a la fecha (REQ-RED-035 y REQ-RED-033) por ramal y km o por coordenada, con el puerto del
 * módulo (`ficha` de `crearConsultasDeRed`). El ramal pedido se controla antes de leer; el que sale de proyectar una
 * coordenada sin ramal, después: fuera del alcance, 404.
 */
export async function fichaDelUsuario(
  conexion: Conexion,
  usuario: Usuario,
  consulta: ConsultaDeFichaHttp,
  ficha: (conexion: Conexion, consulta: ConsultaDeFicha) => Promise<FichaDeUbicacion>,
): Promise<FichaDeUbicacion & { numeracion: string }> {
  exigirFecha(consulta?.fecha);
  alcanceDeLaRed(usuario);
  const pedida = consultaDeFicha(consulta);
  if (typeof pedida.ramal === "string" && pedida.ramal !== "") await exigirRamal(conexion, usuario, pedida.ramal);
  const numeracionDe = await numeracionDeCadaRamal(conexion);
  const resultado = await ficha(conexion, pedida);
  if (pedida.ramal === undefined) await exigirRamal(conexion, usuario, resultado.ramal);
  return { ...resultado, numeracion: numeracionDe(resultado.ramal, consulta.fecha) };
}

// ---------------------------------------------------------------------------------------------------------------
// Capa geográfica

export type ConsultaDeCapa = { fecha: FechaCivil; linea?: string };

/**
 * La capa de la concesión a la fecha en WGS 84 (REQ-RED-024; circular 5, C62), solo con los tramos de los ramales que
 * el usuario ve: un `Feature` por tramo con geometría, con su estado operativo (REQ-RED-005), y los tramos sin eje,
 * sin calibrar o fuera del eje aparte. Una línea ajena responde 404.
 */
export async function capaDelUsuario(
  conexion: Conexion,
  usuario: Usuario,
  consulta: ConsultaDeCapa,
): Promise<CapaDeLaConcesion> {
  exigirFecha(consulta?.fecha);
  if (consulta.linea !== undefined) exigirLinea(usuario, consulta.linea);
  const ramales = new Set((await ramalesVisibles(conexion, usuario, consulta.linea)).keys());
  return capaDeLaConcesion(conexion, {
    fecha: consulta.fecha,
    ramales,
    ...(consulta.linea === undefined ? {} : { linea: consulta.linea }),
  });
}

// ---------------------------------------------------------------------------------------------------------------
// Informe de carga

export type ListadoImportado =
  | "ramales"
  | "anexo-iii"
  | "activos-lineales"
  | "anexo-2"
  | "pasos-a-nivel"
  | "obras-de-arte";

export type ResumenDeImportacion = {
  importacionId: string;
  linea: string;
  listado: ListadoImportado;
  archivo: string;
  /** SHA-256 del archivo. */
  huella: string;
  vigenteDesde: FechaCivil;
  registradoEn: string;
  /** Leídas, cargadas, observadas y rechazadas (y lo que sume cada listado). */
  filas: Record<string, number>;
};

/** Una importación con su informe completo (REQ-RED-004): las filas rechazadas y observadas, y lo que agregue el listado. */
export type ImportacionConInforme = ResumenDeImportacion & { informe: Record<string, unknown> };

type FilaDeImportacion = {
  id: string;
  linea: string;
  listado: ListadoImportado;
  archivo: string;
  huella: string;
  vigente_desde: string;
  registrado_en: Date;
  informe: Record<string, unknown>;
};

function aResumen(
  f: Omit<FilaDeImportacion, "informe"> & { filas: Record<string, number> | null },
): ResumenDeImportacion {
  return {
    importacionId: f.id,
    linea: f.linea,
    listado: f.listado,
    archivo: f.archivo,
    huella: f.huella,
    vigenteDesde: f.vigente_desde,
    registradoEn: f.registrado_en.toISOString(),
    filas: f.filas ?? {},
  };
}

export type FiltroDeImportaciones = { linea?: string; listado?: ListadoImportado; limite?: number; cursor?: string };

/**
 * Las importaciones de los listados del pliego con el resumen de su informe de carga (REQ-RED-004), de la más nueva a
 * la más vieja, paginadas por id. Un informe es de una línea entera: lo ve quien tiene la línea en su alcance sin
 * restricción de ramal (en la consulta, como `filtroDeAlcance`: la tabla no tiene ramal). Sin el actor (dato personal).
 */
export async function importacionesDelUsuario(
  conexion: Conexion,
  usuario: Usuario,
  filtro: FiltroDeImportaciones = {},
): Promise<{ importaciones: ResumenDeImportacion[]; siguiente: string | null }> {
  const condicion = condicionDeAlcance(alcanceDeLaRed(usuario), { linea: "linea" });
  if (filtro.linea !== undefined) exigirLinea(usuario, filtro.linea);
  const limite = limiteDeListado(filtro.limite);
  let desde = sql<boolean>`true`;
  if (filtro.cursor !== undefined) desde = sql<boolean>`i.id < ${idDelCursor(filtro.cursor)}::bigint`;
  const { rows } = await sql<Omit<FilaDeImportacion, "informe"> & { filas: Record<string, number> | null }>`
    select i.id::text as id, i.linea, i.listado, i.archivo, i.huella, i.vigente_desde::text as vigente_desde,
           i.registrado_en, i.informe->'filas' as filas
      from red_ferroviaria.importaciones i
     where ${condicion.enAlias("i")} and ${desde}
       and ${filtro.linea === undefined ? sql`true` : sql`i.linea = ${filtro.linea}`}
       and ${filtro.listado === undefined ? sql`true` : sql`i.listado = ${filtro.listado}`}
     order by i.id desc
     limit ${limite + 1}`.execute(conexion);
  const pagina = rows.slice(0, limite).map(aResumen);
  const ultima = pagina.at(-1);
  return { importaciones: pagina, siguiente: rows.length > limite && ultima ? aCursor([ultima.importacionId]) : null };
}

/** Una importación con su informe completo, si su línea está en el alcance del usuario (sin restricción de ramal). */
export async function importacionDelUsuario(
  conexion: Conexion,
  usuario: Usuario,
  importacionId: string,
): Promise<ImportacionConInforme> {
  const condicion = condicionDeAlcance(alcanceDeLaRed(usuario), { linea: "linea" });
  if (!/^\d{1,18}$/.test(importacionId)) throw noEncontrado("Importación", importacionId);
  const { rows } = await sql<FilaDeImportacion>`
    select i.id::text as id, i.linea, i.listado, i.archivo, i.huella, i.vigente_desde::text as vigente_desde,
           i.registrado_en, i.informe
      from red_ferroviaria.importaciones i
     where i.id = ${importacionId}::bigint and ${condicion.enAlias("i")}`.execute(conexion);
  const fila = rows[0];
  if (!fila) throw noEncontrado("Importación", importacionId);
  const filas = (fila.informe.filas ?? {}) as Record<string, number>;
  return { ...aResumen({ ...fila, filas }), informe: fila.informe };
}

// ---------------------------------------------------------------------------------------------------------------
// Listados para relevar

/** Total de km de una lista de tramos sin dato, en milésimas exactas (los km van a la milésima). */
const totalKm = (items: readonly { longitud: number }[]) =>
  items.reduce((suma, i) => suma + Math.round(i.longitud * 1000), 0) / 1000;

/**
 * Deja de cada línea visible solo lo de los ramales visibles. Si algo se quitó, el total de km se recalcula con lo que
 * queda: el usuario no ve los km de ramales ajenos.
 */
function porLinea<L extends { linea: string; km: number }, I extends { ramal: string; longitud: number }>(
  grupos: readonly L[],
  visibles: Map<string, string>,
  items: (grupo: L) => readonly I[],
  armar: (grupo: L, items: I[], km: number) => L,
): L[] {
  const lineas = new Set(visibles.values());
  return grupos
    .filter((g) => lineas.has(g.linea))
    .map((g) => {
      const todos = items(g);
      const propios = todos.filter((i) => visibles.get(i.ramal) === g.linea);
      return propios.length === todos.length ? g : armar(g, propios, totalKm(propios));
    });
}

export type ConsultaParaRelevar = { fecha: FechaCivil; linea?: string };

export type HuecosParaRelevar = {
  fecha: FechaCivil;
  /** REQ-RED-008: km concesionados sin segmento de cada capa, por capa y línea. */
  capas: HuecosDeCapaPorLinea[];
  /** REQ-RED-020: km concesionados sin jurisdicción cargada. */
  jurisdiccion: HuecoDeJurisdiccion[];
  /** REQ-RED-021: km operativos sin zona de vía, por línea. */
  zonas: KmSinZonaPorLinea[];
};

/** Preparación común de los listados: la fecha, la línea pedida (404 si está fuera) y los ramales visibles. */
async function visiblesParaRelevar(conexion: Conexion, usuario: Usuario, consulta: ConsultaParaRelevar) {
  exigirFecha(consulta?.fecha);
  if (consulta.linea !== undefined) exigirLinea(usuario, consulta.linea);
  return ramalesVisibles(conexion, usuario, consulta.linea);
}

/** Los huecos de la carga a la fecha (capas, jurisdicción y zonas), de los ramales que el usuario ve. */
export async function huecosParaRelevar(
  conexion: Conexion,
  usuario: Usuario,
  consulta: ConsultaParaRelevar,
): Promise<HuecosParaRelevar> {
  const visibles = await visiblesParaRelevar(conexion, usuario, consulta);
  const { fecha, linea } = consulta;
  const [capas, jurisdiccion, zonas] = await Promise.all([
    huecosDeCapasALaFecha(conexion, { fecha, linea }),
    huecosDeJurisdiccion(conexion, { fecha }),
    kmSinZonaALaFecha(conexion, { fecha, linea }),
  ]);
  return {
    fecha,
    capas: porLinea(
      capas,
      visibles,
      (g) => g.huecos,
      (g, huecos, km) => ({ ...g, huecos, km }),
    ),
    jurisdiccion: jurisdiccion.filter((h) => visibles.has(h.ramal)),
    zonas: porLinea(
      zonas,
      visibles,
      (g) => g.huecos,
      (g, huecos, km) => ({ ...g, huecos, km }),
    ),
  };
}

export type SinDatoParaRelevar = {
  fecha: FechaCivil;
  /** REQ-RED-011: km operativos con la superestructura sin dato, por línea. */
  superestructura: SuperestructuraSinDatoPorLinea[];
  /** REQ-RED-013: PaN con algún atributo sin dato. */
  pasosANivel: PasoANivelSinDato[];
  /** REQ-RED-017 y REQ-RED-018: OdA con algún dato o calificación por relevar. */
  obrasDeArte: ObraDeArteParaRelevar[];
};

/** Lo que el pliego dejó sin dato a la fecha (superestructura, PaN y OdA), de los ramales que el usuario ve. */
export async function sinDatoParaRelevar(
  conexion: Conexion,
  usuario: Usuario,
  consulta: ConsultaParaRelevar,
): Promise<SinDatoParaRelevar> {
  const visibles = await visiblesParaRelevar(conexion, usuario, consulta);
  const { fecha, linea } = consulta;
  const [superestructura, pasosANivel, obrasDeArte] = await Promise.all([
    superestructuraSinDato(conexion, { fecha, linea }),
    pasosANivelSinDato(conexion, { fecha, linea }),
    obrasDeArteParaRelevar(conexion, { fecha, linea }),
  ]);
  const propio = (e: { linea: string; ramal: string }) => visibles.get(e.ramal) === e.linea;
  return {
    fecha,
    superestructura: porLinea(
      superestructura,
      visibles,
      (g) => g.segmentos,
      (g, segmentos, km) => ({ ...g, segmentos, km }),
    ),
    pasosANivel: pasosANivel.filter(propio),
    obrasDeArte: obrasDeArte.filter(propio),
  };
}

export type FueraDeTramoParaRelevar = { fecha: FechaCivil; fueraDeTramo: FueraDeTramo[] };

/**
 * Lo que está en km que no son de ningún tramo a la fecha (T1-508), de los ramales que el usuario ve. Con la fecha del Acta
 * de TdP es la misma lista que trae el acta pendiente: se puede mirar antes de prepararla.
 */
export async function fueraDeTramoParaRelevar(
  conexion: Conexion,
  usuario: Usuario,
  consulta: ConsultaParaRelevar,
): Promise<FueraDeTramoParaRelevar> {
  const visibles = await visiblesParaRelevar(conexion, usuario, consulta);
  const { fecha } = consulta;
  const fueraDeTramo: FueraDeTramo[] = [];
  for (const linea of new Set(visibles.values())) {
    fueraDeTramo.push(...(await fueraDeTramoALaFecha(conexion, { fecha, linea })));
  }
  return { fecha, fueraDeTramo: fueraDeTramo.filter((f) => visibles.get(f.ramal) === f.linea) };
}

export type ConsultaDeCalibracion = ConsultaParaRelevar & { umbralM: number; ramal?: string };

/**
 * El control del eje contra las estaciones del anexo 2 a la fecha (REQ-RED-024): las que superan el umbral hay que
 * calibrarlas. Solo las estaciones de los ramales que el usuario ve.
 */
export async function calibracionParaRelevar(
  conexion: Conexion,
  usuario: Usuario,
  consulta: ConsultaDeCalibracion,
): Promise<ControlDeCalibracion> {
  const visibles = await visiblesParaRelevar(conexion, usuario, consulta);
  if (consulta.ramal !== undefined) await exigirRamal(conexion, usuario, consulta.ramal);
  const control = await calibracionContraEstaciones(conexion, {
    fecha: consulta.fecha,
    umbralM: consulta.umbralM,
    ...(consulta.linea === undefined ? {} : { linea: consulta.linea }),
    ...(consulta.ramal === undefined ? {} : { ramal: consulta.ramal }),
  });
  const propio = (e: { linea: string; ramal: string }) => visibles.get(e.ramal) === e.linea;
  return {
    ...control,
    estaciones: control.estaciones.filter(propio),
    paraCalibrar: control.paraCalibrar.filter(propio),
    sinPosicionSobreElEje: control.sinPosicionSobreElEje.filter(propio),
  };
}
