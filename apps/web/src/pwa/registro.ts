// El lado de la página del service worker (T1-68, ADR 0005). Una versión nueva se baja sola, pero no se activa sola:
// la página avisa y quien opera la activa cuando le conviene (no le cambia la pantalla a mitad de una carga). Al
// activarse, toda pestaña que tenía la versión anterior recarga una vez: ninguna queda con el código viejo pidiendo
// archivos de la versión nueva.

import { MENSAJE_ACTIVAR } from "./estrategia.ts";

export type OpcionesDeRegistro = {
  /** `navigator.serviceWorker`; sin soporte (o en desarrollo), no se registra nada. */
  contenedor: ServiceWorkerContainer | undefined;
  /** Recibe la función que activa la versión que espera (el botón «Actualizar ahora»). */
  alHaberVersionNueva: (activar: () => void) => void;
  recargar: () => void;
  /** Donde se escucha `online` para buscar versiones nuevas al volver la señal. */
  ventana?: Pick<EventTarget, "addEventListener">;
  url?: string;
  /** Cada cuánto se busca una versión nueva con la pestaña abierta (el navegador solo mira al navegar). */
  intervalo?: number;
};

/** Una hora: una pestaña que queda abierta todo el turno igual se entera de una versión publicada. */
export const INTERVALO_DE_BUSQUEDA = 60 * 60_000;

export async function registrarServiceWorker({
  contenedor,
  alHaberVersionNueva,
  recargar,
  ventana,
  url = "/sw.js",
  intervalo = INTERVALO_DE_BUSQUEDA,
}: OpcionesDeRegistro): Promise<ServiceWorkerRegistration | null> {
  if (!contenedor) return null;

  // Si la página ya estaba controlada, un cambio de controlador es una versión nueva: se recarga una sola vez. La
  // primera instalación toma el control sin recargar (la página ya es de esa versión).
  let controlada = Boolean(contenedor.controller);
  let recargando = false;
  contenedor.addEventListener("controllerchange", () => {
    if (!controlada) {
      controlada = true;
      return;
    }
    if (recargando) return;
    recargando = true;
    recargar();
  });

  let registro: ServiceWorkerRegistration;
  try {
    // updateViaCache «none»: el navegador pide sw.js siempre al servidor, así ve cada versión publicada.
    registro = await contenedor.register(url, { scope: "/", updateViaCache: "none" });
  } catch {
    // Sin worker la web anda igual (sin abrir sin conexión): no se le muestra un error a quien opera.
    return null;
  }

  const avisar = (worker: ServiceWorker) => alHaberVersionNueva(() => worker.postMessage(MENSAJE_ACTIVAR));

  if (registro.waiting && contenedor.controller) avisar(registro.waiting);
  registro.addEventListener("updatefound", () => {
    const nuevo = registro.installing;
    if (!nuevo) return;
    nuevo.addEventListener("statechange", () => {
      // Sin controlador es la primera instalación, no una versión nueva.
      if (nuevo.state === "installed" && contenedor.controller) avisar(nuevo);
    });
  });

  // Sin red, update() rechaza: no es un error para quien opera, se vuelve a intentar en la próxima.
  const buscar = () => {
    registro.update().catch(() => {});
  };
  ventana?.addEventListener("online", buscar);
  setInterval(buscar, intervalo);
  return registro;
}
