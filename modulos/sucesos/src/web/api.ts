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

export async function problemaDe(respuesta: Response): Promise<Problema> {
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
  /** El cuerpo JSON de una consulta por POST (la verificación del alta sin confirmar, T1-327). */
  cuerpo?: unknown;
};

async function pedirLectura(
  ruta: string,
  { senal, cliente = pedir, prohibido, metodo, cuerpo }: OpcionesDeLectura,
  ausente: boolean,
) {
  let respuesta: Response;
  try {
    respuesta = await cliente(ruta, {
      signal: senal ?? null,
      ...(metodo && { method: metodo }),
      ...(cuerpo !== undefined && { headers: { "content-type": "application/json" }, body: JSON.stringify(cuerpo) }),
    });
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

/**
 * Un cliente que anota la diferencia entre la cabecera `Date` de la respuesta (la hora del servidor, al segundo) y el
 * reloj del navegador al recibirla. La cabecera trunca al segundo y llega después de emitida, así que la diferencia
 * nunca adelanta al servidor: un corte calculado con ella no es futuro para la API. Sin cabecera, 0 (el navegador).
 */
export function conRelojDelServidor(cliente: Pedir, anotar: (desfase: number) => void): Pedir {
  return async (ruta, init) => {
    const respuesta = await cliente(ruta, init);
    const fecha = Date.parse(respuesta.headers.get("date") ?? "");
    anotar(Number.isNaN(fecha) ? 0 : fecha - Date.now());
    return respuesta;
  };
}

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
  | {
      ok: false;
      estado: number;
      problema: Problema;
      mensaje: string;
      /**
       * La respuesta prueba que el cuerpo del alta no pasa su validación (el alta usa el mismo esquema), así que no pudo
       * registrarse: un 413 o un 422, o un 400 con errores de campo bajo `/alta/`. Cualquier otra falla (404, 405, 415,
       * un 400 sobre `transcurridoMs` o sin campos…) no dice nada del alta original y no habilita reenviarla, para no
       * duplicar el suceso con su número y sus plazos (contrato 24.3.1).
       */
      rechazaElAlta: boolean;
    };

/** Un campo del cuerpo del alta dentro del de la verificación (`/alta/km`, `alta.km`). */
const CAMPO_DEL_ALTA = /^\/?alta(?:[./]|$)/;

/** Ver `rechazaElAlta`. */
const rechazaElAlta = (estado: number, problema: Problema) =>
  estado === 413 ||
  estado === 422 ||
  (estado === 400 && (problema.errores ?? []).some((e) => CAMPO_DEL_ALTA.test(e.campo)));

/**
 * Los errores de campo de la verificación vienen bajo `alta` (`/alta/km`): se llevan a la raíz (`/km`), como los del
 * alta, para mostrarlos junto a su campo del formulario.
 */
const problemaDelAlta = (problema: Problema): Problema => ({
  ...problema,
  ...(problema.errores
    ? { errores: problema.errores.map((e) => ({ ...e, campo: e.campo.replace(CAMPO_DEL_ALTA, "") })) }
    : {}),
});

/** Tope del tiempo desde el primer envío que acepta la verificación: 24 h (lo valida la API). */
export const TRANSCURRIDO_MAXIMO_MS = 24 * 60 * 60_000;

/**
 * Verifica si un alta que falló sin respuesta (5xx o sin red) quedó registrada (T1-327): manda el cuerpo que se envió
 * y cuántos milisegundos pasaron desde su PRIMER envío según el reloj monotónico de la pantalla; la API busca un alta
 * del mismo usuario con todo ese contenido, registrada desde entonces (con un margen chico y el reloj de la base). Así
 * la pantalla no reenvía a ciegas un alta que pudo haber llegado. La API autoriza por usuario, empresa y alcance. Es
 * una consulta (no cambia datos) que va por POST porque lleva el cuerpo entero del alta.
 */
export async function verificarAlta(
  cuerpo: CuerpoDelAviso,
  transcurridoMs: number,
  cliente: Pedir = pedir,
): Promise<Verificacion> {
  // Entero entre 0 y 24 h: lo que acepta la API. Más de 24 h no se busca más atrás (el tope de la verificación).
  const transcurrido = Math.min(Math.max(0, Math.round(transcurridoMs)), TRANSCURRIDO_MAXIMO_MS);
  let respuesta: Response;
  try {
    respuesta = await cliente(`${RUTA_DE_SUCESOS}/altas-propias/verificacion`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ alta: cuerpo, transcurridoMs: transcurrido }),
    });
  } catch {
    return { ok: false, estado: 0, problema: {}, mensaje: mensajeDeError(0), rechazaElAlta: false };
  }
  if (!respuesta.ok) {
    // El problem+json se conserva: un 400 o un 422 trae los errores de campo del cuerpo que se envió.
    const original = await problemaDe(respuesta);
    const problema = problemaDelAlta(original);
    return {
      ok: false,
      estado: respuesta.status,
      problema,
      mensaje: mensajeDeError(respuesta.status, problema.detail ?? problema.title),
      rechazaElAlta: rechazaElAlta(respuesta.status, original),
    };
  }
  let sucesos: SucesoRegistrado[];
  try {
    ({ sucesos } = (await respuesta.json()) as { sucesos: SucesoRegistrado[] });
  } catch {
    // Una respuesta que no se puede leer no dice si el alta está: como sin respuesta, no se reenvía.
    return { ok: false, estado: 0, problema: {}, mensaje: mensajeDeError(0), rechazaElAlta: false };
  }
  const s = sucesos[0];
  if (!s) return { ok: true, suceso: null };
  const { numero, estado, version, ramal, km, fueraDeLaConcesion, datosFaltantes } = s;
  return { ok: true, suceso: { id: s.id, numero, estado, version, ramal, km, fueraDeLaConcesion, datosFaltantes } };
}
