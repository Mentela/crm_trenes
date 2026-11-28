// Consultas de las pantallas de la red sobre `pedir` de @crm/ui (ADR 0010) y las rutas de T1-15: los ramales que el
// usuario ve, los tramos de un ramal a una fecha y la ficha de una ubicación. La API autoriza cada pedido con el token
// (`filtroDeAlcance`); el ramal que mandan las pantallas es solo lo que eligió el usuario.
import { ErrorDeApi, type Pedir, pedir } from "@crm/ui";
import type { HuecosParaRelevar, ImportacionConInforme, ResumenDeImportacion, SinDatoParaRelevar } from "./carga.ts";
import type { CapaDeLaConcesion } from "./mapa.ts";
import {
  armarTira,
  type ClaveDeSituacion,
  claveDeSituacion,
  consultaDe,
  extensionDe,
  type FichaDeUbicacion,
  kmMedio,
  type RamalesPorLinea,
  type Tira,
  type TramoDeLaRed,
  type UbicacionPedida,
} from "./modelo.ts";

const BASE = "/api/red";

/** Lo que se dice cuando la API no responde lo esperado, según el estado. */
export function mensajeDeError(estado: number, detalle?: string): string {
  if (estado === 401) return "Tu sesión venció. Volvé a ingresar para seguir.";
  if (estado === 403) return "Tu rol no permite ver la red.";
  if (estado === 404) return detalle ?? "No está en la red, o es de un ramal fuera de tu alcance.";
  if (estado === 0 || estado >= 500) return "El servidor no respondió. Probá de nuevo en un momento.";
  return detalle ?? `La API respondió ${estado}.`;
}

async function leer<T>(cliente: Pedir, ruta: string, senal?: AbortSignal): Promise<T> {
  let respuesta: Response;
  try {
    respuesta = await cliente(ruta, { signal: senal ?? null });
  } catch (error) {
    if ((error as { name?: string }).name === "AbortError") throw error;
    throw new ErrorDeApi(0, mensajeDeError(0));
  }
  if (!respuesta.ok) {
    let detalle: string | undefined;
    try {
      const problema = (await respuesta.json()) as { detail?: string; title?: string };
      detalle = problema.detail ?? problema.title;
    } catch {
      // Sin cuerpo problem+json: queda el mensaje por estado.
    }
    throw new ErrorDeApi(respuesta.status, mensajeDeError(respuesta.status, detalle));
  }
  return (await respuesta.json()) as T;
}

/** Los ramales por línea que el usuario puede ver (los filtra la API por su alcance). */
export function obtenerRamales(senal?: AbortSignal, cliente: Pedir = pedir): Promise<RamalesPorLinea> {
  return leer<RamalesPorLinea>(cliente, `${BASE}/ramales`, senal);
}

/** Tramos por página: el máximo que acepta la ruta. Un ramal tiene pocos; igual se siguen los cursores. */
const TRAMOS_POR_PAGINA = 500;

/** Todos los tramos concesionados del ramal que regían en la fecha (REQ-RED-001 y REQ-RED-033). */
export async function obtenerTramos(
  fecha: string,
  ramal: string,
  senal?: AbortSignal,
  cliente: Pedir = pedir,
): Promise<TramoDeLaRed[]> {
  const tramos: TramoDeLaRed[] = [];
  let cursor: string | null = null;
  do {
    const ruta = `${BASE}/tramos${consultaDe({ fecha, ramal, limite: TRAMOS_POR_PAGINA, cursor })}`;
    const pagina: { tramos: TramoDeLaRed[]; siguiente: string | null } = await leer(cliente, ruta, senal);
    tramos.push(...pagina.tramos);
    cursor = pagina.siguiente;
  } while (cursor);
  return tramos;
}

/** La distancia por omisión de lo cercano en la ficha (la de la ruta). */
export const DISTANCIA_DE_LA_FICHA_KM = 1;
/** El máximo que acepta la ruta para buscar lo cercano. */
const DISTANCIA_MAXIMA_KM = 1000;

const sinCercanos = { estaciones: [], pasosANivel: [], obrasDeArte: [] };

