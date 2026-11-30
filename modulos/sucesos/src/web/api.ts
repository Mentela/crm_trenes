// Pedidos de la pantalla del aviso nuevo sobre `pedir` de @crm/ui (ADR 0010) y las rutas de T1-22: los ramales que el
// usuario ve (de la red ferroviaria, por HTTP), el alta del suceso y el paso a «informado». La API autoriza cada pedido
// con el token (`filtroDeAlcance`); la línea y el ramal que manda la pantalla son solo lo que eligió el usuario.
import { ErrorDeApi, type Pedir, pedir } from "@crm/ui";
import { type CuerpoDelAviso, type Problema, type RamalesPorLinea, RUTA_DE_SUCESOS } from "./modelo.ts";

/** Lo que se dice cuando la API no responde lo esperado, según el estado. */
export function mensajeDeError(estado: number, detalle?: string): string {
  if (estado === 401) return "Tu sesión venció. Volvé a ingresar para seguir.";
  if (estado === 403) return "Tu rol no permite registrar sucesos.";
  if (estado === 0 || estado >= 500) return "El servidor no respondió. Probá de nuevo en un momento.";
  return detalle ?? `La API respondió ${estado}.`;
}

async function problemaDe(respuesta: Response): Promise<Problema> {
  try {
    return (await respuesta.json()) as Problema;
  } catch {
    // Sin cuerpo problem+json: el mensaje sale del estado.
    return {};
  }
}

/** Los ramales por línea que el usuario puede ver (los filtra la API de la red por su alcance). */
export async function obtenerRamales(senal?: AbortSignal, cliente: Pedir = pedir): Promise<RamalesPorLinea> {
  let respuesta: Response;
  try {
    respuesta = await cliente("/api/red/ramales", { signal: senal ?? null });
  } catch (error) {
    if ((error as { name?: string }).name === "AbortError") throw error;
    throw new ErrorDeApi(0, mensajeDeError(0));
  }
  if (!respuesta.ok) {
    const problema = await problemaDe(respuesta);
    throw new ErrorDeApi(respuesta.status, mensajeDeError(respuesta.status, problema.detail ?? problema.title));
  }
  return (await respuesta.json()) as RamalesPorLinea;
}

/** Lo que devuelve la API del suceso recién registrado o informado (lo que usa la pantalla). */
export type SucesoRegistrado = {
  id: string;
  numero: string;
  estado: string;
  version: number;
  ramal: string;
  km: number;
  fueraDeLaConcesion: boolean;
  datosFaltantes: string[];
};

export type Resultado =
  | { ok: true; suceso: SucesoRegistrado }
  | { ok: false; estado: number; problema: Problema; mensaje: string };

async function escribir(cliente: Pedir, ruta: string, cuerpo: unknown): Promise<Resultado> {
  let respuesta: Response;
  try {
    respuesta = await cliente(ruta, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(cuerpo),
    });
  } catch {
    return { ok: false, estado: 0, problema: {}, mensaje: mensajeDeError(0) };
  }
  if (respuesta.ok) return { ok: true, suceso: (await respuesta.json()) as SucesoRegistrado };
  const problema = await problemaDe(respuesta);
  return {
    ok: false,
    estado: respuesta.status,
    problema,
    mensaje: mensajeDeError(respuesta.status, problema.detail ?? problema.title),
  };
}

/** Alta del suceso con su clasificación y los once datos (REQ-SUC-001 y REQ-SUC-002). */
export const registrarAviso = (cuerpo: CuerpoDelAviso, cliente: Pedir = pedir) =>
  escribir(cliente, RUTA_DE_SUCESOS, cuerpo);

/** Paso a «informado» de un suceso sin datos faltantes (REQ-SUC-001), con la versión que se vio. */
export const informarAviso = (id: string, version: number, cliente: Pedir = pedir) =>
  escribir(cliente, `${RUTA_DE_SUCESOS}/${encodeURIComponent(id)}/informar`, { version });
