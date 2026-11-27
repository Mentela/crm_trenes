// Cómo usan la cola sin conexión las pantallas y la web (T1-57): escribir ya o encolar si no hay señal, volver a
// enviar al recuperar la conexión y confirmar antes de borrar los pendientes al cerrar la sesión a propósito.

import { type Pedir, pedir as pedirDeLaSesion } from "../http.ts";
import type { UsuarioWeb } from "../sesion/usuario.ts";
import {
  type ColaSinConexion,
  type DescriptorDeEscritura,
  type EntradaDeCola,
  pedidoDeEscritura,
  prepararEscritura,
} from "./cola.ts";

/** No hay conexión y el pedido no se puede encolar (no declara `sinConexion: true`): la pantalla lo dice. */
export class ErrorSinConexion extends Error {
  constructor(descripcion: string) {
    super(`Sin conexión: «${descripcion}» no se guardó. Probá de nuevo cuando vuelva la señal.`);
    this.name = "ErrorSinConexion";
  }
}

export type ResultadoDeEscritura =
  | { estado: "enviado"; respuesta: Response }
  | { estado: "encolado"; entrada: EntradaDeCola };

export type OpcionesDeEscritura = {
  cola: ColaSinConexion;
  usuario: UsuarioWeb | null;
  /** Por omisión, `pedir` de la sesión conectada. */
  pedir?: Pedir;
  /** Por omisión, `navigator.onLine` (si el navegador no lo sabe, se intenta). */
  enLinea?: () => boolean;
};

const navegadorEnLinea = () => globalThis.navigator?.onLine !== false;

/**
 * Escribe ya si hay conexión; si no la hay (o se corta en el envío) y el descriptor declara `sinConexion: true`, lo
 * encola con la misma clave de idempotencia, por si el servidor llegó a recibirlo. Una respuesta de la API, sea cual
 * sea, la maneja la pantalla como cualquier otra.
 */
export async function enviarOEncolar(
  descriptor: DescriptorDeEscritura,
  { cola, usuario, pedir = pedirDeLaSesion, enLinea = navegadorEnLinea }: OpcionesDeEscritura,
): Promise<ResultadoDeEscritura> {
  const escritura = prepararEscritura(descriptor);
  const clave = crypto.randomUUID();
  const encolar = async (): Promise<ResultadoDeEscritura> => {
    if (descriptor.sinConexion !== true) throw new ErrorSinConexion(escritura.descripcion);
    return { estado: "encolado", entrada: await cola.encolar(descriptor, usuario, { clave }) };
  };
  if (!enLinea()) return encolar();
  try {
    return { estado: "enviado", respuesta: await pedir(escritura.ruta, pedidoDeEscritura(escritura, clave)) };
  } catch (error) {
    // fetch rechaza con TypeError solo cuando no hubo respuesta (red caída, DNS, corte).
    if (error instanceof TypeError) return encolar();
    throw error;
  }
}

/**
 * Antes de cerrar la sesión a propósito: si el usuario tiene pendientes, pregunta (con la cantidad) y, si confirma,
 * los borra. `false` si no confirmó: la web no cierra la sesión. Una sesión que vence sola no pasa por acá y lo
 * capturado queda retenido para cuando vuelva a entrar.
 */
export async function prepararCierreDeSesion(
  cola: ColaSinConexion,
  usuario: UsuarioWeb | null,
  confirmar: (pendientes: number) => boolean | Promise<boolean>,
): Promise<boolean> {
  const propias = await cola.entradasDe(usuario);
  if (propias.length === 0) return true;
  if (!(await confirmar(propias.length))) return false;
  await cola.descartarDe(usuario);
  return true;
}

type Ventana = Pick<EventTarget, "addEventListener" | "removeEventListener"> & { navigator?: { onLine?: boolean } };

const ventanaDelNavegador = (): Ventana | undefined =>
  typeof globalThis.addEventListener === "function" ? (globalThis as unknown as Ventana) : undefined;

/**
 * Envía lo pendiente del usuario de la sesión al arrancar (si hay conexión), cada vez que vuelve (`online`) y, con
 * `alCambiarSesion` (el `suscribir` de la sesión), cuando entra alguien: así lo retenido sale apenas vuelve quien lo
 * capturó. La monta la web una vez. Devuelve la función para dejar de escuchar.
 */
export function escucharReconexion({
  cola,
  usuario,
  pedir,
  alCambiarSesion,
  ventana = ventanaDelNavegador(),
}: {
  cola: ColaSinConexion;
  usuario: () => UsuarioWeb | null;
  pedir?: Pedir;
  alCambiarSesion?: (oyente: () => void) => () => void;
  ventana?: Ventana;
}): () => void {
  if (!ventana) return () => {};
  const intentar = () => {
    // Un fallo (IndexedDB bloqueado) no rompe la página: lo pendiente sigue guardado y se reintenta la próxima.
    cola.enviarPendientes({ usuario, pedir }).catch(() => {});
  };
  const conConexion = () => ventana.navigator?.onLine !== false;
  const alCambiar = () => {
    if (conConexion() && usuario()) intentar();
  };
  ventana.addEventListener("online", intentar);
  const dejarLaSesion = alCambiarSesion?.(alCambiar);
  if (conConexion()) intentar();
  return () => {
    ventana.removeEventListener("online", intentar);
    dejarLaSesion?.();
  };
}
