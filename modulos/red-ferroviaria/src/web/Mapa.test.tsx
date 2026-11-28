// @vitest-environment jsdom
import { cleanup, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { capa, tramoDeLaCapa } from "./datosDelMapa.test-utils.ts";
import Mapa from "./Mapa.tsx";
import type { CapaDeLaConcesion } from "./mapa.ts";
import { hoyEnArgentina } from "./modelo.ts";
import { json, montar, nunca, type Responder } from "./pruebas.test-utils.tsx";

const CAPA = capa({
  features: [
    tramoDeLaCapa({ tramoId: "1", ramal: "c3", kmDesde: 0, kmHasta: 50 }, [
      [-61, -26],
      [-60.5, -26.5],
    ]),
    tramoDeLaCapa({ tramoId: "2", ramal: "c3", kmDesde: 50, kmHasta: 90, operativo: false }, [
      [-60.5, -26.5],
      [-60, -27],
    ]),
  ],
  sinGeometria: [
    { tramoId: "3", linea: "belgrano", ramal: "c14", kmDesde: 0, kmHasta: 20, operativo: true, motivo: "sin-eje" },
  ],
});

const fallo = () => json({ title: "Error", status: 500, codigo: "interno" }, 500);
const conCapa =
  (datos: CapaDeLaConcesion = CAPA): Responder =>
  (url) =>
    url.pathname === "/api/red/capa" ? json(datos) : fallo();

const mostrar = (responder: Responder, permitido?: Parameters<typeof montar>[2]) =>
  montar(<Mapa params={{}} />, responder, permitido);

beforeEach(() => localStorage.clear());
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("pantalla del mapa de la red", () => {
  it("REQ-RED-024: mientras trae la capa, la anuncia una sola vez y ya muestra el título y la fecha", () => {
    mostrar(nunca);
    expect(screen.getByRole("heading", { level: 1, name: "Mapa de la red" })).toBeTruthy();
    expect(screen.getAllByRole("status").map((s) => s.textContent)).toEqual(["Cargando la capa de la concesión…"]);
    expect(screen.getByLabelText("Red al")).toBeTruthy();
  });

  it("REQ-RED-024: si la capa no llega, el error queda en su panel con reintento y la página sigue", async () => {
    let fallar = true;
    const { pedidos } = mostrar((url) => (fallar ? fallo() : conCapa()(url)));
    const alerta = await screen.findByRole("alert");
    expect(alerta.textContent).toContain("No pudimos traer la capa de la concesión");
    expect(alerta.textContent).toContain("El servidor no respondió");
    // La página no se bloquea: el encabezado, la fecha y el enlace a la tira siguen.
    expect(screen.getByRole("link", { name: "Ver la tira del ramal" })).toBeTruthy();
    expect(screen.getByLabelText("Red al")).toBeTruthy();
    fallar = false;
    await userEvent.click(within(alerta).getByRole("button", { name: "Reintentar" }));
    expect(await screen.findByRole("table", { name: "Tramos de la capa con su estado y sus km" })).toBeTruthy();
    expect(pedidos.filter((p) => p.pathname === "/api/red/capa")).toHaveLength(2);
  });

  it("REQ-RED-001: sin tramos a esa fecha, un estado vacío que dice qué probar y sin tabla", async () => {
    mostrar(conCapa(capa({ features: [], sinGeometria: [] })));
    const hoy = hoyEnArgentina().split("-").reverse().join("/");
    expect(
      await screen.findByRole("heading", { name: `No había tramos concesionados de toda tu red el ${hoy}` }),
    ).toBeTruthy();
    expect(screen.queryByRole("table")).toBeNull();
  });

  it("REQ-RED-024: dibuja cada tramo con su estado y la tabla lo repite en palabras, con los que no tienen eje", async () => {
    const { pedidos } = mostrar(conCapa());
    const dibujo = await screen.findByRole("group", { name: /^Mapa de la capa de la concesión/ });
    expect(dibujo.getAttribute("aria-label")).toBe(
      `Mapa de la capa de la concesión. 3 tramos concesionados al ${hoyEnArgentina().split("-").reverse().join("/")}: 2 operativos y 1 no operativo; 2 dibujados sobre el eje y 1 sin geometría.`,
    );
    const tramos = within(dibujo).getAllByRole("link");
    expect(tramos.map((t) => t.getAttribute("aria-label"))).toEqual([
      "Ramal C3, km 0,000 a 50,000, operativo: ver la ficha",
      "Ramal C3, km 50,000 a 90,000, no operativo: ver la ficha",
    ]);
    expect(tramos[1]?.getAttribute("href")).toBe(`/modulos/red/ficha/${hoyEnArgentina()}/c3/70`);
    expect(within(screen.getByRole("list", { name: "Estado del tramo" })).getAllByRole("listitem")).toHaveLength(2);

    const tabla = screen.getByRole("table", { name: "Tramos de la capa con su estado y sus km" });
    const filas = within(tabla).getAllByRole("row").slice(1);
    expect(
      filas.map((f) =>
        within(f)
          .getAllByRole("cell")
          .map((c) => c.textContent),
      ),
    ).toEqual([
      ["C14Belgrano", "km 0,000 a 20,000", "Operativo", "Sin eje georreferenciado", "Ver la ficha"],
      ["C3Belgrano", "km 0,000 a 50,000", "Operativo", "50 km", "Ver la ficha"],
      ["C3Belgrano", "km 50,000 a 90,000", "No operativo", "50 km", "Ver la ficha"],
    ]);
    expect(pedidos.map((p) => p.pathname + p.search)).toEqual([`/api/red/capa?fecha=${hoyEnArgentina()}`]);
  });

  it("REQ-RED-033: cambiar la fecha vuelve a pedir la capa de ese día; una fecha borrada no pide nada", async () => {
    const { pedidos } = mostrar(conCapa());
    await screen.findByRole("table");
    const fecha = screen.getByLabelText("Red al");
    await userEvent.clear(fecha);
    expect(screen.getByText("Elegí una fecha: la red se lee siempre a un día.")).toBeTruthy();
    await userEvent.type(fecha, "2026-03-01");
    await screen.findByText(/al 01\/03\/2026/, { selector: ".panel__detalle" });
    expect(pedidos.map((p) => p.searchParams.get("fecha"))).toEqual([hoyEnArgentina(), "2026-03-01"]);
  });

  it("con la línea y el ramal elegidos en la barra, pide la capa de la línea y muestra solo el ramal", async () => {
    localStorage.setItem("crm.alcance.u-1", JSON.stringify({ linea: "belgrano", ramal: "c14" }));
    const { pedidos } = mostrar(conCapa(), { lineas: ["belgrano"], ramales: ["c14", "c3"] });
    const tabla = await screen.findByRole("table");
    expect(within(tabla).getAllByRole("row")).toHaveLength(2);
    expect(pedidos[0]?.searchParams.get("linea")).toBe("belgrano");
    expect(screen.getByRole("heading", { name: "Ningún tramo tiene todavía su eje georreferenciado" })).toBeTruthy();
  });

  it("se recorre con el teclado: la fecha, cada tramo del dibujo y las fichas de la tabla", async () => {
    mostrar(conCapa());
    await screen.findByRole("group", { name: /^Mapa de la capa/ });
    const usuario = userEvent.setup();
    const enfocados: string[] = [];
    for (let i = 0; i < 6; i++) {
      await usuario.tab();
      const activo = document.activeElement as HTMLElement;
      enfocados.push(activo.getAttribute("aria-label") || activo.textContent || activo.tagName);
    }
    expect(enfocados).toEqual([
      "Ver la tira del ramal",
      "INPUT",
      "Ramal C3, km 0,000 a 50,000, operativo: ver la ficha",
      "Ramal C3, km 50,000 a 90,000, no operativo: ver la ficha",
      "Tramos de la capa con su estado y sus km",
      "Ver la ficha del ramal C14, km 0,000 a 20,000",
    ]);
  });
});
