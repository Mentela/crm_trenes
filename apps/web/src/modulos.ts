// Montaje de las pantallas de los módulos (ADR 0010). Cada módulo con pantallas exporta sus páginas desde
// `modulos/<m>/src/web/index.ts` como descriptores (`definirPaginas` de @crm/ui) y se suma a MODULOS_CON_PANTALLAS
// con su slug del catálogo. La web registra cada página bajo `/modulos/<slug>`, con su tramo de las migas, su ancho
// y la guarda de su permiso, y carga su código recién cuando alguien la visita. El módulo no conoce el router ni la
// web; la web no conoce sus pantallas.

import { paginas as paginasDeAmbiente } from "@crm/ambiente/web";
import { paginas as paginasDeBienes } from "@crm/bienes/web";
import { paginas as paginasDeRed } from "@crm/red-ferroviaria/web";
import { paginasDelModulo as paginasDeSucesos } from "@crm/sucesos/web";
import {
  AccesoDeSoloLectura,
  type ColaSinConexion,
  type DescriptorDePagina,
  exigirEscritura,
  type ParametrosDeRuta,
  type PropsDePagina,
  type UsuarioWeb,
} from "@crm/ui";
import {
  type AnyRoute,
  createRoute,
  ErrorComponent,
  type ErrorComponentProps,
  lazyRouteComponent,
  Outlet,
  useParams,
} from "@tanstack/react-router";
import { type ComponentType, createElement, type ReactElement } from "react";
import { moduloPorSlug } from "./logica/catalogo.ts";
import type { PaginaAntecesora } from "./logica/migas.ts";
import { SoloLecturaDeModulo } from "./paginas/SoloLectura.tsx";
import { colaDeLaWeb } from "./pwa/cola.ts";

export type ModuloConPantallas = {
  /** El slug del módulo en el catálogo (`logica/catalogo.ts`): sus páginas cuelgan de `/modulos/<slug>`. */
  slug: string;
  paginas: readonly DescriptorDePagina[];
};

/**
 * Los módulos cuyas pantallas monta la web. Un módulo se suma cuando tiene su `src/web`: `{ slug, paginas }`, importando
 * sus páginas de `@crm/<módulo>/web`, y su e2e entra en `apps/web/e2e`. Mientras un módulo no está, `/modulos/<slug>`
 * muestra su ficha.
 */
export const MODULOS_CON_PANTALLAS: readonly ModuloConPantallas[] = [
  // Tira del ramal a una fecha (portada), ficha de una ubicación por ramal y km, mapa de la red e informe de carga
  // (T1-16, T1-17, T1-63). Todas de lectura: la CNRT las ve.
  { slug: "red", paginas: paginasDeRed },
  // Inventario a una fecha (portada), relevamiento de los bienes transferidos y capa geográfica (T1-45, T1-67).
  { slug: "bienes", paginas: paginasDeBienes },
  // App de campo de la línea de base: relevamiento y captura de puntos y pasivos sin conexión (T1-55, T1-69). Sin
  // portada propia: /modulos/ambiente sigue mostrando la ficha del módulo.
  { slug: "ambiente", paginas: conLaCola(paginasDeAmbiente, colaDeLaWeb) },
  // Todas las páginas del módulo (`paginasDelModulo`, montadas por T1-66): el tablero de portada (T1-38), el aviso nuevo
  // (T1-26), el detalle (T1-37), el expediente (T1-39) y las consultas del parte, el registro y el plan (T1-40). Solo el
  // aviso es de escritura: la CNRT ve todo lo demás y en el aviso, «solo lectura» (técnico 10.2).
  { slug: "sucesos", paginas: paginasDeSucesos },
];

/**
 * Las páginas que capturan sin conexión reciben la cola de la web como prop `cola` (T1-55 la acepta). Así una sola
 * cola por pestaña guarda, muestra y reenvía lo pendiente: la misma que escucha la reconexión en main.tsx, la que
 * cuenta la franja «Sin conexión» y la que se vacía al cerrar la sesión. Con una cola por módulo, dos instancias
 * mandarían el mismo pendiente a la vez al volver la señal y cada una avisaría solo a sus pantallas.
 */
export function conLaCola(
  paginas: readonly DescriptorDePagina[],
  cola: ColaSinConexion,
): readonly DescriptorDePagina[] {
  return paginas.map((pagina) => ({
    ...pagina,
    componente: async () => {
      const { default: Pagina } = await pagina.componente();
      const ConCola = Pagina as ComponentType<PropsDePagina & { cola: ColaSinConexion }>;
      return { default: (props: PropsDePagina) => createElement(ConCola, { ...props, cola }) };
    },
  }));
}

/** Una página del módulo que la ficha puede enlazar: sin parámetros en la ruta y con un tramo de migas fijo. */
export type PaginaDeLaFicha = { href: string; titulo: string; escritura: boolean };

export type OpcionesDeMontaje = {
  /**
   * Lo que se ve en `/modulos/<slug>` si el módulo no declara su página `/` (la ficha del módulo), con las páginas que
   * puede enlazar: así se llega a ellas desde la navegación.
   */
  portada: ComponentType<{ slug: string; paginas: readonly PaginaDeLaFicha[] }>;
};

