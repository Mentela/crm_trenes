// Pantallas del módulo de ambiente (ADR 0010). `apps/web` las monta bajo `/modulos/ambiente` con lo que se exporta
// acá. La app de campo de la línea de base (T1-55): la portada del relevamiento y la captura de puntos y de pasivos
// con fotos, que funcionan sin conexión con la cola de @crm/ui. Son de escritura: la CNRT no las ve (técnico 10.2).
// Cada componente se carga recién cuando alguien visita su página.
import { definirPaginas } from "@crm/ui";

export const paginas = definirPaginas([
  {
    ruta: "/campo",
    miga: "Relevamiento de campo",
    ancho: "lectura",
    permiso: "escribir",
    componente: () => import("./Campo.tsx"),
  },
  {
    ruta: "/campo/punto",
    miga: "Capturar punto",
    ancho: "lectura",
    permiso: "escribir",
    componente: () => import("./Captura.tsx").then((m) => ({ default: m.CapturaDePunto })),
  },
  {
    ruta: "/campo/pasivo",
    miga: "Capturar pasivo",
    ancho: "lectura",
    permiso: "escribir",
    componente: () => import("./Captura.tsx").then((m) => ({ default: m.CapturaDePasivo })),
  },
]);
