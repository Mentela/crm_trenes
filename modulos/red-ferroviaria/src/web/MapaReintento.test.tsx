// @vitest-environment jsdom
// T1-101: el «Reintentar» del dibujo del mapa vuelve a pedir su archivo. Un `lazy` de React guarda la promesa fallida y,
// sin volver a crearlo, reintentar mostraría el mismo error sin intentar nada.
import { cleanup, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { capa, tramoDeLaCapa } from "./datosDelMapa.test-utils.ts";
import Mapa from "./Mapa.tsx";
import { json, montar } from "./pruebas.test-utils.tsx";

const archivo = vi.hoisted(() => ({ fallar: true, pedidos: 0 }));

vi.mock("./DibujoDelMapa.tsx", async (original) => {
  archivo.pedidos += 1;
  if (archivo.fallar) throw new Error("No llegó el archivo del dibujo");
  return original();
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("reintentar el dibujo del mapa", () => {
  it("REQ-RED-024: si el archivo del dibujo no llegó, «Reintentar» lo vuelve a pedir y dibuja el mapa", async () => {
    // React avisa en la consola del error que atrapa el límite: es lo esperado acá.
    vi.spyOn(console, "error").mockImplementation(() => {});
    montar(<Mapa params={{}} />, () =>
      json(
        capa({
          features: [
            tramoDeLaCapa({ tramoId: "1", ramal: "c3", kmDesde: 0, kmHasta: 50 }, [
              [-61, -26],
              [-60.5, -26.5],
            ]),
          ],
          sinGeometria: [],
        }),
      ),
    );
    const alerta = await screen.findByRole("alert");
    expect(alerta.textContent).toContain("No pudimos dibujar el mapa");
    const pedidosAntes = archivo.pedidos;
    archivo.fallar = false;
    await userEvent.click(within(alerta).getByRole("button", { name: "Reintentar" }));
    expect(await screen.findByRole("group", { name: /^Mapa de la capa de la concesión/ })).toBeTruthy();
    expect(screen.queryByRole("alert")).toBeNull();
    expect(archivo.pedidos).toBeGreaterThan(pedidosAntes);
  });
});
