// @vitest-environment jsdom
// El dibujo del mapa se carga aparte: si su archivo no llega o falla al pintarse, la página y la tabla siguen.
import { cleanup, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { capa, tramoDeLaCapa } from "./datosDelMapa.test-utils.ts";
import Mapa from "./Mapa.tsx";
import { json, montar } from "./pruebas.test-utils.tsx";

vi.mock("./DibujoDelMapa.tsx", () => ({
  default: () => {
    throw new Error("No cargó el dibujo");
  },
}));

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("pantalla del mapa de la red sin el dibujo", () => {
  it("REQ-RED-024: si el dibujo falla, lo dice con reintento y la tabla de tramos sigue (no bloquea la página)", async () => {
    // React avisa en la consola del error que atrapa el límite: es lo esperado acá.
    vi.spyOn(console, "error").mockImplementation(() => {});
    montar(<Mapa params={{}} />, () =>
      json(capa({ features: [tramoDeLaCapa({ tramoId: "1" }), tramoDeLaCapa({ tramoId: "2" })], sinGeometria: [] })),
    );
    const alerta = await screen.findByRole("alert");
    expect(alerta.textContent).toContain("No pudimos dibujar el mapa");
    expect(within(alerta).getByRole("button", { name: "Reintentar" })).toBeTruthy();
    const tabla = screen.getByRole("table", { name: "Tramos de la capa con su estado y sus km" });
    expect(within(tabla).getAllByRole("row")).toHaveLength(3);
  });
});
