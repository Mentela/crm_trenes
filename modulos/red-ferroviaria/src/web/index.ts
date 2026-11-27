// Pantallas del módulo de red ferroviaria (ADR 0010). `apps/web` las monta bajo `/modulos/<slug>` con lo que se
// exporta acá; mientras no haya páginas, la web muestra la ficha del módulo. Las suman las tareas de pantallas (tira
// y ficha T1-16, mapa e informe T1-17), con `definirPaginas` de `@crm/ui`.
import { definirPaginas } from "@crm/ui";

export const paginas = definirPaginas([]);
