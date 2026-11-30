// Montaje de las pantallas de sucesos en los tests de componentes (jsdom): la sesión y el alcance de @crm/ui, un
// cliente de TanStack Query sin reintentos y un cliente HTTP que responde lo que dice el test (la API no corre acá; las
// rutas se prueban contra la base en `src/http/`). Cada pedido queda anotado con su método y su cuerpo.
import {
  type AlcancePermitido,
  type FuenteDeSesion,
  type Pedir,
  ProveedorAlcance,
  ProveedorSesion,
  SIN_RESTRICCION,
} from "@crm/ui";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render } from "@testing-library/react";
import type { ReactElement } from "react";

export const TODO: AlcancePermitido = { lineas: SIN_RESTRICCION, ramales: SIN_RESTRICCION };

/** Una respuesta JSON de la API. */
export const json = (cuerpo: unknown, estado = 200) =>
  new Response(JSON.stringify(cuerpo), {
    status: estado,
    headers: { "content-type": estado < 400 ? "application/json" : "application/problem+json" },
  });

/** Un pedido que nunca termina: la página queda cargando. */
export const nunca = () => new Promise<Response>(() => {});

export type Pedido = { metodo: string; ruta: string; cuerpo: unknown };
export type Responder = (pedido: Pedido) => Response | Promise<Response>;

export function montar(
  pagina: (cliente: Pedir) => ReactElement,
  responder: Responder,
  permitido: AlcancePermitido = TODO,
) {
  const pedidos: Pedido[] = [];
  const cliente: Pedir = async (ruta, init) => {
    const pedido = {
      metodo: init?.method ?? "GET",
      ruta,
      cuerpo: typeof init?.body === "string" ? JSON.parse(init.body) : undefined,
    };
    pedidos.push(pedido);
    return responder(pedido);
  };
  // Las lecturas de la sesión devuelven siempre el mismo objeto (useSyncExternalStore las compara por referencia).
  const usuario = {
    id: "u-cct",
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
        <QueryClientProvider client={consultas}>{pagina(cliente)}</QueryClientProvider>
      </ProveedorAlcance>
    </ProveedorSesion>,
  );
  return { ...resultado, pedidos, escrituras: () => pedidos.filter((p) => p.metodo !== "GET") };
}
