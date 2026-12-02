import { AccesoDeSoloLectura, Avisos, exigirEscritura } from "@crm/ui";
import {
  createRootRouteWithContext,
  createRoute,
  createRouter,
  ErrorComponent,
  type ErrorComponentProps,
  getRouteApi,
  lazyRouteComponent,
  notFound,
  Outlet,
  redirect,
  useNavigate,
} from "@tanstack/react-router";
import { useEffect } from "react";
import { moduloPorSlug } from "./logica/catalogo.ts";
import type { Ancho, DeclaracionDeRuta } from "./logica/migas.ts";
import { MODULOS_CON_PANTALLAS, rutasDeModulos } from "./modulos.ts";
import { PantallaAcceso, PantallaRetorno } from "./paginas/Acceso.tsx";
import { NoEncontrada } from "./paginas/NoEncontrada.tsx";
import { FichaDeModulo, PaginaModulo } from "./paginas/PaginaModulo.tsx";
import { Panorama } from "./paginas/Panorama.tsx";
import { RegistroNuevo } from "./paginas/RegistroNuevo.tsx";
import { SoloLecturaDeModulo } from "./paginas/SoloLectura.tsx";
import { AvisoDeVersion } from "./pwa/avisos.tsx";
import { accesoPorVencimiento, exigirSesion } from "./sesion/guardas.ts";
import { rutaDeRetorno } from "./sesion/retorno.ts";
import { MOTIVOS_DE_ACCESO, type MotivoDeAcceso, type Sesion } from "./sesion/sesion.ts";
import { ProgresoDeNavegacion } from "./shell/BarraDeProgreso.tsx";
import { Shell } from "./shell/Shell.tsx";

// Rutas por código (sin generador). Las pantallas sin sesión cuelgan de la raíz; todo lo demás, del layout `_app`,
// que exige sesión. Las páginas de los módulos no se escriben acá: el montaje (modulos.ts, ADR 0010) suma el subárbol
// /modulos/<slug> de cada módulo con pantallas, con su guarda de escritura; los demás muestran su ficha en
// /modulos/$slug. Cada ruta con pantalla declara en `staticData` su tramo de las migas y su ancho (lectura, el de
// siempre, o completo para tablas, mapas y tableros); los lee la shell (logica/migas.ts).

export type ContextoDeRutas = { sesion: Sesion };

/**
 * La raíz de todas las pantallas, con o sin sesión: la barra de progreso de navegación arriba y la pila de avisos
 * abajo a la derecha (T0-35), montadas una sola vez.
 */
function Raiz() {
  return (
    <>
      <ProgresoDeNavegacion />
      <Outlet />
      <Avisos />
      <AvisoDeVersion />
    </>
  );
}

const raiz = createRootRouteWithContext<ContextoDeRutas>()({ component: Raiz });

// ---------- Sin sesión ----------

type BusquedaDeAcceso = { motivo?: MotivoDeAcceso; volver?: string };

const acceso = createRoute({
  getParentRoute: () => raiz,
  path: "/acceso",
  validateSearch: (busqueda: Record<string, unknown>): BusquedaDeAcceso => ({
    ...(MOTIVOS_DE_ACCESO.includes(busqueda.motivo as MotivoDeAcceso)
      ? { motivo: busqueda.motivo as MotivoDeAcceso }
      : {}),
    ...(typeof busqueda.volver === "string" ? { volver: busqueda.volver } : {}),
  }),
  // Con sesión, el acceso no tiene nada que ofrecer: directo a donde iba.
  beforeLoad: ({ context, search }) => {
    if (context.sesion.usuario()) throw redirect({ href: rutaDeRetorno(search.volver), replace: true });
  },
  component: RutaDeAcceso,
});

const apiDeAcceso = getRouteApi("/acceso");

function RutaDeAcceso() {
  const { motivo, volver } = apiDeAcceso.useSearch();
  const { sesion } = apiDeAcceso.useRouteContext();
  // Reintentar el cierre vuelve a Keycloak; si sigue sin responder, la pantalla lo dice.
  const reintentarCierre = async () => {
    if ((await sesion.salir()) === "local") throw new Error("El acceso único no respondió al cierre de sesión");
  };
  return (
    <PantallaAcceso
      motivo={motivo}
      volver={volver}
      alIngresar={() => sesion.ingresar(volver)}
      alReintentarCierre={reintentarCierre}
    />
  );
}

const retorno = createRoute({
  getParentRoute: () => raiz,
  path: "/acceso/retorno",
  component: RutaDeRetorno,
});

const apiDeRetorno = getRouteApi("/acceso/retorno");

