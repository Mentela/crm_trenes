// Qué hace el service worker con cada pedido (T1-68, ADR 0005). Lógica pura: la usa sw.ts y se prueba sin navegador.
//
// - «red»: no lo toca (el navegador lo resuelve como si no hubiera worker). Siempre para la API: un dato del CRM
//   nunca sale de la caché del worker, así nadie ve un plazo o un estado viejo creyendo que es el actual.
// - «cascara»: una navegación dentro del sitio abre el index.html de la versión instalada (el router resuelve la ruta).
// - «estatico»: un archivo del sitio sale de la caché de la versión; si no está ahí, de la red, sin guardarlo.

export type Estrategia = "red" | "cascara" | "estatico";

/** Lo que el worker necesita de un `Request` (así se prueba con objetos simples). */
export type PedidoDelWorker = { url: string; method: string; mode: string };

const PREFIJO_DE_CACHE = "crm-cascara-";

/** La API del mismo sitio (apps/web la pide bajo /api, vite.config.ts). */
function esDeLaApi(camino: string): boolean {
  return camino === "/api" || camino.startsWith("/api/");
}

export function estrategiaPara(pedido: PedidoDelWorker, origen: string): Estrategia {
  if (pedido.method !== "GET") return "red";
  let url: URL;
  try {
    url = new URL(pedido.url);
  } catch {
    return "red";
  }
  // Keycloak, mapas y cualquier otro origen: el worker no se mete (ni con los tokens ni con sus cachés).
  if (url.origin !== origen) return "red";
  // ADR 0005 / T1-68: los pedidos a la API nunca se sirven desde la caché del service worker.
  if (esDeLaApi(url.pathname)) return "red";
  return pedido.mode === "navigate" ? "cascara" : "estatico";
}

/** Una caché por versión: la anterior queda entera hasta que la nueva se activa (sin mezclar archivos). */
export function nombreDeCache(version: string): string {
  return `${PREFIJO_DE_CACHE}${version}`;
}

/** Las cachés que creó este worker (en cualquier versión): las que no son la vigente se borran al activar. */
export function esCacheDeLaCascara(nombre: string): boolean {
  return nombre.startsWith(PREFIJO_DE_CACHE);
}

/** Mensaje de la página al worker que espera: «activate ya» (lo manda el botón «Actualizar ahora»). */
export const MENSAJE_ACTIVAR = { tipo: "activar" } as const;
