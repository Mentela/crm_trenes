// Pantallas del módulo de sucesos (ADR 0010). `apps/web` las monta bajo `/modulos/sucesos` (T1-65) con lo que se
// exporta acá: por ahora el aviso nuevo (T1-26), que crea sucesos y por eso es de escritura (la CNRT no la ve: técnico
// 10.2). Las siguientes las suman las tareas de pantallas (detalle T1-37, tablero T1-38, expediente T1-39). Cada
// componente se carga recién cuando alguien visita su página.
import { definirPaginas } from "@crm/ui";

export const paginas = definirPaginas([
  {
    ruta: "/nuevo",
    miga: "Aviso nuevo",
    ancho: "completo",
    permiso: "escribir",
    componente: () => import("./AvisoNuevo.tsx"),
  },
]);
