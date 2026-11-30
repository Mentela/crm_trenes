// Cliente HTTP de las pantallas (ADR 0010): `pedir` va a la API con la sesión que conectó la web. Cada módulo arma
// sus consultas en su carpeta web/ sobre `pedir`. El token nunca sale de acá: la entrada pública (`index.ts`) exporta
// `pedir` y `ErrorDeApi`; conectar la sesión y crear un cliente es de `@crm/ui/sesion`, que solo importa apps/web.

export class ErrorDeApi extends Error {
  constructor(
    readonly estado: number,
    mensaje: string,
  ) {
    super(mensaje);
    this.name = "ErrorDeApi";
  }
}

/**
 * Código del problem+json con el que la API responde 403 cuando el token es válido pero trae un rol reservado que no
 * corresponde (otra empresa, sin empresa concesionaria configurada o combinado con un rol que no lo admite). El
 * contrato lo fija este consumidor (T1-113, por analogía con el ADR 0012 §1) y lo emite el verificador (T1-112): no
 * es una sesión vencida (RFC 9110: 401 es falta de autenticación válida; 403, autenticado sin permiso), así que no se
 * renueva el token, y tampoco es un rechazo del pedido: lo que se capturó espera a que corrijan la asignación.
 */
export const CODIGO_ROL_RESERVADO_NO_HABILITADO = "rol-reservado-no-habilitado";

/** Lo que el cliente necesita de la sesión de la web: el token vigente, renovarlo y avisar si venció. */
export type SesionDelCliente = {
  token: () => string | null;
  /** Renueva el token con el de refresco. `false` si Keycloak ya no lo acepta. */
  renovar: () => Promise<boolean>;
  /** La sesión venció del todo: la web vuelve a la pantalla de acceso conservando la ruta. */
  alVencer: () => void;
  /**
   * La API respondió 403 `rol-reservado-no-habilitado`: la sesión sigue válida pero la asignación de roles está mal.
   * La web muestra un aviso propio y no reinicia la sesión (lo conecta apps/web en T1-109).
   */
  alRolNoHabilitado?: () => void;
};

/**
 * La respuesta es el 403 `rol-reservado-no-habilitado` de la API. Lee una copia del cuerpo, así que quien la recibe
 * todavía puede leerlo. Un cuerpo que no es JSON, o con otro código, no lo es.
 */
export async function esRolReservadoNoHabilitado(respuesta: Response): Promise<boolean> {
  if (respuesta.status !== 403) return false;
  try {
    const cuerpo: unknown = JSON.parse(await respuesta.clone().text());
    return (
      typeof cuerpo === "object" &&
      cuerpo !== null &&
      (cuerpo as { codigo?: unknown }).codigo === CODIGO_ROL_RESERVADO_NO_HABILITADO
    );
  } catch {
    return false;
  }
}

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
 * muestre. Ante el 403 `rol-reservado-no-habilitado` avisa con `alRolNoHabilitado`, sin renovar ni vencer la sesión,
 * y devuelve el 403 con el cuerpo intacto.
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

  /** Con token, el 403 `rol-reservado-no-habilitado` se avisa a la sesión y se devuelve tal cual. */
  const avisarSiRolNoHabilitado = async (respuesta: Response) => {
    if (await esRolReservadoNoHabilitado(respuesta)) sesion.alRolNoHabilitado?.();
    return respuesta;
  };

  return async (ruta, init) => {
    // Fuera de la API no va el token, y sin token un 401 no es una sesión que renovar.
    const token = esRutaDeLaApi(ruta, pagina()) ? sesion.token() : null;
    const respuesta = await enviar(ruta, init, token);
    // Sin token no hay sesión que renovar ni rol que avisar: la respuesta es la que es.
    if (!token) return respuesta;
    if (respuesta.status !== 401) return avisarSiRolNoHabilitado(respuesta);
    if (await sesion.renovar()) {
      const repetida = await enviar(ruta, init, sesion.token());
      if (repetida.status !== 401) return avisarSiRolNoHabilitado(repetida);
    }
    sesion.alVencer();
    return respuesta;
  };
}

let clienteActual: Pedir = crearClienteHttp({ token: () => null, renovar: async () => false, alVencer: () => {} });

/** La sesión de la web conecta su token al cliente al arrancar (apps/web, main.tsx). */
export function conectarSesion(sesion: SesionDelCliente): void {
  clienteActual = crearClienteHttp(sesion);
}

/** Pedido a la API con la sesión conectada. */
export const pedir: Pedir = (ruta, init) => clienteActual(ruta, init);
