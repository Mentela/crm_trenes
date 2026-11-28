// @vitest-environment jsdom
import { cleanup, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ficha } from "./datos.test-utils.ts";
import PaginaDeFicha from "./PaginaDeFicha.tsx";
import { json, montar, nunca, type Responder } from "./pruebas.test-utils.tsx";

const PARAMS = { fecha: "2027-03-01", ramal: "c3", km: "12.345" };

const mostrar = (responder: Responder, params: Record<string, string> = PARAMS) =>
  montar(<PaginaDeFicha params={params} />, responder);

/** El dato de un término de una lista de definiciones de la sección. */
function dato(seccion: HTMLElement, termino: string): string | null | undefined {
  const dt = within(seccion)
    .getAllByRole("term")
    .find((t) => t.textContent === termino);
  return dt?.nextElementSibling?.textContent;
}

const seccion = (titulo: string) => {
  const encabezado = screen.getByRole("heading", { level: 3, name: titulo });
  return encabezado.closest("section") as HTMLElement;
};

beforeEach(() => localStorage.clear());
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("pantalla de la ficha de una ubicación", () => {
  it("REQ-RED-035: mientras carga, anuncia la carga del km una sola vez y ya muestra el título", () => {
    mostrar(nunca);
    expect(screen.getByRole("heading", { level: 1, name: "Ficha del km 12,345" })).toBeTruthy();
    expect(screen.getAllByRole("status").map((s) => s.textContent)).toEqual(["Cargando la ficha del km 12,345…"]);
    expect(document.title).toBe("Ficha del km 12,345 · CRM ferroviario");
  });

  it("REQ-RED-035: pide la ficha a la fecha, el ramal y el km de la dirección", async () => {
    const { pedidos } = mostrar(() => json(ficha()));
    await screen.findByRole("heading", { name: "Tramo y situación" });
    expect(pedidos.map((p) => `${p.pathname}${p.search}`)).toEqual([
      "/api/red/ficha?fecha=2027-03-01&ramal=c3&km=12.345&distanciaKm=1",
    ]);
    const bajada = screen.getByRole("heading", { level: 1 }).nextElementSibling;
    expect(bajada?.textContent).toContain("Ramal C3 al 01/03/2027: todo lo que regía en ese punto ese día");
  });

  it("REQ-RED-035: si la API falla, un error con el motivo y reintento", async () => {
    let fallar = true;
    const { pedidos } = mostrar(() =>
      fallar
        ? json({ title: "No encontrado", status: 404, codigo: "no-encontrado", detail: "El ramal c3 no existe" }, 404)
        : json(ficha()),
    );
    const alerta = await screen.findByRole("alert");
    expect(alerta.textContent).toContain("No pudimos cargar la ficha");
    expect(alerta.textContent).toContain("El ramal c3 no existe");
    fallar = false;
    await userEvent.click(within(alerta).getByRole("button", { name: "Reintentar" }));
    expect(await screen.findByRole("heading", { name: "Tramo y situación" })).toBeTruthy();
    expect(pedidos).toHaveLength(2);
  });

  it("REQ-RED-035: una dirección que no es una ubicación de la red no pide nada y ofrece volver a la tira", () => {
    const { pedidos } = mostrar(() => json(ficha()), { fecha: "2027-13-01", ramal: "c3", km: "1" });
    const alerta = screen.getByRole("alert");
    expect(alerta.textContent).toContain("Esta dirección no es una ubicación de la red");
    expect(within(alerta).getByRole("link", { name: "Ir a la tira del ramal" }).getAttribute("href")).toBe(
      "/modulos/red",
    );
    expect(pedidos).toHaveLength(0);
  });

  it("REQ-RED-035: muestra todo lo que regía en el punto: tramo, situación, responsables, vía, jurisdicción, zona y lo cercano", async () => {
    mostrar(() => json(ficha()));
    await screen.findByRole("heading", { name: "Tramo y situación" });

    const tramo = seccion("Tramo y situación");
    expect(dato(tramo, "Tramo")).toBe("km 0,000 a 40,000 · tramo 1");
    expect(dato(tramo, "Origen")).toBe("Anexo I del PBCP, p. 22, fila 3");
    expect(dato(tramo, "Situación")).toBe("En operación · Anexo I del PBCP");
    expect(dato(tramo, "Rige desde")).toBe("01/03/2027");

    const responsables = seccion("Responsables");
    expect(dato(responsables, "Mantenimiento")).toBe(
      "concesionaria · Concesionario, por defecto (Contrato de concesión)",
    );
    expect(dato(responsables, "Circulación")).toBe(
      "Trenes Argentinos Operaciones · Operador de pasajeros (Convenio 12/2027 del 01/02/2027)",
    );

    const via = seccion("La vía en el km");
    expect(dato(via, "Clase")).toBe("Vía única: recibida II · actual III · exigida IV");
    expect(dato(via, "Velocidad")).toBe("Vía única: 60 km/h");
    expect(dato(via, "Carga por eje")).toBe("Sin dato");

    const lugar = seccion("Jurisdicción y zona");
    expect(dato(lugar, "Provincia")).toBe("Tucumán");
    expect(dato(lugar, "Departamento")).toBe("Cruz Alta");
    expect(dato(lugar, "Municipio")).toBe("—");
    expect(dato(lugar, "Zona de vía")).toBe("División Tucumán (NOA-1)");

    const cerca = seccion("A menos de 1 km");
    const listas = within(cerca).getAllByRole("list");
    expect(
      listas.map((l) => [
        l.getAttribute("aria-label"),
        within(l)
          .getAllByRole("listitem")
          .map((i) => i.textContent),
      ]),
    ).toEqual([
      ["Estaciones", ["Cevil Pozo · Estación · km 12,500 · a 0,155 km"]],
      ["Pasos a nivel", ["Ruta 9 · Vehicular · Barrera automática · km 12,000 · a 0,345 km"]],
      ["Obras de arte", ["Puente metálico · Tablero abierto · Regular · km 13,000 · a 0,655 km"]],
    ]);
  });

  it("REQ-RED-001: fuera de la concesión lo dice y no inventa tramo ni responsables", async () => {
    mostrar(() =>
      json(
        ficha({
          dentro: false,
          tramo: null,
          situacion: "fuera de la concesión",
          responsables: null,
          clase: "sin dato",
          velocidad: "sin dato",
          zona: null,
          jurisdiccion: null,
        }),
      ),
    );
    expect(await screen.findByText("Fuera de la concesión")).toBeTruthy();
    expect(screen.getByText(/no está en ningún tramo concesionado/)).toBeTruthy();
    expect(screen.queryByRole("heading", { name: "Responsables" })).toBeNull();
    const lugar = seccion("Jurisdicción y zona");
    expect(dato(lugar, "Provincia")).toBe("Sin jurisdicción cargada");
    expect(dato(lugar, "Zona de vía")).toBe("Sin zona cargada");
  });

  it("REQ-RED-035: sin nada cerca, un estado vacío que dice hasta dónde se buscó", async () => {
    mostrar(() => json(ficha({ estaciones: [], pasosANivel: [], obrasDeArte: [] })));
    expect(
      await screen.findByRole("heading", { name: "No hay estaciones, pasos a nivel ni obras de arte a menos de 1 km" }),
    ).toBeTruthy();
  });

  it("los datos se leen con sus nombres: secciones con título y listas de definiciones, y un enlace a la tira", async () => {
    mostrar(() => json(ficha()));
    await screen.findByRole("heading", { name: "Tramo y situación" });
    const titulos = screen.getAllByRole("heading", { level: 3 }).map((h) => h.textContent);
    expect(titulos).toEqual([
      "Tramo y situación",
      "Responsables",
      "La vía en el km",
      "Jurisdicción y zona",
      "A menos de 1 km",
    ]);
    await userEvent.click(document.body);
    await userEvent.tab();
    expect(document.activeElement).toBe(screen.getByRole("link", { name: "Ver la tira del ramal" }));
  });
});
