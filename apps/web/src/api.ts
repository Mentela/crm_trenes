// Consultas propias del shell sobre `pedir` de @crm/ui (ADR 0010): la salud del panorama y los ramales del selector
// de alcance (ADR 0014). El cliente
// HTTP, con el token de la sesión, vive en @crm/ui; cada módulo arma sus consultas en su carpeta web/.
// En desarrollo Vite reenvía /api/* a la API (vite.config.ts).

import { ErrorDeApi, type Pedir, pedir } from "@crm/ui";
import type { RamalesDeLaRed } from "./logica/ramales.ts";

export type Salud = { estado: "ok" };

export async function obtenerSalud(senal?: AbortSignal, cliente: Pedir = pedir): Promise<Salud> {
  const respuesta = await cliente("/api/salud", { signal: senal ?? null });
  if (!respuesta.ok) throw new ErrorDeApi(respuesta.status, `La API respondió ${respuesta.status}`);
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
  if (!respuesta.ok) throw new ErrorDeApi(respuesta.status, `La API respondió ${respuesta.status}.`);
  const cuerpo: unknown = await respuesta.json();
  if (!Array.isArray((cuerpo as { lineas?: unknown } | null)?.lineas)) {
    throw new ErrorDeApi(respuesta.status, "La API respondió algo inesperado");
  }
  return cuerpo as RamalesDeLaRed;
}

/** La clave de la consulta de los ramales: la misma que usa la tira del ramal (modulos/red-ferroviaria/src/web). */
export const CLAVE_DE_RAMALES = ["red", "ramales"] as const;
