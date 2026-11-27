// @vitest-environment jsdom
import { cleanup, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import Inventario from "./Inventario.tsx";
import type { BienDelInventario } from "./modelo.ts";
import { json, montar, nunca } from "./pruebas.test-utils.tsx";

const bien = (cambios: Partial<BienDelInventario>): BienDelInventario => ({
  id: "bie_1",
  empresaId: "concesionaria",
  version: 1,
  clase: "transferido",
  linea: "belgrano",
  tipo: "via",
  descripcion: "Vía principal del km 10 al 11",
  ramal: "c3",
  km: 10.5,
  coordenadas: null,
  actoDeAfectacion: null,
  tramoId: "trm_c3",
  autor: "usuario:u-1",
  vigenteDesde: "2027-03-01T15:00:00.000Z",
  vigenteHasta: null,
  ...cambios,
});

const pagina = (bienes: BienDelInventario[], siguiente: string | null = null, fecha: string | null = null) =>
  json({ fecha, bienes, siguiente });

const mostrar = (responder: Parameters<typeof montar>[1]) => montar(<Inventario params={{}} />, responder);

beforeEach(() => localStorage.clear());
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("pantalla del inventario de bienes", () => {
  it("REQ-BIE-001: mientras carga, anuncia la carga una sola vez y ya muestra el título", () => {
    mostrar(nunca);
    expect(screen.getByRole("heading", { level: 1, name: "Inventario de bienes" })).toBeTruthy();
    expect(screen.getByRole("status").textContent).toBe("Cargando inventario de bienes…");
    expect(screen.getByRole("table", { name: "Inventario de bienes" }).getAttribute("aria-busy")).toBe("true");
  });

  it("REQ-BIE-001: sin bienes, un estado vacío que dice qué va a aparecer", async () => {
    mostrar(() => pagina([]));
    expect(await screen.findByRole("heading", { name: "No hay bienes para mostrar" })).toBeTruthy();
    expect(screen.queryByRole("table")).toBeNull();
  });

  it("REQ-BIE-001: si la API falla, un error con reintento que vuelve a pedir", async () => {
    let fallar = true;
    const { pedidos } = mostrar(() =>
      fallar ? json({ title: "Error", status: 500, codigo: "interno" }, 500) : pagina([bien({})]),
    );
    const alerta = await screen.findByRole("alert");
    expect(alerta.textContent).toContain("No pudimos cargar inventario de bienes");
    expect(alerta.textContent).toContain("El servidor no respondió");
    fallar = false;
    await userEvent.click(within(alerta).getByRole("button", { name: "Reintentar" }));
    expect(await screen.findByRole("cell", { name: /Vía principal del km 10 al 11/ })).toBeTruthy();
    expect(pedidos).toHaveLength(2);
  });

  it("REQ-BIE-001: muestra cada bien con su clase, tipo, ubicación por ramal y km, tramo, versión y vigencia", async () => {
    mostrar(() =>
      pagina([
        bien({}),
        bien({
          id: "bie_2",
          tipo: "inmueble",
          descripcion: "Casa de la estación",
          ramal: null,
          km: null,
          coordenadas: { lat: -26.8, lon: -65.2 },
          tramoId: null,
          version: 3,
          sinUbicar: true,
        }),
        bien({ id: "bie_3", tipo: "vehiculo", descripcion: "Camión", ramal: null, km: null, tramoId: null }),
      ]),
    );
    await screen.findByRole("cell", { name: /Camión/ });
    const tabla = screen.getByRole("table", { name: "Inventario de bienes" });
    const encabezados = within(tabla)
      .getAllByRole("columnheader")
      .map((c) => c.textContent);
    expect(encabezados).toEqual(["Bien", "Clase", "Tipo", "Ubicación", "Tramo", "Versión", "Vigente desde"]);
    const filas = within(tabla).getAllByRole("row").slice(1);
    expect(filas).toHaveLength(3);
    expect(filas[0]?.textContent).toContain("TransferidoVíaC3 · km 10,500trm_c3101/03/2027");
    expect(filas[1]?.textContent).toContain("Sin ubicar");
    expect(filas[1]?.textContent).toContain("lat -26,80000 · lon -65,20000");
    expect(filas[2]?.textContent).toContain("Línea Belgrano");
    expect(screen.getByText(/3 bienes/)).toBeTruthy();
  });

  it("REQ-BIE-001: el inventario a una fecha pide esa fecha a la API y la dice en la bajada", async () => {
    const { pedidos } = mostrar((url) => pagina([bien({})], null, url.searchParams.get("fecha")));
    await screen.findByRole("cell", { name: /Vía principal/ });
    expect(screen.getByText("vigente")).toBeTruthy();
    await userEvent.type(screen.getByLabelText("Inventario al"), "2027-02-01");
    await waitFor(() => expect(pedidos.at(-1)?.searchParams.get("fecha")).toBe("2027-02-01"));
    expect(await screen.findByText("al 01/02/2027")).toBeTruthy();
    expect(pedidos.at(-1)?.pathname).toBe("/api/bienes/inventario");
  });

  it("filtra por clase y tipo y manda la línea y el ramal elegidos en la barra", async () => {
    const { pedidos } = montar(<Inventario params={{}} />, () => pagina([bien({})]), {
      lineas: ["belgrano"],
      ramales: [],
    });
    await screen.findByRole("cell", { name: /Vía principal/ });
    expect(pedidos[0]?.searchParams.get("linea")).toBe("belgrano");
    await userEvent.selectOptions(screen.getByLabelText("Clase"), "material");
    await userEvent.selectOptions(screen.getByLabelText("Tipo"), "via");
    await waitFor(() => expect(pedidos.at(-1)?.search).toBe("?linea=belgrano&clase=material&tipo=via"));
  });

  it("trae la página siguiente con «Cargar más» y suma sus bienes", async () => {
    const { pedidos } = mostrar((url) =>
      url.searchParams.get("despuesDe") === "bie_1"
        ? pagina([bien({ id: "bie_2", descripcion: "Segundo bien" })])
        : pagina([bien({})], "bie_1"),
    );
    await userEvent.click(await screen.findByRole("button", { name: "Cargar más" }));
    expect(await screen.findByRole("cell", { name: /Segundo bien/ })).toBeTruthy();
    expect(pedidos.at(-1)?.searchParams.get("despuesDe")).toBe("bie_1");
    expect(screen.queryByRole("button", { name: "Cargar más" })).toBeNull();
  });

  it("se recorre con el teclado: pestañas, filtros y la tabla, en ese orden", async () => {
    mostrar(() => pagina([bien({})]));
    await screen.findByRole("cell", { name: /Vía principal/ });
    const navegacion = screen.getByRole("navigation", { name: "Secciones de bienes" });
    const pestanas = within(navegacion).getAllByRole("link");
    expect(pestanas.map((p) => p.textContent)).toEqual(["Inventario", "Relevamiento", "Capa de bienes"]);
    expect(pestanas[0]?.getAttribute("aria-current")).toBe("page");
    expect(pestanas[0]?.getAttribute("href")).toBe("/modulos/bienes");

    const orden = [
      ...pestanas,
      screen.getByLabelText("Inventario al"),
      screen.getByLabelText("Clase"),
      screen.getByLabelText("Tipo"),
      screen.getByRole("region", { name: "Inventario de bienes" }),
    ];
    for (const elemento of orden) {
      await userEvent.tab();
      expect(document.activeElement).toBe(elemento);
    }
  });

  it("los filtros forman un landmark de búsqueda (<search>) con nombre", async () => {
    mostrar(() => pagina([]));
    // jsdom y aria-query todavía no mapean <search> al rol search; los navegadores sí (HTML living standard).
    expect(screen.getByLabelText("Filtros del inventario").tagName).toBe("SEARCH");
  });
});
