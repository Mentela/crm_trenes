// Montaje de las pantallas de campo en los tests de componentes (jsdom): la sesión y el alcance de @crm/ui, un
// cliente de TanStack Query sin reintentos, una cola sin conexión sobre una IndexedDB nueva de `fake-indexeddb` y
// `fetch` reemplazado por las respuestas del test (la API no corre acá; las rutas se prueban contra la base en
// `src/http/`). Cada pedido queda anotado con su método, su cuerpo y sus encabezados.
import {
  type AlcancePermitido,
  type ColaSinConexion,
  crearColaSinConexion,
  type FuenteDeSesion,
  ProveedorAlcance,
  ProveedorSesion,
  SIN_RESTRICCION,
  type UsuarioWeb,
} from "@crm/ui";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, render } from "@testing-library/react";
import { IDBFactory } from "fake-indexeddb";
import type { ReactElement } from "react";
import { vi } from "vitest";

export const TODO: AlcancePermitido = { lineas: SIN_RESTRICCION, ramales: SIN_RESTRICCION };

export const CUADRILLA: UsuarioWeb = {
  id: "u-cuadrilla",
  nombre: "Cuadrilla de ambiente",
  empresa: "concesionaria",
  roles: ["concesionario"],
};

/** Una respuesta JSON de la API. */
export const json = (cuerpo: unknown, estado = 200) =>
  new Response(JSON.stringify(cuerpo), {
    status: estado,
    headers: { "content-type": estado < 400 ? "application/json" : "application/problem+json" },
  });

/** Un pedido que nunca termina: la página queda cargando. */
export const nunca = () => new Promise<Response>(() => {});

/** Sin red: así rechaza fetch cuando no hay señal. */
export const sinRed = () => Promise.reject(new TypeError("Failed to fetch"));

export type Pedido = { url: URL; metodo: string; cuerpo: unknown; encabezados: Headers };
export type Responder = (pedido: Pedido) => Response | Promise<Response>;

/** Cambia lo que dice el navegador sobre la conexión (`navigator.onLine`). */
export function conConexion(enLinea: boolean) {
  vi.spyOn(navigator, "onLine", "get").mockReturnValue(enLinea);
}

export function nuevaCola(): ColaSinConexion {
  return crearColaSinConexion({ indexedDB: new IDBFactory() });
}

export function montar(
  pagina: (cola: ColaSinConexion) => ReactElement,
  responder: Responder,
  { permitido = TODO, cola = nuevaCola() }: { permitido?: AlcancePermitido; cola?: ColaSinConexion } = {},
) {
  const pedidos: Pedido[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (ruta: RequestInfo | URL, init?: RequestInit) => {
      const texto = typeof init?.body === "string" ? init.body : null;
      const pedido: Pedido = {
        url: new URL(String(ruta), "http://crm.test"),
        metodo: init?.method ?? "GET",
        cuerpo: texto ? JSON.parse(texto) : null,
        encabezados: new Headers(init?.headers),
      };
      pedidos.push(pedido);
      return responder(pedido);
    }),
  );
  let alcance = permitido;
  const oyentes = new Set<() => void>();
  const sesion: FuenteDeSesion = {
    usuario: () => CUADRILLA,
    alcancePermitido: () => alcance,
    suscribir: (oyente) => {
      oyentes.add(oyente);
      return () => oyentes.delete(oyente);
    },
  };
  /** Le cambian el alcance con la pantalla abierta: así llega al renovarse el token. */
  const cambiarAlcance = (nuevo: AlcancePermitido) =>
    act(() => {
      alcance = nuevo;
      for (const oyente of oyentes) oyente();
    });
  const consultas = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const resultado = render(
    <ProveedorSesion sesion={sesion}>
      <ProveedorAlcance>
        <QueryClientProvider client={consultas}>{pagina(cola)}</QueryClientProvider>
      </ProveedorAlcance>
    </ProveedorSesion>,
  );
  return { ...resultado, pedidos, cola, cambiarAlcance, escrituras: () => pedidos.filter((p) => p.metodo !== "GET") };
}
