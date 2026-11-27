// Pantallas del módulo de sucesos (ADR 0010). `apps/web` las monta bajo `/modulos/sucesos` (T1-65) con lo que se
// exporta acá; mientras no haya páginas, la web muestra la ficha del módulo. Las suman las tareas de pantallas
// (aviso nuevo T1-26, detalle T1-37, tablero T1-38, expediente T1-39), con `definirPaginas` de `@crm/ui`.
import { definirPaginas } from "@crm/ui";

export const paginas = definirPaginas([]);
