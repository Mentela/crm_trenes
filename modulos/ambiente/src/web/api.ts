// Consultas de la app de campo sobre `pedir` de @crm/ui (ADR 0010): lo ya relevado de la línea de base. La API filtra
// por el alcance del token (empresa, línea y ramal: contrato 7.2.10.2, T1-46); la línea y el ramal que manda la
// pantalla son solo el filtro de la vista que eligió el usuario. Las altas no pasan por acá: van por la cola sin
// conexión (`enviarOEncolar`).
import { ErrorDeApi, type Pedir, pedir } from "@crm/ui";
import type { TipoDePasivo } from "../dominio/catalogos.ts";
import { RUTA_DE_PASIVOS, RUTA_DE_PUNTOS } from "./modelo.ts";

export type PuntoRelevado = {
  id: string;
  linea: string;
  ramal: string;
  km: number;
  descripcion: string;
  relevadoEl: string;
  cantidadDeFotos: number;
};

export type PasivoRelevado = {
  id: string;
  linea: string;
  ramal: string;
  kmInicio: number;
  kmFin: number;
  tipo: TipoDePasivo;
  descripcion: string | null;
  extensionEstimadaM: number;
  relevadoEl: string;
  cantidadDeFotos: number;
};

export type Pagina<T> = { items: T[]; siguiente: string | null };

export type FiltroDeLaVista = { linea: string | null; ramal: string | null };

/** Cuántos registros trae la portada: los primeros de la vista; el listado completo es la exportación. */
export const LIMITE_DE_LA_PORTADA = 50;

/** Lo que se dice cuando la API no responde lo esperado, según el estado. */
export function mensajeDeError(estado: number, detalle?: string): string {
  if (estado === 401) return "Tu sesión venció. Volvé a ingresar para seguir.";
  if (estado === 403) return "Tu rol no permite ver la línea de base.";
  if (estado === 0 || estado >= 500) return "El servidor no respondió. Probá de nuevo en un momento.";
  return detalle ?? `La API respondió ${estado}.`;
}

function consultaDe(filtro: FiltroDeLaVista): string {
  const parametros = new URLSearchParams();
  if (filtro.linea) parametros.set("linea", filtro.linea);
  if (filtro.ramal) parametros.set("ramal", filtro.ramal);
  parametros.set("limite", String(LIMITE_DE_LA_PORTADA));
  return `?${parametros}`;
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

/** Los puntos de la línea de base de la vista (REQ-AMB-001), solo los que el alcance del usuario deja ver. */
export async function obtenerPuntos(
  filtro: FiltroDeLaVista,
  senal?: AbortSignal,
  cliente: Pedir = pedir,
): Promise<Pagina<PuntoRelevado>> {
  const cuerpo = await leer<{ puntos: PuntoRelevado[]; siguiente: string | null }>(
    cliente,
    `${RUTA_DE_PUNTOS}${consultaDe(filtro)}`,
    senal,
  );
  return { items: cuerpo.puntos, siguiente: cuerpo.siguiente };
}

/** Los pasivos de la línea de base de la vista (REQ-AMB-002), solo los que el alcance del usuario deja ver. */
export async function obtenerPasivos(
  filtro: FiltroDeLaVista,
  senal?: AbortSignal,
  cliente: Pedir = pedir,
): Promise<Pagina<PasivoRelevado>> {
  const cuerpo = await leer<{ pasivos: PasivoRelevado[]; siguiente: string | null }>(
    cliente,
    `${RUTA_DE_PASIVOS}${consultaDe(filtro)}`,
    senal,
  );
  return { items: cuerpo.pasivos, siguiente: cuerpo.siguiente };
}
