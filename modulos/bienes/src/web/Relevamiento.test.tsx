// @vitest-environment jsdom
import { cleanup, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ItemDelRelevamiento } from "./modelo.ts";
import { json, montar, nunca } from "./pruebas.test-utils.tsx";
import Relevamiento from "./Relevamiento.tsx";

const relevado = (bienId: string, existencia: "verificada" | "faltante"): ItemDelRelevamiento["relevamiento"] => ({
  id: `rel_${bienId}`,
  bienId,
  empresaId: "concesionaria",
  existencia,
  estadoFisico: existencia === "verificada" ? "Bueno, con desgaste en los durmientes" : null,
  estadoJuridico: existencia === "verificada" ? "Sin litigios" : null,
  contratosYGravamenes: [{ tipo: "contrato", descripcion: "Comodato con el municipio", referencia: "C-12" }],
  fecha: "2027-02-20",
  responsable: "Inspección conjunta CNRT",
  version: 1,
  registradoPor: "usuario:u-1",
  registradoEn: "2027-02-20T15:00:00.000Z",
  actualizadoPor: "usuario:u-1",
  actualizadoEn: "2027-02-20T15:00:00.000Z",
});

const item = (bienId: string, cambios: Partial<ItemDelRelevamiento> = {}): ItemDelRelevamiento => ({
  bienId,
  linea: "belgrano",
  ramal: "c3",
  tipo: "via",
  descripcion: `Bien ${bienId}`,
  existencia: "no_relevada",
  relevamiento: null,
  ...cambios,
});

const pagina = (bienes: ItemDelRelevamiento[], siguiente: string | null = null) => json({ bienes, siguiente });
const mostrar = (responder: Parameters<typeof montar>[1]) => montar(<Relevamiento params={{}} />, responder);

beforeEach(() => localStorage.clear());
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("pantalla del relevamiento de los bienes transferidos", () => {
  it("REQ-BIE-003: mientras carga, anuncia la carga y muestra el título", () => {
    mostrar(nunca);
    expect(screen.getByRole("heading", { level: 1, name: "Relevamiento de bienes transferidos" })).toBeTruthy();
    expect(screen.getByRole("status").textContent).toBe("Cargando relevamiento de los bienes transferidos…");
  });

  it("REQ-BIE-003: sin bienes transferidos, un estado vacío que dice de dónde salen", async () => {
    mostrar(() => pagina([]));
    expect(await screen.findByRole("heading", { name: "No hay bienes transferidos para relevar" })).toBeTruthy();
    expect(screen.getByText(/importación de los anexos 1 a 3 del PBCP/)).toBeTruthy();
  });

  it("REQ-BIE-003: si la API falla, el error lo dice y deja reintentar", async () => {
    let estado = 403;
    mostrar(() => (estado === 403 ? json({ title: "Prohibido", status: 403, codigo: "prohibido" }, 403) : pagina([])));
    const alerta = await screen.findByRole("alert");
    expect(alerta.textContent).toContain("Tu rol no permite ver estos datos.");
    estado = 200;
    await userEvent.click(within(alerta).getByRole("button", { name: "Reintentar" }));
    expect(await screen.findByRole("heading", { name: "No hay bienes transferidos para relevar" })).toBeTruthy();
  });

  it("REQ-BIE-003: muestra cada bien con su existencia en palabras, sus estados, cargas, fecha y responsable", async () => {
    mostrar(() =>
      pagina([
        item("bie_1", { existencia: "verificada", relevamiento: relevado("bie_1", "verificada") }),
        item("bie_2", {
          existencia: "faltante",
          relevamiento: relevado("bie_2", "faltante"),
          ramal: null,
          tipo: "vehiculo",
        }),
        item("bie_3"),
      ]),
    );
    await screen.findByRole("cell", { name: /Bien bie_3/ });
    const tabla = screen.getByRole("table", { name: "Relevamiento de los bienes transferidos" });
    expect(
      within(tabla)
        .getAllByRole("columnheader")
        .map((c) => c.textContent),
    ).toEqual([
      "Bien",
      "Tipo",
      "Ubicación",
      "Existencia",
      "Estado físico y jurídico",
      "Contratos y gravámenes",
      "Relevado",
    ]);
    const [verificado, faltante, sinRelevar] = within(tabla).getAllByRole("row").slice(1);
    expect(verificado?.textContent).toContain("Verificada");
    expect(verificado?.textContent).toContain("Bueno, con desgaste en los durmientes");
    expect(verificado?.textContent).toContain("Comodato con el municipio");
    expect(verificado?.textContent).toContain("20/02/2027");
    expect(verificado?.textContent).toContain("Inspección conjunta CNRT");
    expect(faltante?.textContent).toContain("Faltante");
    expect(faltante?.textContent).toContain("Línea Belgrano");
    expect(sinRelevar?.textContent).toContain("Sin relevar");

    const resumen = screen.getByRole("list", { name: "Resumen de lo que se ve" });
    expect(
      within(resumen)
        .getAllByRole("listitem")
        .map((i) => i.textContent),
    ).toEqual(["1 verificado", "1 faltante", "1 sin relevar"]);
  });

  it("REQ-BIE-003: filtra por existencia y manda el alcance elegido", async () => {
    const { pedidos } = montar(<Relevamiento params={{}} />, () => pagina([item("bie_1")]), {
      lineas: ["urquiza"],
      ramales: [],
    });
    await screen.findByRole("cell", { name: /Bien bie_1/ });
    await userEvent.selectOptions(screen.getByLabelText("Existencia"), "faltante");
    await waitFor(() => expect(pedidos.at(-1)?.search).toBe("?linea=urquiza&existencia=faltante"));
    expect(pedidos.at(-1)?.pathname).toBe("/api/bienes/relevamientos");
  });

  it("se recorre con el teclado y marca su pestaña", async () => {
    mostrar(() => pagina([item("bie_1")], "bie_1"));
    await screen.findByRole("cell", { name: /Bien bie_1/ });
    const pestanas = within(screen.getByRole("navigation", { name: "Secciones de bienes" })).getAllByRole("link");
    expect(pestanas[1]?.getAttribute("aria-current")).toBe("page");
    expect(pestanas[1]?.getAttribute("href")).toBe("/modulos/bienes/relevamiento");
    const orden = [
      ...pestanas,
      screen.getByLabelText("Existencia"),
      screen.getByRole("region", { name: "Relevamiento de los bienes transferidos" }),
      screen.getByRole("button", { name: "Cargar más" }),
    ];
    for (const elemento of orden) {
      await userEvent.tab();
      expect(document.activeElement).toBe(elemento);
    }
  });
});
