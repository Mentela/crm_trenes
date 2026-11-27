// Pantallas del módulo de ambiente (ADR 0010). `apps/web` las monta bajo `/modulos/ambiente` con lo que se exporta
// acá; mientras no haya páginas, la web muestra la ficha del módulo. Las suman las tareas de pantallas de la línea de
// base y del SGAS, con `definirPaginas` de `@crm/ui`.
import { definirPaginas } from "@crm/ui";

export const paginas = definirPaginas([]);
