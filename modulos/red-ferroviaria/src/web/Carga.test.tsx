// @vitest-environment jsdom
import { cleanup, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import Carga from "./Carga.tsx";
import { HUECOS, resumen, SIN_DATO } from "./datosDelMapa.test-utils.ts";
import { hoyEnArgentina } from "./modelo.ts";
import { json, montar, nunca, type Responder } from "./pruebas.test-utils.tsx";

const fallo = () => json({ title: "Error", status: 500, codigo: "interno" }, 500);

/** La API de la carga: importaciones en páginas (por cursor) y los listados para relevar. */
const api =
  (partes: {
    importaciones?: (cursor: string | null) => { importaciones: unknown[]; siguiente: string | null } | Response;
    huecos?: unknown;
    sinDato?: unknown;
  }): Responder =>
  (url) => {
    if (url.pathname === "/api/red/importaciones") {
      const pagina = (partes.importaciones ?? (() => ({ importaciones: [resumen()], siguiente: null })))(
        url.searchParams.get("cursor"),
      );
      return pagina instanceof Response ? pagina : json(pagina);
    }
    if (url.pathname === "/api/red/relevar/huecos") return json(partes.huecos ?? HUECOS);
    if (url.pathname === "/api/red/relevar/sin-dato") return json(partes.sinDato ?? SIN_DATO);
    return fallo();
  };

const mostrar = (responder: Responder, permitido?: Parameters<typeof montar>[2]) =>
  montar(<Carga params={{}} />, responder, permitido);

const celdas = (tabla: HTMLElement) =>
  within(tabla)
    .getAllByRole("row")
    .slice(1)
    .map((f) =>
      within(f)
        .getAllByRole("cell")
        .map((c) => c.textContent),
    );

beforeEach(() => localStorage.clear());
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("pantalla del informe de carga", () => {
  it("REQ-RED-004: mientras carga, anuncia las dos tablas y ya muestra el título", () => {
    mostrar(nunca);
    expect(screen.getByRole("heading", { level: 1, name: "Informe de carga" })).toBeTruthy();
    expect(screen.getAllByRole("status").map((s) => s.textContent)).toEqual([
      "Cargando importaciones de los listados del pliego…",
      "Cargando lo que falta relevar…",
    ]);
  });

  it("REQ-RED-004: lista cada importación con sus cifras y el enlace a su informe", async () => {
    const { pedidos } = mostrar(api({}));
    await screen.findByRole("link", { name: "Ramales (anexo 1)" });
    const tabla = screen.getByRole("table", { name: "Importaciones de los listados del pliego" });
    expect(celdas(tabla)).toEqual([
      ["Ramales (anexo 1)", "Belgrano", "PBCP Belgrano anexo 1, p. 22", "01/01/2027", "10", "8", "1", "1"],
    ]);
    expect(within(tabla).getByRole("link", { name: "Ramales (anexo 1)" }).getAttribute("href")).toBe(
      "/modulos/red/carga/12",
    );
    expect(pedidos.find((p) => p.pathname === "/api/red/importaciones")?.search).toBe("?limite=50");
  });

  it("REQ-RED-004: sin importaciones, un vacío que explica por qué; si fallan, un error con reintento", async () => {
    let fallar = true;
    mostrar(
      api({
        importaciones: () => (fallar ? fallo() : { importaciones: [], siguiente: null }),
      }),
    );
    const alerta = await screen.findByRole("alert");
    expect(alerta.textContent).toContain("No pudimos cargar importaciones de los listados del pliego");
    fallar = false;
    await userEvent.click(within(alerta).getByRole("button", { name: "Reintentar" }));
    expect(await screen.findByRole("heading", { name: "Todavía no hay importaciones para ver" })).toBeTruthy();
    // Los listados para relevar no dependen de las importaciones.
    expect(screen.getByRole("table", { name: "Lo que falta relevar" })).toBeTruthy();
  });

  it("REQ-RED-004: con más importaciones, las trae de a páginas con el cursor", async () => {
    const { pedidos } = mostrar(
      api({
        importaciones: (cursor) =>
          cursor === null
            ? { importaciones: [resumen()], siguiente: "c1" }
            : { importaciones: [resumen({ importacionId: "11", listado: "anexo-iii" })], siguiente: null },
      }),
    );
    await userEvent.click(await screen.findByRole("button", { name: "Ver más importaciones" }));
    expect(await screen.findByRole("link", { name: "Clase de vía (técnico, anexo III)" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Ver más importaciones" })).toBeNull();
    expect(
      pedidos.filter((p) => p.pathname === "/api/red/importaciones").map((p) => p.searchParams.get("cursor")),
    ).toEqual([null, "c1"]);
  });

  it("REQ-RED-008: lo que falta relevar en una tabla, con el detalle de cada lugar a un clic", async () => {
    mostrar(api({}));
    await screen.findByText("Km sin clase de vía");
    const tabla = screen.getByRole("table", { name: "Lo que falta relevar" });
    const filas = celdas(tabla);
    expect(filas.map((f) => f.slice(0, 4))).toEqual([
      ["Km sin clase de víaREQ-RED-008", "Belgrano", "1", "40,000"],
      ["Km sin jurisdicciónREQ-RED-020", "Todas", "1", "10,000"],
      ["Km con la superestructura sin datoREQ-RED-011", "Belgrano", "1", "12,500"],
      ["Pasos a nivel con datos sin relevarREQ-RED-013", "Belgrano", "2", "—"],
    ]);
    const detalle = within(tabla).getByText("Ver los 2 lugares", { exact: false });
    await userEvent.click(detalle);
    expect(within(tabla).getByText("km 12,300", { exact: false })).toBeTruthy();
  });

  it("REQ-RED-008: sin nada para relevar, un vacío; con la fecha cambiada, vuelve a pedir ese día", async () => {
    const { pedidos } = mostrar(
      api({
        huecos: { fecha: "x", capas: [], jurisdiccion: [], zonas: [] },
        sinDato: { fecha: "x", superestructura: [], pasosANivel: [], obrasDeArte: [] },
      }),
    );
    const hoy = hoyEnArgentina().split("-").reverse().join("/");
    expect(await screen.findByRole("heading", { name: `No falta relevar nada al ${hoy}` })).toBeTruthy();
    const fecha = screen.getByLabelText("Red al");
    await userEvent.clear(fecha);
    await userEvent.type(fecha, "2026-03-01");
    expect(await screen.findByRole("heading", { name: "No falta relevar nada al 01/03/2026" })).toBeTruthy();
    expect(
      pedidos.filter((p) => p.pathname === "/api/red/relevar/huecos").map((p) => p.searchParams.get("fecha")),
    ).toEqual([hoyEnArgentina(), "2026-03-01"]);
  });

  it("si los listados para relevar fallan, error con reintento sin tocar las importaciones", async () => {
    mostrar((url) => (url.pathname.startsWith("/api/red/relevar") ? fallo() : api({})(url)));
    const alerta = await screen.findByRole("alert");
    expect(alerta.textContent).toContain("No pudimos cargar lo que falta relevar");
    expect(screen.getByRole("table", { name: "Importaciones de los listados del pliego" })).toBeTruthy();
  });

  it("con una línea elegida en la barra, pide solo lo de esa línea", async () => {
    localStorage.setItem("crm.alcance.u-1", JSON.stringify({ linea: "urquiza", ramal: null }));
    const { pedidos } = mostrar(api({}));
    await screen.findByRole("table", { name: "Importaciones de los listados del pliego" });
    expect(new Set(pedidos.map((p) => p.searchParams.get("linea")))).toEqual(new Set(["urquiza"]));
    expect(screen.getByRole("heading", { level: 1 }).parentElement?.textContent).toContain("de Urquiza");
  });

  it("se recorre con el teclado: el informe de cada importación, la fecha y el detalle de cada fila", async () => {
    mostrar(api({}));
    await screen.findByText("Km sin clase de vía");
    await screen.findByRole("link", { name: "Ramales (anexo 1)" });
    const usuario = userEvent.setup();
    const enfocados: string[] = [];
    for (let i = 0; i < 5; i++) {
      await usuario.tab();
      const activo = document.activeElement as HTMLElement;
      enfocados.push(activo.getAttribute("aria-label") || activo.textContent || activo.tagName);
    }
    expect(enfocados).toEqual([
      "Importaciones de los listados del pliego",
      "Ramales (anexo 1)",
      "INPUT",
      "Lo que falta relevar",
      "Ver el lugar de «Km sin clase de vía»",
    ]);
  });
});

describe("el informe de carga ante errores (T1-101)", () => {
  it("REQ-RED-004: si falla «Ver más importaciones», las filas ya cargadas quedan y el reintento trae la página que faltó", async () => {
    let fallar = true;
    const { pedidos } = mostrar(
      api({
        importaciones: (cursor) =>
          cursor === null
            ? { importaciones: [resumen()], siguiente: "c1" }
            : fallar
              ? fallo()
              : { importaciones: [resumen({ importacionId: "11", listado: "anexo-iii" })], siguiente: null },
      }),
    );
    await userEvent.click(await screen.findByRole("button", { name: "Ver más importaciones" }));
    const alerta = await screen.findByRole("alert");
    expect(alerta.textContent).toContain("No pudimos traer más importaciones");
    expect(alerta.textContent).toContain("El servidor no respondió");
    const tabla = screen.getByRole("table", { name: "Importaciones de los listados del pliego" });
    expect(within(tabla).getAllByRole("row")).toHaveLength(2);
    expect(screen.queryByRole("button", { name: "Ver más importaciones" })).toBeNull();
    fallar = false;
    await userEvent.click(within(alerta).getByRole("button", { name: "Reintentar" }));
    expect(await screen.findByRole("link", { name: "Clase de vía (técnico, anexo III)" })).toBeTruthy();
    expect(screen.queryByRole("alert")).toBeNull();
    expect(within(tabla).getAllByRole("row")).toHaveLength(3);
    // El reintento pide solo la página que faltó, no vuelve a pedir la primera.
    expect(
      pedidos.filter((p) => p.pathname === "/api/red/importaciones").map((p) => p.searchParams.get("cursor")),
    ).toEqual([null, "c1", "c1"]);
  });
});
