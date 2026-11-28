// Pantallas del módulo de red ferroviaria (ADR 0010). `apps/web` las monta bajo `/modulos/red` con lo que se exporta
// acá: la tira del ramal a una fecha (portada del módulo) y la ficha de una ubicación (ramal y km a una fecha). Las dos
// son de lectura (la CNRT las ve); cada componente se carga recién cuando alguien visita su página. El mapa y el
// informe de carga los suma T1-17, con `definirPaginas` de `@crm/ui`.
import { definirPaginas } from "@crm/ui";
import { kmCorto, nombreDeRamal, parametrosDeFicha } from "./modelo.ts";

export const paginas = definirPaginas([
  {
    ruta: "/",
    miga: "Tira del ramal",
    ancho: "completo",
    permiso: "leer",
    componente: () => import("./Tira.tsx"),
  },
  {
    ruta: "/ficha/$fecha/$ramal/$km",
    miga: (params) => {
      const ubicacion = parametrosDeFicha(params);
      return ubicacion ? `${nombreDeRamal(ubicacion.ramal)} · km ${kmCorto(ubicacion.km)}` : "Ficha de ubicación";
    },
    ancho: "completo",
    permiso: "leer",
    componente: () => import("./PaginaDeFicha.tsx"),
  },
]);
