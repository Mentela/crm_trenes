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

export type OpcionesDeLectura = {
  senal?: AbortSignal | undefined;
  cliente?: Pedir;
  /** Lo que se dice con un 403, si la lectura tiene un motivo propio. */
  prohibido?: string;
  /** POST para una consulta que no cambia datos pero se pide así (la verificación de huellas, REQ-SUC-010). */
  metodo?: "POST";
};

async function pedirLectura(
  ruta: string,
  { senal, cliente = pedir, prohibido, metodo }: OpcionesDeLectura,
  ausente: boolean,
) {
  let respuesta: Response;
  try {
    respuesta = await cliente(ruta, { signal: senal ?? null, ...(metodo && { method: metodo }) });
  } catch (error) {
    if ((error as { name?: string }).name === "AbortError") throw error;
    throw new ErrorDeApi(0, mensajeDeError(0));
  }
  if (ausente && respuesta.status === 404) return null;
  if (!respuesta.ok) {
    const problema = await problemaDe(respuesta);
    const mensaje =
      respuesta.status === 403 && prohibido
        ? prohibido
        : mensajeDeError(respuesta.status, problema.detail ?? problema.title);
    throw new ErrorDeApi(respuesta.status, mensaje);
  }
  return (await respuesta.json()) as unknown;
}

/** Una lectura con `pedir`: el JSON si responde bien; si no, un `ErrorDeApi` con el mensaje para la persona. */
export const leer = async <T>(ruta: string, opciones: OpcionesDeLectura = {}) =>
  (await pedirLectura(ruta, opciones, false)) as T;

/** Como `leer`, pero un 404 es «todavía no existe» (la normalización, el convenio) y devuelve `null`. */
export const leerSiExiste = async <T>(ruta: string, opciones: OpcionesDeLectura = {}) =>
  (await pedirLectura(ruta, opciones, true)) as T | null;

/** Los ramales por línea que el usuario puede ver (los filtra la API de la red por su alcance). */
export const obtenerRamales = (senal?: AbortSignal, cliente: Pedir = pedir) =>
  leer<RamalesPorLinea>("/api/red/ramales", { senal, cliente });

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

/**
 * Relee el suceso (`GET /api/sucesos/:id`) antes de reintentar su paso a «informado» (T1-105): después de un 409 o de
 * no saber si el intento anterior llegó, nunca se reenvía a ciegas la versión vieja.
 */
export async function releerSuceso(id: string, cliente: Pedir = pedir): Promise<Resultado> {
  try {
    // Un 403 acá es sobre la lectura del suceso ya registrado, no sobre registrar sucesos.
    const s = await leer<SucesoRegistrado>(`${RUTA_DE_SUCESOS}/${encodeURIComponent(id)}`, {
      cliente,
      prohibido: "No se pudo leer el suceso registrado: tu rol no permite verlo.",
    });
    const { numero, estado, version, ramal, km, fueraDeLaConcesion, datosFaltantes } = s;
    return { ok: true, suceso: { id: s.id, numero, estado, version, ramal, km, fueraDeLaConcesion, datosFaltantes } };
  } catch (error) {
    const estado = error instanceof ErrorDeApi ? error.estado : 0;
    return {
      ok: false,
      estado,
      problema: {},
      mensaje: error instanceof ErrorDeApi ? error.message : mensajeDeError(0),
    };
  }
}

/** Lo que dice la verificación de un alta sin confirmar: el suceso si quedó registrado, `null` si no está. */
export type Verificacion =
  | { ok: true; suceso: SucesoRegistrado | null }
  | { ok: false; estado: number; mensaje: string };

/**
 * Verifica si un alta que falló sin respuesta (5xx o sin red) quedó registrada (T1-327): busca, entre las altas del
 * mismo usuario de las últimas horas, la del mismo ramal, km, hora del suceso y hora de conocimiento. Así la pantalla
 * no reenvía a ciegas un alta que pudo haber llegado. La API autoriza por usuario, empresa y alcance.
 */
export async function verificarAlta(cuerpo: CuerpoDelAviso, cliente: Pedir = pedir): Promise<Verificacion> {
  const consulta = new URLSearchParams({
    ramal: cuerpo.ramal ?? "",
    km: String(cuerpo.km),
    horaSuceso: cuerpo.horaSuceso ?? "",
    horaConocimiento: cuerpo.horaConocimiento ?? "",
  });
  try {
    const { sucesos } = await leer<{ sucesos: SucesoRegistrado[] }>(`${RUTA_DE_SUCESOS}/altas-propias?${consulta}`, {
      cliente,
    });
    const s = sucesos[0];
    if (!s) return { ok: true, suceso: null };
    const { numero, estado, version, ramal, km, fueraDeLaConcesion, datosFaltantes } = s;
    return { ok: true, suceso: { id: s.id, numero, estado, version, ramal, km, fueraDeLaConcesion, datosFaltantes } };
  } catch (error) {
    if (error instanceof ErrorDeApi) return { ok: false, estado: error.estado, mensaje: error.message };
    return { ok: false, estado: 0, mensaje: mensajeDeError(0) };
  }
}
