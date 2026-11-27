// Pantallas del módulo de bienes (ADR 0010). `apps/web` las monta bajo `/modulos/bienes` con lo que se exporta acá;
// mientras no haya páginas, la web muestra la ficha del módulo. Las suman las tareas de pantallas del inventario y de
// la capa geográfica, con `definirPaginas` de `@crm/ui`.
import { definirPaginas } from "@crm/ui";

export const paginas = definirPaginas([]);
