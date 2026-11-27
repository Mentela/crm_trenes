// Pantallas del módulo de bienes (ADR 0010). `apps/web` las monta bajo `/modulos/bienes` con lo que se exporta acá:
// el inventario a una fecha (portada del módulo), el relevamiento de los bienes transferidos y la capa geográfica.
// Todas son de lectura (la CNRT las ve); cada componente se carga recién cuando alguien visita su página.
import { definirPaginas } from "@crm/ui";

export const paginas = definirPaginas([
  {
    ruta: "/",
    miga: "Inventario",
    ancho: "completo",
    permiso: "leer",
    componente: () => import("./Inventario.tsx"),
  },
  {
    ruta: "/relevamiento",
    miga: "Relevamiento",
    ancho: "completo",
    permiso: "leer",
    componente: () => import("./Relevamiento.tsx"),
  },
  {
    ruta: "/capa",
    miga: "Capa de bienes",
    ancho: "completo",
    permiso: "leer",
    componente: () => import("./Capa.tsx"),
  },
]);
