// Service worker de la web (T1-68, ADR 0005). Lo construye el plugin `serviceWorker` de vite.config.ts como /sw.js,
// con la versión y la lista de la cáscara antepuestas (precache.ts). Solo en el build: en desarrollo no se registra.
//
// - Al instalar guarda la cáscara entera de su versión en una caché propia; si falta un archivo, no se instala (una
//   versión a medias no abre sin conexión).
// - No se activa solo cuando ya hay otra versión controlando: espera el «activar» de la página (aviso de versión
//   nueva) y recién ahí borra las cachés de las versiones anteriores. La primera instalación toma el control enseguida.
// - Los pedidos a la API, los que no son GET y los de otros orígenes no los toca (estrategia.ts).
//
// No importa nada de la web: este archivo sale en su propio bundle y no puede depender de los chunks de la página.

import { esCacheDeLaCascara, estrategiaPara, MENSAJE_ACTIVAR, nombreDeCache } from "./estrategia.ts";

// Tipos mínimos del ámbito del worker: el tsconfig de la web es de DOM (las libs DOM y WebWorker no conviven).
type EventoExtensible = Event & { waitUntil(promesa: Promise<unknown>): void };
type EventoDeFetch = EventoExtensible & { request: Request; respondWith(respuesta: Promise<Response>): void };
type EventoDeMensaje = EventoExtensible & { data: unknown };
type AmbitoDelWorker = {
  __CRM_PWA__?: { version: string; archivos: string[] };
  location: Location;
  registration: { active: unknown };
  clients: { claim(): Promise<void> };
  skipWaiting(): Promise<void>;
  addEventListener(tipo: "install" | "activate", oyente: (evento: EventoExtensible) => void): void;
  addEventListener(tipo: "fetch", oyente: (evento: EventoDeFetch) => void): void;
  addEventListener(tipo: "message", oyente: (evento: EventoDeMensaje) => void): void;
};

const ambito = self as unknown as AmbitoDelWorker;
const datos = ambito.__CRM_PWA__ ?? { version: "sin-version", archivos: [] };
const CACHE = nombreDeCache(datos.version);
const CASCARA = "/";

ambito.addEventListener("install", (evento) => {
  evento.waitUntil(
    (async () => {
      const cache = await caches.open(CACHE);
      // `reload`: la cáscara se baja del servidor, no de la caché HTTP del navegador (no mezcla versiones).
      await cache.addAll(datos.archivos.map((ruta) => new Request(ruta, { cache: "reload" })));
      // Sin otra versión activa, es la primera instalación: no hay nada que mezclar.
      if (!ambito.registration.active) await ambito.skipWaiting();
    })(),
  );
});

ambito.addEventListener("activate", (evento) => {
  evento.waitUntil(
    (async () => {
      const nombres = await caches.keys();
      await Promise.all(nombres.filter((n) => esCacheDeLaCascara(n) && n !== CACHE).map((n) => caches.delete(n)));
      await ambito.clients.claim();
    })(),
  );
});

ambito.addEventListener("message", (evento) => {
  const mensaje = evento.data as { tipo?: unknown } | null;
  if (mensaje?.tipo === MENSAJE_ACTIVAR.tipo) void ambito.skipWaiting();
});

async function desdeLaCache(ruta: Request | string, pedido: Request): Promise<Response> {
  const cache = await caches.open(CACHE);
  // `ignoreVary`: los servidores marcan «Vary: Accept-Encoding» y el pedido de la página no coincide en ese
  // encabezado con el que guardó el worker; la versión es la misma (la caché es de una sola versión).
  const guardada = await cache.match(ruta, { ignoreVary: true });
  return guardada ?? fetch(pedido);
}

ambito.addEventListener("fetch", (evento) => {
  const pedido = evento.request;
  const estrategia = estrategiaPara(pedido, ambito.location.origin);
  if (estrategia === "red") return;
  // La navegación abre la cáscara de esta versión: el router de la web resuelve la ruta (también sin conexión).
  evento.respondWith(desdeLaCache(estrategia === "cascara" ? CASCARA : pedido, pedido));
});
