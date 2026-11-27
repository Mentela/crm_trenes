// Montaje de las páginas de bienes en los tests de componentes (jsdom): la sesión y el alcance de @crm/ui, un cliente
// de TanStack Query sin reintentos y `fetch` reemplazado por las respuestas del test (la API no corre acá; las rutas
// se prueban contra la base en `src/http/`). Cada pedido queda anotado para comprobar los filtros que manda la página.
import {
  type AlcancePermitido,
  type FuenteDeSesion,
  ProveedorAlcance,
  ProveedorSesion,
  SIN_RESTRICCION,
} from "@crm/ui";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render } from "@testing-library/react";
import type { ReactElement } from "react";
import { vi } from "vitest";

export const TODO: AlcancePermitido = { lineas: SIN_RESTRICCION, ramales: SIN_RESTRICCION };

/** Una respuesta JSON de la API. */
export const json = (cuerpo: unknown, estado = 200) =>
  new Response(JSON.stringify(cuerpo), {
    status: estado,
    headers: { "content-type": estado < 400 ? "application/json" : "application/problem+json" },
  });

/** Un pedido que nunca termina: la página queda cargando. */
export const nunca = () => new Promise<Response>(() => {});

export type Responder = (url: URL) => Response | Promise<Response>;

export function montar(pagina: ReactElement, responder: Responder, permitido: AlcancePermitido = TODO) {
  const pedidos: URL[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (ruta: RequestInfo | URL) => {
      const url = new URL(String(ruta), "http://crm.test");
      pedidos.push(url);
      return responder(url);
    }),
  );
  // Las lecturas de la sesión devuelven siempre el mismo objeto (useSyncExternalStore las compara por referencia).
  const usuario = {
    id: "u-1",
    nombre: "Centro de Control",
    empresa: "concesionaria",
    roles: ["concesionario"] as const,
  };
  const sesion: FuenteDeSesion = {
    usuario: () => usuario,
    alcancePermitido: () => permitido,
    suscribir: () => () => {},
  };
  const consultas = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const resultado = render(
    <ProveedorSesion sesion={sesion}>
      <ProveedorAlcance>
        <QueryClientProvider client={consultas}>{pagina}</QueryClientProvider>
      </ProveedorAlcance>
    </ProveedorSesion>,
  );
  return { ...resultado, pedidos };
}
