// Consultas de las pantallas de bienes sobre `pedir` de @crm/ui (ADR 0010): el inventario a una fecha, el relevamiento
// del informe conjunto y la capa geográfica. La API autoriza cada pedido con el token (`filtroDeAlcance`); la línea y el
// ramal que mandan las pantallas son solo el filtro de la vista que eligió el usuario.
import { ErrorDeApi, type Pedir, pedir } from "@crm/ui";
import {
  type BienDelInventario,
  consultaDe,
  type ItemDeLaCapa,
  type ItemDelRelevamiento,
  type Pagina,
} from "./modelo.ts";

const BASE = "/api/bienes";

/** Lo que se dice cuando la API no responde lo esperado, según el estado. */
export function mensajeDeError(estado: number, detalle?: string): string {
  if (estado === 401) return "Tu sesión venció. Volvé a ingresar para seguir.";
  if (estado === 403) return "Tu rol no permite ver estos datos.";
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

export type FiltroDelInventario = {
  fecha?: string;
  linea?: string | null;
  ramal?: string | null;
  clase?: string;
  tipo?: string;
};

/** Una página del inventario vigente o a una fecha (REQ-BIE-001), filtrada por el alcance en la API. */
export async function obtenerInventario(
  filtro: FiltroDelInventario,
  despuesDe: string | null,
  senal?: AbortSignal,
  cliente: Pedir = pedir,
): Promise<Pagina<BienDelInventario>> {
  const ruta = `${BASE}/inventario${consultaDe({ ...filtro, despuesDe })}`;
  const cuerpo = await leer<{ bienes: BienDelInventario[]; siguiente: string | null }>(cliente, ruta, senal);
  return { items: cuerpo.bienes, siguiente: cuerpo.siguiente };
}

export type FiltroDelRelevamiento = { linea?: string | null; ramal?: string | null; existencia?: string };

/** Una página del relevamiento de los bienes transferidos (REQ-BIE-003). */
export async function obtenerRelevamiento(
  filtro: FiltroDelRelevamiento,
  despuesDe: string | null,
  senal?: AbortSignal,
  cliente: Pedir = pedir,
): Promise<Pagina<ItemDelRelevamiento>> {
  const ruta = `${BASE}/relevamientos${consultaDe({ ...filtro, despuesDe })}`;
  const cuerpo = await leer<{ bienes: ItemDelRelevamiento[]; siguiente: string | null }>(cliente, ruta, senal);
  return { items: cuerpo.bienes, siguiente: cuerpo.siguiente };
}

export type FiltroDeLaCapa = { fecha?: string; linea?: string | null; ramal?: string | null };

/** Una página de la capa geográfica de bienes (REQ-BIE-008), con la fecha a la que RED dio el estado de los tramos. */
export async function obtenerCapa(
  filtro: FiltroDeLaCapa,
  despuesDe: string | null,
  senal?: AbortSignal,
  cliente: Pedir = pedir,
): Promise<Pagina<ItemDeLaCapa> & { fecha: string }> {
  const ruta = `${BASE}/capa${consultaDe({ ...filtro, despuesDe })}`;
  const cuerpo = await leer<{ fecha: string; bienes: ItemDeLaCapa[]; siguiente: string | null }>(cliente, ruta, senal);
  return { items: cuerpo.bienes, siguiente: cuerpo.siguiente, fecha: cuerpo.fecha };
}
