// Pantallas del módulo de red ferroviaria (ADR 0010). `apps/web` las monta bajo `/modulos/red` con lo que se exporta
// acá: la tira del ramal a una fecha (portada del módulo), la ficha de una ubicación (ramal y km a una fecha), el mapa
// de la red (la capa de la concesión con el estado de cada tramo) y el informe de carga (las importaciones de los
// listados del pliego, el informe de cada una y lo que falta relevar). Todas son de lectura (la CNRT las ve); cada
// componente se carga recién cuando alguien visita su página.
import { definirPaginas } from "@crm/ui";
import { importacionDeLaRuta } from "./carga.ts";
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
  {
    ruta: "/mapa",
    miga: "Mapa de la red",
    ancho: "completo",
    permiso: "leer",
    componente: () => import("./Mapa.tsx"),
  },
  {
    ruta: "/carga",
    miga: "Informe de carga",
    ancho: "completo",
    permiso: "leer",
    componente: () => import("./Carga.tsx"),
  },
  {
    ruta: "/carga/$importacionId",
    miga: (params) => {
      const id = importacionDeLaRuta(params);
      return id ? `Importación ${id}` : "Informe de una importación";
    },
    ancho: "completo",
    permiso: "leer",
    componente: () => import("./InformeDeImportacion.tsx"),
  },
]);