/** Vuelta de Keycloak: canjea el código (PKCE) y sigue a la ruta guardada, sin dejar el código en el historial. */
function RutaDeRetorno() {
  const { sesion } = apiDeRetorno.useRouteContext();
  const navegar = useNavigate();
  useEffect(() => {
    sesion
      .completarIngreso(window.location.href)
      .then((ruta) => navegar({ href: ruta, replace: true }))
      .catch(() => navegar({ to: "/acceso", search: { motivo: "error" }, replace: true }));
  }, [sesion, navegar]);
  return <PantallaRetorno />;
}

// ---------- Con sesión ----------

const app = createRoute({
  getParentRoute: () => raiz,
  id: "_app",
  beforeLoad: ({ context, location }) => exigirSesion(context.sesion, location),
  component: Shell,
  notFoundComponent: NoEncontrada,
});

const panorama = createRoute({
  getParentRoute: () => app,
  path: "/",
  staticData: { miga: "Panorama", ancho: "completo" },
  component: Panorama,
});

const modulo = createRoute({
  getParentRoute: () => app,
  path: "/modulos/$slug",
  staticData: { miga: (params) => (params.slug ? moduloPorSlug(params.slug)?.nombre : undefined) },
  beforeLoad: ({ params }) => {
    if (!moduloPorSlug(params.slug)) throw notFound();
  },
  component: Outlet,
  // El módulo que no existe se resuelve acá, dentro de la shell (si sube a `_app`, reemplaza el marco entero).
  notFoundComponent: NoEncontrada,
});

const fichaDeModulo = createRoute({ getParentRoute: () => modulo, path: "/", component: PaginaModulo });

/** Ruta de escritura: la guarda por rol deja afuera a la CNRT (REQ-PLA-006) y muestra «solo lectura». */
const registroNuevo = createRoute({
  getParentRoute: () => modulo,
  path: "/nuevo",
  staticData: { miga: "Nuevo registro" },
  beforeLoad: ({ context }) => exigirEscritura(context.sesion.usuario()),
  component: RegistroNuevo,
  errorComponent: ErrorDeEscritura,
});

function ErrorDeEscritura({ error }: ErrorComponentProps) {
  const { slug } = getRouteApi("/_app/modulos/$slug/nuevo").useParams();
  if (!(error instanceof AccesoDeSoloLectura)) return <ErrorComponent error={error} />;
  return <SoloLecturaDeModulo slug={slug} />;
}

const sistemaDeDiseno = createRoute({
  getParentRoute: () => app,
  path: "/sistema-de-diseno",
  staticData: { miga: "Sistema de diseño" },
  // Página de referencia, pesada y de visita ocasional: su código baja recién al entrar (y la barra de progreso lo
  // acompaña si tarda).
  component: lazyRouteComponent(() => import("./paginas/SistemaDeDiseno.tsx"), "SistemaDeDiseno"),
});

/** Cualquier otra dirección: «no encontramos esta página», dentro de la shell y con sesión. */
const otra = createRoute({
  getParentRoute: () => app,
  path: "$",
  staticData: { miga: "Página no encontrada" },
  component: NoEncontrada,
});

/**
 * Las páginas de los módulos con pantallas (ADR 0010); sin portada propia, `/modulos/<slug>` muestra la ficha. Sus
 * caminos salen de los descriptores en tiempo de ejecución, así que no entran al tipo del árbol (`never[]`): si
 * entraran como `AnyRoute`, el router perdería los tipos de todas las demás rutas. Se enlazan con `/modulos/$slug`.
 */
const modulosMontados = rutasDeModulos(app, MODULOS_CON_PANTALLAS, { portada: FichaDeModulo }) as never[];

export const router = createRouter({
  routeTree: raiz.addChildren([
    acceso,
    retorno,
    app.addChildren([
      panorama,
      modulo.addChildren([fichaDeModulo, registroNuevo]),
      ...modulosMontados,
      sistemaDeDiseno,
      otra,
    ]),
  ]),
  // La sesión real la pasa main.tsx a RouterProvider.
  context: { sesion: undefined as unknown as Sesion },
  defaultNotFoundComponent: NoEncontrada,
  scrollRestoration: true,
});

/** Cuando la sesión vence con alguien adentro, la web vuelve al acceso y guarda dónde estaba. */
export function alVencerLaSesion(): Promise<void> {
  return router.navigate({ ...accesoPorVencimiento(router.state.location.href), replace: true });
}

declare module "@tanstack/react-router" {
  interface Register {
    router: typeof router;
  }
  interface StaticDataRouteOption {
    miga?: DeclaracionDeRuta["miga"];
    antecesoras?: DeclaracionDeRuta["antecesoras"];
    ancho?: Ancho;
  }
}
