// Cliente de la API para la web. Por ahora solo la salud; cada módulo suma sus consultas en su carpeta web/.
// En desarrollo Vite reenvía /api/* a la API (vite.config.ts).

export class ErrorDeApi extends Error {
  constructor(
    readonly estado: number,
    mensaje: string,
  ) {
    super(mensaje);
    this.name = "ErrorDeApi";
  }
}

/** Lo que el cliente necesita de la sesión (sesion/sesion.ts): el token vigente, renovarlo y avisar si venció. */
export type SesionDelCliente = {
  token: () => string | null;
  /** Renueva el token con el de refresco. `false` si Keycloak ya no lo acepta. */
  renovar: () => Promise<boolean>;
  /** La sesión venció del todo: la web vuelve a la pantalla de acceso conservando la ruta. */
  alVencer: () => void;
};

export type Pedir = (ruta: string, init?: RequestInit) => Promise<Response>;

/** Sin página (tests en node), las rutas relativas se resuelven contra este origen y siguen siendo propias. */
const ORIGEN_SIN_PAGINA = "http://crm.invalid";

/**
 * La ruta es de la API de este mismo sitio: mismo origen que la página y camino (ya normalizado) bajo `/api/`. Solo
 * a esas rutas va el token: una URL absoluta de otro origen (un enlace de un dato, un servicio externo) no lo recibe.
 * `pagina` es la URL contra la que fetch resuelve la ruta (la de la página, o solo su origen).
 */
export function esRutaDeLaApi(ruta: string, pagina: string): boolean {
  let url: URL;
  try {
    url = new URL(ruta, pagina);
  } catch {
    return false;
  }
  return url.origin === new URL(pagina).origin && url.pathname.startsWith("/api/");
}

/**
 * Cliente HTTP que adjunta el token de acceso (`Authorization: Bearer`) a las rutas de la API. Ante un 401 renueva el
 * token una vez y repite el pedido; si no puede, da la sesión por vencida y devuelve el 401 para que la pantalla lo
 * muestre.
 */
export function crearClienteHttp(
  sesion: SesionDelCliente & {
    fetch?: typeof fetch;
    /** URL de la página contra la que se resuelven las rutas (por omisión, `location.href`). */
    origen?: string;
  },
): Pedir {
  const traer = sesion.fetch ?? ((...args: Parameters<typeof fetch>) => fetch(...args));
  const pagina = () => sesion.origen ?? globalThis.location?.href ?? ORIGEN_SIN_PAGINA;
  const enviar = (ruta: string, init: RequestInit | undefined, token: string | null) => {
    const encabezados = new Headers(init?.headers);
    if (!encabezados.has("accept")) encabezados.set("accept", "application/json");
    if (token) encabezados.set("authorization", `Bearer ${token}`);
    return traer(ruta, { ...init, headers: encabezados });
  };

  return async (ruta, init) => {
    // Fuera de la API no va el token, y sin token un 401 no es una sesión que renovar.
    const token = esRutaDeLaApi(ruta, pagina()) ? sesion.token() : null;
    const respuesta = await enviar(ruta, init, token);
    // Sin token no hay sesión que renovar: el 401 es la respuesta.
    if (respuesta.status !== 401 || !token) return respuesta;
    if (await sesion.renovar()) {
      const repetida = await enviar(ruta, init, sesion.token());
      if (repetida.status !== 401) return repetida;
    }
    sesion.alVencer();
    return respuesta;
  };
}

let clienteActual: Pedir = crearClienteHttp({ token: () => null, renovar: async () => false, alVencer: () => {} });

/** La sesión conecta su token al cliente al arrancar la web (main.tsx). */
export function conectarSesion(sesion: SesionDelCliente): void {
  clienteActual = crearClienteHttp(sesion);
}

/** Pedido a la API con la sesión conectada. */
export const pedir: Pedir = (ruta, init) => clienteActual(ruta, init);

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
