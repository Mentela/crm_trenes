import { createRootRoute, createRoute, createRouter, notFound } from "@tanstack/react-router";
import { moduloPorSlug } from "./logica/catalogo.ts";
import { NoEncontrada } from "./paginas/NoEncontrada.tsx";
import { PaginaModulo } from "./paginas/PaginaModulo.tsx";
import { Panorama } from "./paginas/Panorama.tsx";
import { SistemaDeDiseno } from "./paginas/SistemaDeDiseno.tsx";
import { Shell } from "./shell/Shell.tsx";

// Rutas por código (sin generador): cada módulo que se habilite suma acá su subárbol bajo /modulos/<slug>.

const raiz = createRootRoute({ component: Shell, notFoundComponent: NoEncontrada });

const panorama = createRoute({ getParentRoute: () => raiz, path: "/", component: Panorama });

const modulo = createRoute({
  getParentRoute: () => raiz,
  path: "/modulos/$slug",
  beforeLoad: ({ params }) => {
    if (!moduloPorSlug(params.slug)) throw notFound();
  },
  component: PaginaModulo,
});

const sistemaDeDiseno = createRoute({
  getParentRoute: () => raiz,
  path: "/sistema-de-diseno",
  component: SistemaDeDiseno,
});

export const router = createRouter({
  routeTree: raiz.addChildren([panorama, modulo, sistemaDeDiseno]),
  defaultNotFoundComponent: NoEncontrada,
  scrollRestoration: true,
});

declare module "@tanstack/react-router" {
  interface Register {
    router: typeof router;
  }
}
