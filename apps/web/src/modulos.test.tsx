// @vitest-environment jsdom
import { paginas as paginasDeAmbiente } from "@crm/ambiente/web";
import { paginas as paginasDeBienes } from "@crm/bienes/web";
import { paginas as paginasDeRed } from "@crm/red-ferroviaria/web";
import { paginasDelModulo as paginasDeSucesos } from "@crm/sucesos/web";
import {
  type ColaSinConexion,
  crearColaSinConexion,
  definirPaginas,
  type PropsDePagina,
  ProveedorSesion,
  type UsuarioWeb,
} from "@crm/ui";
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
import type { FunctionComponent } from "react";
import { afterEach, describe, expect, it } from "vitest";
import { anchoDeRuta, type Coincidencia, destinoDeVuelta, migasDeRuta } from "./logica/migas.ts";
import {
  conLaCola,
  MODULOS_CON_PANTALLAS,
  type ModuloConPantallas,
  type PaginaDeLaFicha,
  rutasDeModulos,
} from "./modulos.ts";
import { colaDeLaWeb } from "./pwa/cola.ts";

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
  const tramos = migasDeRuta(coincidencias);
  const vuelta = destinoDeVuelta(tramos);
  return (
    <>
      <nav aria-label="Migas">{tramos.map((m) => m.texto).join(" › ")}</nav>
      <nav aria-label="Enlaces de las migas">
        {tramos.map((m) =>
          m.href ? (
            <a key={m.href} href={m.href}>
              {m.texto}
            </a>
          ) : null,
        )}
      </nav>
      {vuelta && <a href={vuelta.href}>{`Volver a ${vuelta.texto}`}</a>}
      <main data-ancho={anchoDeRuta(coincidencias)}>
        <Outlet />
      </main>
    </>
  );
}

/** Una página que captura sin conexión: dice si recibió la cola de prueba. */
const colaDePrueba = crearColaSinConexion();
function ConCola({ params, cola }: PropsDePagina & { cola?: ColaSinConexion }) {
  return <h1>{`Captura ${params.id} ${cola === colaDePrueba ? "con la cola de la web" : "sin cola"}`}</h1>;
}