function paginasDeLaFicha(slug: string, paginas: readonly DescriptorDePagina[]): PaginaDeLaFicha[] {
  return paginas.flatMap((p) =>
    p.ruta.includes("$") || typeof p.miga !== "string"
      ? []
      : [
          {
            href: `/modulos/${slug}${p.ruta === "/" ? "" : p.ruta}`,
            titulo: p.miga,
            escritura: p.permiso === "escribir",
          },
        ],
  );
}

/** Lo que el montaje lee del contexto del router: el usuario de la sesión, para la guarda de escritura. */
type ContextoDeMontaje = { sesion: { usuario: () => UsuarioWeb | null } };

/**
 * Las rutas de los módulos con pantallas, para colgar de `padre` (el layout con sesión). Cada módulo es una ruta
 * estática `/modulos/<slug>`, que el router prefiere a la ficha genérica `/modulos/$slug`.
 */
export function rutasDeModulos(
  padre: AnyRoute,
  modulos: readonly ModuloConPantallas[],
  opciones: OpcionesDeMontaje,
): AnyRoute[] {
  const vistos = new Set<string>();
  return modulos.map(({ slug, paginas }) => {
    const modulo = moduloPorSlug(slug);
    if (!modulo) throw new Error(`el módulo "${slug}" no está en el catálogo de la web (logica/catalogo.ts)`);
    if (vistos.has(slug)) throw new Error(`el módulo "${slug}" se monta dos veces`);
    vistos.add(slug);

    const raizDelModulo = createRoute({
      getParentRoute: () => padre,
      path: `/modulos/${slug}`,
      staticData: { miga: modulo.nombre },
      component: Outlet,
    });
    const hijas: AnyRoute[] = paginas.map((pagina) =>
      rutaDePagina(raizDelModulo, slug, pagina, antecesorasDe(slug, pagina, paginas)),
    );
    if (!paginas.some((p) => p.ruta === "/")) {
      const Portada = opciones.portada;
      const enlaces = paginasDeLaFicha(slug, paginas);
      hijas.push(
        createRoute({
          getParentRoute: () => raizDelModulo,
          path: "/",
          component: () => createElement(Portada, { slug, paginas: enlaces }),
        }),
      );
    }
    return raizDelModulo.addChildren(hijas) as unknown as AnyRoute;
  });
}

/**
 * Las páginas del mismo módulo de las que cuelga una página: aquellas cuya ruta completa es el comienzo de la suya
 * (`/$id` para `/$id/expediente`), de la más corta a la más larga. Las migas pasan por ellas y la vuelta del teléfono
 * lleva a la más cercana (T1-160). La portada (`/`) no cuenta: su tramo ya reemplaza al del módulo.
 */
function antecesorasDe(
  slug: string,
  pagina: DescriptorDePagina,
  paginas: readonly DescriptorDePagina[],
): PaginaAntecesora[] {
  return paginas
    .filter((otra) => otra.ruta !== "/" && pagina.ruta.startsWith(`${otra.ruta.replace(/\/+$/, "")}/`))
    .sort((a, b) => a.ruta.length - b.ruta.length)
    .map((otra) => ({ ruta: `/modulos/${slug}${otra.ruta}`, miga: otra.miga }));
}

function rutaDePagina(
  padre: AnyRoute,
  slug: string,
  pagina: DescriptorDePagina,
  antecesoras: readonly PaginaAntecesora[],
): AnyRoute {
  const escritura = pagina.permiso === "escribir";
  return createRoute({
    getParentRoute: () => padre,
    path: pagina.ruta,
    staticData: { miga: pagina.miga, ancho: pagina.ancho, ...(antecesoras.length > 0 ? { antecesoras } : {}) },
    // Comodidad de interfaz: la API vuelve a autorizar cada pedido (técnico 10.2, REQ-PLA-006).
    ...(escritura
      ? {
          beforeLoad: ({ context }: { context: unknown }) =>
            exigirEscritura((context as ContextoDeMontaje).sesion.usuario()),
          errorComponent: (props: ErrorComponentProps) => createElement(ErrorDeEscritura, { ...props, slug }),
        }
      : {}),
    component: componenteDiferido(pagina),
  }) as unknown as AnyRoute;
}

/**
 * El componente de la página, cargado recién al visitarla (el router espera la carga y la barra de progreso lo
 * acompaña). Recibe los parámetros de su ruta como `params`, sin importar el router.
 */
function componenteDiferido(pagina: DescriptorDePagina) {
  return lazyRouteComponent(async () => {
    const { default: Pagina } = await pagina.componente();
    // Se define una sola vez por página: lazyRouteComponent guarda la carga y devuelve siempre este componente.
    // biome-ignore lint/correctness/noComponentHookFactories: envuelve una sola vez el componente que recién se cargó.
    function PaginaMontada() {
      const params = useParams({ strict: false }) as ParametrosDeRuta;
      return createElement(Pagina, { params });
    }
    return { default: PaginaMontada };
  });
}

/** Quien no escribe (la CNRT) ve «solo lectura» en lugar de la página, con la vuelta a la portada del módulo. */
function ErrorDeEscritura({ slug, ...props }: ErrorComponentProps & { slug: string }): ReactElement {
  if (!(props.error instanceof AccesoDeSoloLectura)) return createElement(ErrorComponent, props);
  return createElement(SoloLecturaDeModulo, { slug });
}