/** La ficha de una ubicación a la fecha (REQ-RED-035), con lo que hay a menos de `distanciaKm`. */
export function obtenerFicha(
  ubicacion: UbicacionPedida & { distanciaKm?: number },
  senal?: AbortSignal,
  cliente: Pedir = pedir,
): Promise<FichaDeUbicacion> {
  const { fecha, ramal, km, distanciaKm = DISTANCIA_DE_LA_FICHA_KM } = ubicacion;
  return leer<FichaDeUbicacion>(cliente, `${BASE}/ficha${consultaDe({ fecha, ramal, km, distanciaKm })}`, senal);
}

/**
 * La tira del ramal a la fecha, sobre las rutas de T1-15: los tramos; la ficha del medio del ramal con un radio que lo
 * cubre entero, para las estaciones, los PaN y las OdA; y la ficha del km medio de cada tramo (radio 0), para su
 * situación (REQ-RED-005). Todo en paralelo.
 */
export async function obtenerTira(
  fecha: string,
  ramal: string,
  senal?: AbortSignal,
  cliente: Pedir = pedir,
): Promise<Tira> {
  const tramos = await obtenerTramos(fecha, ramal, senal, cliente);
  const extension = extensionDe(tramos);
  if (!extension) return armarTira({ ramal, tramos, situaciones: {}, cercanos: sinCercanos });
  const centro = kmMedio({ kmDesde: extension.inicio, kmHasta: extension.fin });
  const radio = Math.min(DISTANCIA_MAXIMA_KM, Math.ceil(Math.abs(extension.fin - extension.inicio) * 500) / 1000);
  const [cercanos, ...situaciones] = await Promise.all([
    obtenerFicha({ fecha, ramal, km: centro, distanciaKm: radio }, senal, cliente),
    ...tramos.map((t) => obtenerFicha({ fecha, ramal, km: kmMedio(t), distanciaKm: 0 }, senal, cliente)),
  ]);
  const porTramo: Record<string, ClaveDeSituacion> = {};
  tramos.forEach((t, i) => {
    const ficha = situaciones[i];
    if (ficha) porTramo[t.tramoId] = claveDeSituacion(ficha.situacion);
  });
  return armarTira({ ramal, tramos, situaciones: porTramo, cercanos: cercanos as FichaDeUbicacion });
}

// ---------------------------------------------------------------------------------------------------------------
// Mapa e informe de carga (T1-17)

/** La capa de la concesión a la fecha en WGS 84, de los ramales del alcance (REQ-RED-024); de una línea si se pide. */
export function obtenerCapa(
  fecha: string,
  linea: string | null,
  senal?: AbortSignal,
  cliente: Pedir = pedir,
): Promise<CapaDeLaConcesion> {
  return leer<CapaDeLaConcesion>(cliente, `${BASE}/capa${consultaDe({ fecha, linea })}`, senal);
}

/** Importaciones por página: el listado es corto (seis listados por línea y sus recargas). */
const IMPORTACIONES_POR_PAGINA = 50;

/** Una página de importaciones con el resumen de su informe, de la más nueva a la más vieja (REQ-RED-004). */
export function obtenerImportaciones(
  filtro: { linea: string | null; cursor: string | null },
  senal?: AbortSignal,
  cliente: Pedir = pedir,
): Promise<{ importaciones: ResumenDeImportacion[]; siguiente: string | null }> {
  return leer(cliente, `${BASE}/importaciones${consultaDe({ ...filtro, limite: IMPORTACIONES_POR_PAGINA })}`, senal);
}

/** Una importación con su informe completo (REQ-RED-004). */
export function obtenerImportacion(
  importacionId: string,
  senal?: AbortSignal,
  cliente: Pedir = pedir,
): Promise<ImportacionConInforme> {
  return leer(cliente, `${BASE}/importaciones/${encodeURIComponent(importacionId)}`, senal);
}

/** Los listados para relevar a la fecha: los huecos de la carga y lo que el pliego dejó sin dato, en paralelo. */
export async function obtenerParaRelevar(
  fecha: string,
  linea: string | null,
  senal?: AbortSignal,
  cliente: Pedir = pedir,
): Promise<{ huecos: HuecosParaRelevar; sinDato: SinDatoParaRelevar }> {
  const consulta = consultaDe({ fecha, linea });
  const [huecos, sinDato] = await Promise.all([
    leer<HuecosParaRelevar>(cliente, `${BASE}/relevar/huecos${consulta}`, senal),
    leer<SinDatoParaRelevar>(cliente, `${BASE}/relevar/sin-dato${consulta}`, senal),
  ]);
  return { huecos, sinDato };
}