function Portada({ slug, paginas }: { slug: string; paginas: readonly PaginaDeLaFicha[] }) {
  return (
    <>
      <h1>Ficha de {slug}</h1>
      <ul aria-label="Páginas del módulo">
        {paginas.map((p) => (
          <li key={p.href} data-escritura={p.escritura}>
            <a href={p.href}>{p.titulo}</a>
          </li>
        ))}
      </ul>
    </>
  );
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

  it("monta las páginas de red bajo /modulos/red: tira del ramal de portada, ficha, mapa e informe de carga (T1-63)", () => {
    const red = MODULOS_CON_PANTALLAS.find((m) => m.slug === "red");
    expect(red?.paginas).toBe(paginasDeRed);
    expect(
      red?.paginas.map((p) => [p.ruta, typeof p.miga === "string" ? p.miga : "(según la ruta)", p.permiso]),
    ).toEqual([
      ["/", "Tira del ramal", "leer"],
      ["/ficha/$fecha/$ramal/$km", "(según la ruta)", "leer"],
      ["/mapa", "Mapa de la red", "leer"],
      ["/carga", "Informe de carga", "leer"],
      ["/carga/$importacionId", "(según la ruta)", "leer"],
    ]);
  });

  it("monta la app de campo de ambiente bajo /modulos/ambiente: relevamiento y captura de punto y de pasivo (T1-69)", () => {
    const ambiente = MODULOS_CON_PANTALLAS.find((m) => m.slug === "ambiente");
    expect(ambiente?.paginas.map((p) => [p.ruta, p.miga, p.ancho, p.permiso])).toEqual(
      paginasDeAmbiente.map((p) => [p.ruta, p.miga, p.ancho, p.permiso]),
    );
    expect(ambiente?.paginas.map((p) => [p.ruta, p.miga, p.permiso])).toEqual([
      ["/campo", "Relevamiento de campo", "escribir"],
      ["/campo/punto", "Capturar punto", "escribir"],
      ["/campo/pasivo", "Capturar pasivo", "escribir"],
    ]);
  });

  it("monta las páginas de sucesos bajo /modulos/sucesos: el tablero de portada, el aviso, el detalle, el expediente y las consultas (T1-66)", () => {
    const montado = MODULOS_CON_PANTALLAS.find((m) => m.slug === "sucesos");
    // Todas las que declara el módulo (paginasDelModulo), no solo el aviso nuevo que montó T1-65.
    expect(montado?.paginas).toBe(paginasDeSucesos);
    expect(montado?.paginas.map((p) => [p.ruta, p.miga, p.ancho, p.permiso])).toEqual([
      ["/", "Tablero", "completo", "leer"],
      ["/nuevo", "Aviso nuevo", "completo", "escribir"],
      ["/$id", "Detalle del suceso", "lectura", "leer"],
      ["/$id/expediente", "Expediente", "lectura", "leer"],
      ["/parte-diario", "Parte diario", "completo", "leer"],
      ["/registro-semestral", "Registro semestral", "completo", "leer"],
      ["/plan-de-respuesta", "Plan de respuesta", "lectura", "leer"],
    ]);
  });

  it("le pasa a cada página de ambiente la cola sin conexión de la web: una sola cola envía al volver la señal", async () => {
    const recibidas: (ColaSinConexion | undefined)[] = [];
    for (const pagina of MODULOS_CON_PANTALLAS.find((m) => m.slug === "ambiente")?.paginas ?? []) {
      const { default: Pagina } = await pagina.componente();
      // Se llama al envoltorio sin montar la página real: alcanza con ver qué cola le entrega.
      const envoltorio = Pagina as FunctionComponent<PropsDePagina>;
      const elemento = envoltorio({ params: {} }) as { props: { cola?: ColaSinConexion } };
      recibidas.push(elemento.props.cola);
    }
    expect(recibidas).toHaveLength(3);
    expect(recibidas.every((c) => c === colaDeLaWeb)).toBe(true);
  });

  it("conLaCola: la página montada recibe la cola dada, además de los parámetros de su ruta", async () => {
    const campo: ModuloConPantallas = {
      slug: "ambiente",
      paginas: conLaCola(
        definirPaginas([
          {
            ruta: "/campo/$id",
            miga: "Captura",
            ancho: "lectura",
            permiso: "escribir",
            componente: async () => ({ default: ConCola }),
          },
        ]),
        colaDePrueba,
      ),
    };
    montar("/modulos/ambiente/campo/7", concesionario, [campo]);
    expect((await screen.findByRole("heading", { level: 1 })).textContent).toBe("Captura 7 con la cola de la web");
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

  describe("una página que cuelga de otra del módulo (T1-160)", () => {
    // Las rutas y migas reales de sucesos, con componentes de prueba: lo que se mira es el montaje, no las pantallas.
    const sucesosReales: ModuloConPantallas = {
      slug: "sucesos",
      paginas: paginasDeSucesos.map((p) => ({
        ...p,
        componente: async () => ({
          default: ({ params }: PropsDePagina) => <h1>{`${p.ruta} ${params.id ?? ""}`.trim()}</h1>,
        }),
      })),
    };

    it("el expediente de un suceso pasa por el detalle: Alcance › Sucesos › Detalle del suceso › Expediente", async () => {
      montar("/modulos/sucesos/BEL-2026-0001/expediente", concesionario, [sucesosReales]);
      await screen.findByRole("heading", { name: "/$id/expediente BEL-2026-0001" });
      expect(migas()).toBe("Todas las líneas › Sucesos y emergencias › Detalle del suceso › Expediente");
      const detalle = screen
        .getByRole("navigation", { name: "Enlaces de las migas" })
        .querySelector('a[href="/modulos/sucesos/BEL-2026-0001"]');
      expect(detalle?.textContent).toBe("Detalle del suceso");
    });

    it("la vuelta del teléfono desde el expediente lleva al detalle del suceso, no a la portada del módulo", async () => {
      montar("/modulos/sucesos/BEL-2026-0001/expediente", concesionario, [sucesosReales]);
      await screen.findByRole("heading", { name: "/$id/expediente BEL-2026-0001" });
      expect(screen.getByRole("link", { name: "Volver a Detalle del suceso" }).getAttribute("href")).toBe(
        "/modulos/sucesos/BEL-2026-0001",
      );
    });

    it("una página sin padre (el parte diario) sigue colgando del módulo", async () => {
      montar("/modulos/sucesos/parte-diario", concesionario, [sucesosReales]);
      await screen.findByRole("heading", { name: "/parte-diario" });
      expect(migas()).toBe("Todas las líneas › Sucesos y emergencias › Parte diario");
      expect(screen.getByRole("link", { name: "Volver a Sucesos y emergencias" }).getAttribute("href")).toBe(
        "/modulos/sucesos",
      );
    });

    it("el detalle no suma su propio tramo dos veces ni toma la portada como padre", async () => {
      montar("/modulos/sucesos/BEL-2026-0001", concesionario, [sucesosReales]);
      await screen.findByRole("heading", { name: "/$id BEL-2026-0001" });
      expect(migas()).toBe("Todas las líneas › Sucesos y emergencias › Detalle del suceso");
    });

    it("la portada del módulo sigue reemplazando al tramo del módulo", async () => {
      montar("/modulos/sucesos", concesionario, [sucesosReales]);
      await screen.findByRole("heading", { name: "/" });
      expect(migas()).toBe("Todas las líneas › Tablero");
    });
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

  it("la ficha de un módulo sin portada enlaza sus páginas sin parámetros, con su miga y si son de escritura", async () => {
    const sinPortada: ModuloConPantallas = {
      slug: "sucesos",
      paginas: sucesos.paginas.filter((p) => p.ruta !== "/"),
    };
    montar("/modulos/sucesos", concesionario, [sinPortada]);
    const lista = await screen.findByRole("list", { name: "Páginas del módulo" });
    const enlaces = [...lista.querySelectorAll("li")].map((li) => [
      li.textContent,
      li.querySelector("a")?.getAttribute("href"),
      li.getAttribute("data-escritura"),
    ]);
    // El expediente pide un id: no se puede enlazar desde la ficha.
    expect(enlaces).toEqual([["Nuevo suceso", "/modulos/sucesos/nuevo", "true"]]);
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
