// @vitest-environment jsdom
import { cleanup, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { informeDeRamales } from "./datosDelMapa.test-utils.ts";
import InformeDeImportacion from "./InformeDeImportacion.tsx";
import { json, montar, nunca, type Responder } from "./pruebas.test-utils.tsx";

const mostrar = (responder: Responder, importacionId = "12") =>
  montar(<InformeDeImportacion params={{ importacionId }} />, responder);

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

describe("pantalla del informe de una importación", () => {
  it("REQ-RED-004: mientras trae el informe, lo anuncia una sola vez y ya ofrece volver", () => {
    mostrar(nunca);
    expect(screen.getByRole("heading", { level: 1, name: "Informe de una importación" })).toBeTruthy();
    expect(screen.getAllByRole("status").map((s) => s.textContent)).toEqual(["Cargando el informe de la importación…"]);
    expect(screen.getByRole("link", { name: "Ver todas las importaciones" }).getAttribute("href")).toBe(
      "/modulos/red/carga",
    );
  });

  it("una dirección que no es una importación lo dice sin pedir nada", () => {
    const { pedidos } = mostrar(nunca, "abc");
    expect(screen.getByRole("alert").textContent).toContain("Esta dirección no es una importación");
    expect(pedidos).toEqual([]);
  });

  it("REQ-RED-004: una importación ajena o que no existe da el 404 de la API con reintento y salida", async () => {
    let estado = 404;
    const { pedidos } = mostrar(() =>
      estado === 200
        ? json(informeDeRamales())
        : json({ title: "No encontrado", status: 404, detail: "Importación 12 no encontrada" }, 404),
    );
    const alerta = await screen.findByRole("alert");
    expect(alerta.textContent).toContain("No pudimos traer el informe de la importación");
    expect(alerta.textContent).toContain("Importación 12 no encontrada");
    expect(within(alerta).getByRole("link", { name: "Ver todas las importaciones" })).toBeTruthy();
    estado = 200;
    await userEvent.click(within(alerta).getByRole("button", { name: "Reintentar" }));
    expect(await screen.findByRole("heading", { level: 1, name: "Informe de Ramales (anexo 1)" })).toBeTruthy();
    expect(pedidos.map((p) => p.pathname)).toEqual(["/api/red/importaciones/12", "/api/red/importaciones/12"]);
  });

  it("REQ-RED-004: muestra las cifras, los totales impresos contra calculados, cada fila con su texto y los huecos", async () => {
    mostrar(() => json(informeDeRamales()));
    expect(await screen.findByRole("heading", { level: 1, name: "Informe de Ramales (anexo 1)" })).toBeTruthy();
    const resumen = screen.getByRole("region", { name: "Resumen de la carga" });
    expect(
      within(resumen)
        .getAllByRole("term")
        .map((t) => `${t.textContent}: ${t.nextElementSibling?.textContent}`),
    ).toEqual([
      "Leídas: 10",
      "Cargadas: 8",
      "Observadas: 1",
      "Rechazadas: 1",
      "Filas de totales: 2",
      "Registrada: 02/01/2027",
      "Huella SHA-256: aaaaaaaaaaaa…",
    ]);
    expect(celdas(screen.getByRole("table", { name: "Totales impresos contra calculados" }))).toEqual([
      ["Km de ramal en operación", "120,500", "120,500", "0,000", "Cierra"],
      ["Km de ramal", "300,000", "299,250", "-0,750", "No cierra"],
      ["Km de vía", "—", "310,000", "—", "Sin total impreso"],
    ]);
    expect(celdas(screen.getByRole("table", { name: "Filas rechazadas y observadas del archivo" }))).toEqual([
      ["Rechazada", "p. 22, fila 3", "Sin ramal", "La fila no trae el ramal", ";;0;0"],
      [
        "Observada",
        "p. 22, fila 7",
        "La longitud impresa no cierra",
        "Imprime 6 km; de 40 a 45 son 5 km",
        "C3;40;45;6",
      ],
    ]);
    expect(celdas(screen.getByRole("table", { name: "Huecos entre tramos cargados" }))).toEqual([
      ["C3", "km 40,000 a 45,000", "5,000"],
    ]);
  });

  it("REQ-RED-004: filtra las filas por estado con radios que se manejan con el teclado", async () => {
    mostrar(() => json(informeDeRamales()));
    const grupo = await screen.findByRole("group", { name: "Mostrar" });
    expect(
      within(grupo)
        .getAllByRole("radio")
        .map((r) => r.parentElement?.textContent),
    ).toEqual(["Todas (2)", "Rechazadas (1)", "Observadas (1)"]);
    const todas = within(grupo).getByRole("radio", { name: "Todas (2)" });
    todas.focus();
    await userEvent.keyboard("{ArrowRight}");
    expect((within(grupo).getByRole("radio", { name: "Rechazadas (1)" }) as HTMLInputElement).checked).toBe(true);
    const tabla = screen.getByRole("table", { name: "Filas rechazadas y observadas del archivo" });
    expect(celdas(tabla).map((f) => f[0])).toEqual(["Rechazada"]);
    await userEvent.click(within(grupo).getByRole("radio", { name: "Observadas (1)" }));
    expect(celdas(tabla).map((f) => f[0])).toEqual(["Observada"]);
  });

  it("REQ-RED-004: un informe sin filas observadas ni totales dice que todo se cargó como vino", async () => {
    mostrar(() =>
      json(
        informeDeRamales({
          listado: "pasos-a-nivel",
          filas: { leidas: 3, cargadas: 3, observadas: 0, rechazadas: 0 },
          informe: { filas: { leidas: 3, cargadas: 3, observadas: 0, rechazadas: 0 }, entradas: [] },
        }),
      ),
    );
    expect(await screen.findByRole("heading", { name: "La carga no rechazó ni observó ninguna fila" })).toBeTruthy();
    expect(screen.queryByRole("group", { name: "Mostrar" })).toBeNull();
    expect(screen.queryByRole("table", { name: "Totales impresos contra calculados" })).toBeNull();
    expect(screen.queryByRole("table", { name: "Huecos entre tramos cargados" })).toBeNull();
  });
});
