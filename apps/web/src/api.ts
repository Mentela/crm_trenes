// Consultas propias del shell sobre `pedir` de @crm/ui (ADR 0010): la salud del panorama y los ramales del selector
// de alcance (ADR 0014). El cliente
// HTTP, con el token de la sesión, vive en @crm/ui; cada módulo arma sus consultas en su carpeta web/.
// En desarrollo Vite reenvía /api/* a la API (vite.config.ts).

import { ErrorDeApi, esRolReservadoNoHabilitado, type Pedir, pedir } from "@crm/ui";
import { AVISO_INEXISTENTE, type MotivoDeCierre, type PaginaDeAvisos } from "./logica/avisosDeOperacion.ts";
import { ErrorConCodigo, ErrorDeRolNoHabilitado } from "./logica/errores.ts";
import type { RamalesDeLaRed } from "./logica/ramales.ts";

export type Salud = { estado: "ok" };

/**
 * El error de una respuesta que no es 2xx. El 403 `rol-reservado-no-habilitado` sale como `ErrorDeRolNoHabilitado`:
 * la franja de asignación de roles ya lo avisa y la pantalla no suma el suyo (T1-138).
 */
async function errorDeLaRespuesta(respuesta: Response, mensaje: string): Promise<ErrorDeApi> {
  if (await esRolReservadoNoHabilitado(respuesta)) return new ErrorDeRolNoHabilitado(mensaje);
  return new ErrorDeApi(respuesta.status, mensaje);
}

export async function obtenerSalud(senal?: AbortSignal, cliente: Pedir = pedir): Promise<Salud> {
  const respuesta = await cliente("/api/salud", { signal: senal ?? null });
  if (!respuesta.ok) throw await errorDeLaRespuesta(respuesta, `La API respondió ${respuesta.status}`);
  const cuerpo: unknown = await respuesta.json();
  if (typeof cuerpo !== "object" || cuerpo === null || (cuerpo as { estado?: unknown }).estado !== "ok") {
    throw new ErrorDeApi(respuesta.status, "La API respondió algo inesperado");
  }
  return { estado: "ok" };
}

/**
 * Los ramales de la red que el usuario puede ver, agrupados por línea (`GET /red/ramales` de red ferroviaria, T1-15):
 * el catálogo del selector de alcance (ADR 0014). La API los filtra por el alcance del token. Es la misma ruta y la
 * misma forma que pide la tira del ramal, así comparten la caché (`CLAVE_DE_RAMALES`).
 */
export async function obtenerRamales(senal?: AbortSignal, cliente: Pedir = pedir): Promise<RamalesDeLaRed> {
  let respuesta: Response;
  try {
    respuesta = await cliente("/api/red/ramales", { signal: senal ?? null });
  } catch (error) {
    if ((error as { name?: string }).name === "AbortError") throw error;
    throw new ErrorDeApi(0, "El servidor no respondió");
  }
  if (!respuesta.ok) throw await errorDeLaRespuesta(respuesta, `La API respondió ${respuesta.status}.`);
  const cuerpo: unknown = await respuesta.json();
  if (!Array.isArray((cuerpo as { lineas?: unknown } | null)?.lineas)) {
    throw new ErrorDeApi(respuesta.status, "La API respondió algo inesperado");
  }
  return cuerpo as RamalesDeLaRed;
}

/** La clave de la consulta de los ramales: la misma que usa la tira del ramal (modulos/red-ferroviaria/src/web). */
export const CLAVE_DE_RAMALES = ["red", "ramales"] as const;

const RUTA_DE_AVISOS = "/api/operacion/avisos";

/** Pide y, si no sale bien, lanza con el `codigo` de la API. El mensaje no repite lo que ella contestó. */
async function pedirDeOperacion(
  cliente: Pedir,
  ruta: string,
  init?: RequestInit,
  idDelAviso?: string,
): Promise<Response> {
  let respuesta: Response;
  try {
    respuesta = await cliente(ruta, init);
  } catch {
    throw new ErrorConCodigo(0, null, "El servidor no respondió.");
  }
  if (respuesta.ok) return respuesta;
  const mensaje = `La API respondió ${respuesta.status}.`;
  if (await esRolReservadoNoHabilitado(respuesta)) throw new ErrorDeRolNoHabilitado(mensaje);
  const problema: unknown = await respuesta.json().catch(() => null);
  const { codigo, detail } = (problema ?? {}) as { codigo?: unknown; detail?: unknown };
  if (respuesta.status === 404 && codigo === "no-encontrado" && idDelAviso !== undefined && detail === idDelAviso) {
    throw new ErrorConCodigo(404, AVISO_INEXISTENTE, mensaje);
  }
  throw new ErrorConCodigo(respuesta.status, typeof codigo === "string" ? codigo : null, mensaje);
}

/**
 * Una página de los avisos de operación (`GET /operacion/avisos`, T1-571; ADR 0024, punto 7). Solo para el rol
 * `administracion`. No recibe una señal para cortarla: la API audita el pedido apenas llega, y cortarlo haría otro.
 */
export async function obtenerAvisosDeOperacion(
  despuesDe: string | null,
  cliente: Pedir = pedir,
): Promise<PaginaDeAvisos> {
  // El cursor es un lugar en el orden: no lleva la máquina ni la carpeta (ADR 0024, punto 8).
  const ruta = despuesDe === null ? RUTA_DE_AVISOS : `${RUTA_DE_AVISOS}?${new URLSearchParams({ despuesDe })}`;
  const respuesta = await pedirDeOperacion(cliente, ruta);
  const cuerpo = (await respuesta.json().catch(() => null)) as Partial<PaginaDeAvisos> | null;
  const { avisos, siguiente, consultadoEn } = cuerpo ?? {};
  const cursorValido = siguiente === null || typeof siguiente === "string";
  if (!Array.isArray(avisos) || !cursorValido || Number.isNaN(Date.parse(consultadoEn ?? ""))) {
    throw new ErrorConCodigo(respuesta.status, null, "La API respondió algo inesperado.");
  }
  return cuerpo as PaginaDeAvisos;
}

/**
 * Cierra a mano un aviso (`POST /operacion/avisos/:id/cierre`; ADR 0024, punto 6). La API da el mismo 404 a un aviso que no
 * existe y a quien no ve toda la concesión; solo el primero lleva el id en `detail` (`noEncontrado`, @crm/nucleo). Ante la
 * duda vale el segundo, que borra lo leído.
 */
export async function cerrarAvisoDeOperacion(
  id: string,
  motivo: MotivoDeCierre,
  cliente: Pedir = pedir,
): Promise<void> {
  const pedido = {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ motivo }),
  };
  await pedirDeOperacion(cliente, `${RUTA_DE_AVISOS}/${encodeURIComponent(id)}/cierre`, pedido, id);
}
