// @vitest-environment jsdom
import { paginas as paginasDeBienes } from "@crm/bienes/web";
import { definirPaginas, type PropsDePagina, ProveedorSesion, type UsuarioWeb } from "@crm/ui";
import {
  createMemoryHistory,
  createRootRouteWithContext,
  createRoute,
  createRouter,
  Outlet,
  RouterProvider,
  useMatches,
} from "@tanstack/react-router";
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { anchoDeRuta, type Coincidencia, migasDeRuta } from "./logica/migas.ts";
import { MODULOS_CON_PANTALLAS, type ModuloConPantallas, rutasDeModulos } from "./modulos.ts";

afterEach(cleanup);

const concesionario: UsuarioWeb = {
  id: "1",
  nombre: "Centro de Control",
  empresa: "concesionaria",
  roles: ["concesionario"],
};
const cnrt: UsuarioWeb = { id: "4", nombre: "Inspección CNRT", empresa: "cnrt", roles: ["cnrt"] };

function Listado() {
  return <h1>Listado de sucesos</h1>;
}
function Expediente({ params }: PropsDePagina) {
  return <h1>Expediente {params.id}</h1>;
}
function Alta() {
  return <h1>Alta de suceso</h1>;
}

/** Un módulo de prueba con las tres formas de página: portada, con parámetro y de escritura. */
const sucesos: ModuloConPantallas = {
  slug: "sucesos",
  paginas: definirPaginas([
    { ruta: "/", miga: "Sucesos", ancho: "completo", permiso: "leer", componente: async () => ({ default: Listado }) },
    {
      ruta: "/expedientes/$id",
      miga: (p) => `Expediente ${p.id}`,
      ancho: "lectura",
      permiso: "leer",
      componente: async () => ({ default: Expediente }),
    },
    {
      ruta: "/nuevo",
      miga: "Nuevo suceso",
      ancho: "lectura",
      permiso: "escribir",
      componente: async () => ({ default: Alta }),
    },
  ]),
};

/** Lo mismo que muestra la shell: las migas y el ancho que resuelven las funciones de logica/migas.ts. */
function MarcoDePrueba() {
  const coincidencias: Coincidencia[] = useMatches({
    select: (cs) =>
      cs.map((c) => ({
        pathname: c.pathname,
        params: c.params as Record<string, string>,
        declaracion: c.staticData,
        noEncontrada: c.status === "notFound",
      })),
  });
  return (
    <>
      <nav aria-label="Migas">
        {migasDeRuta(coincidencias)
          .map((m) => m.texto)
          .join(" › ")}
      </nav>
      <main data-ancho={anchoDeRuta(coincidencias)}>
        <Outlet />
      </main>
    </>
  );
}

function Portada({ slug }: { slug: string }) {
  return <h1>Ficha de {slug}</h1>;
}

function montar(url: string, usuario: UsuarioWeb, modulos: readonly ModuloConPantallas[] = [sucesos]) {
  const raiz = createRootRouteWithContext<{ sesion: { usuario: () => UsuarioWeb | null } }>()({
    component: Outlet,
  });
  const app = createRoute({ getParentRoute: () => raiz, id: "_app", component: MarcoDePrueba });
  const router = createRouter({
    routeTree: raiz.addChildren([app.addChildren(rutasDeModulos(app, modulos, { portada: Portada }))]),
    history: createMemoryHistory({ initialEntries: [url] }),
    context: { sesion: { usuario: () => usuario } },
  });
  const sesion = { usuario: () => usuario, suscribir: () => () => {} };
  render(
    <ProveedorSesion sesion={sesion}>
      <RouterProvider router={router} />
    </ProveedorSesion>,
  );
  return router;
}

const migas = () => screen.getByRole("navigation", { name: "Migas" }).textContent;
const ancho = () => screen.getByRole("main").getAttribute("data-ancho");

describe("montaje de las páginas de los módulos (ADR 0010)", () => {
  it("monta las páginas de bienes bajo /modulos/bienes: inventario de portada, relevamiento y capa (T1-67)", () => {
    const bienes = MODULOS_CON_PANTALLAS.find((m) => m.slug === "bienes");
    expect(bienes?.paginas).toBe(paginasDeBienes);
    expect(bienes?.paginas.map((p) => [p.ruta, p.miga, p.permiso])).toEqual([
      ["/", "Inventario", "leer"],
      ["/relevamiento", "Relevamiento", "leer"],
      ["/capa", "Capa de bienes", "leer"],
    ]);
  });

  it("registra cada página bajo /modulos/<slug> y le pasa al componente los parámetros de su ruta", async () => {
    montar("/modulos/sucesos/expedientes/42", concesionario);
    expect((await screen.findByRole("heading", { level: 1 })).textContent).toBe("Expediente 42");
  });

  it("suma a las migas el tramo del módulo y el de la página, y le da a la página el ancho que pide", async () => {
    montar("/modulos/sucesos/expedientes/42", concesionario);
    await screen.findByRole("heading", { name: "Expediente 42" });
    expect(migas()).toBe("Todas las líneas › Sucesos y emergencias › Expediente 42");
    expect(ancho()).toBe("lectura");
  });

  it("la portada del módulo no repite el tramo: el de la página reemplaza al del módulo", async () => {
    montar("/modulos/sucesos", concesionario);
    await screen.findByRole("heading", { name: "Listado de sucesos" });
    expect(migas()).toBe("Todas las líneas › Sucesos");
    expect(ancho()).toBe("completo");
  });

  it("REQ-PLA-006: una página de escritura muestra «solo lectura» a la CNRT, con la vuelta al módulo", async () => {
    montar("/modulos/sucesos/nuevo", cnrt);
    expect((await screen.findByRole("heading", { level: 1 })).textContent).toBe("Tu acceso es de solo lectura");
    expect(screen.queryByText("Alta de suceso")).toBeNull();
    expect(screen.getByRole("link", { name: "Volver al módulo" }).getAttribute("href")).toBe("/modulos/sucesos");
  });

  it("REQ-PLA-006: la misma página de escritura se abre para el concesionario", async () => {
    montar("/modulos/sucesos/nuevo", concesionario);
    expect((await screen.findByRole("heading", { level: 1 })).textContent).toBe("Alta de suceso");
    expect(migas()).toBe("Todas las líneas › Sucesos y emergencias › Nuevo suceso");
  });

  it("un módulo sin portada propia sigue mostrando su ficha en /modulos/<slug>", async () => {
    const soloAlta: ModuloConPantallas = {
      slug: "sucesos",
      paginas: sucesos.paginas.filter((p) => p.ruta === "/nuevo"),
    };
    montar("/modulos/sucesos", concesionario, [soloAlta]);
    expect((await screen.findByRole("heading", { level: 1 })).textContent).toBe("Ficha de sucesos");
    expect(migas()).toBe("Todas las líneas › Sucesos y emergencias");
  });

  it("rechaza un módulo que no está en el catálogo o que se monta dos veces", () => {
    const app = createRoute({
      getParentRoute: () => createRootRouteWithContext<{ sesion: { usuario: () => null } }>()(),
      id: "_app",
    });
    expect(() => rutasDeModulos(app, [{ slug: "no-existe", paginas: [] }], { portada: Portada })).toThrow(/no-existe/);
    expect(() => rutasDeModulos(app, [sucesos, sucesos], { portada: Portada })).toThrow(/dos veces/);
  });
});
