// @vitest-environment jsdom
// T1-228: el archivo del dibujo del mapa llegó pero el dibujo falló al pintarse. El aviso no dice que faltó el archivo,
// y «Reintentar» vuelve a pintar con el mismo módulo, sin pedir el archivo de nuevo ni ofrecer recargar la página.
import { cleanup, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ComponentProps } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { capa, tramoDeLaCapa } from "./datosDelMapa.test-utils.ts";
import { json } from "./pruebas.test-utils.tsx";

const dibujo = vi.hoisted(() => ({
  /** Cuántas veces se pidió el archivo del dibujo por su import. */
  pedidos: 0,
  /** Mientras es `true`, el dibujo se carga bien y lanza al pintarse. */
  fallaAlPintar: true,
  /** Las URL que se pidieron aparte, por `importarModulo`. */
  urls: [] as string[],
}));

/** El archivo del dibujo: siempre llega; su componente lanza al pintarse mientras `dibujo.fallaAlPintar`. */
const pedirElDibujo = vi.hoisted(() => async (original: () => Promise<unknown>) => {
  dibujo.pedidos += 1;
  const { default: Real } = (await original()) as typeof import("./DibujoDelMapa.tsx");
  return {
    default: (props: ComponentProps<typeof Real>) => {
      if (dibujo.fallaAlPintar) throw new Error("No se pudo pintar el dibujo");
      return <Real {...props} />;
    },
  };
});

vi.mock("./DibujoDelMapa.tsx", pedirElDibujo);

vi.mock("./importarModulo.ts", () => ({
  importarModulo: async (url: string) => {
    dibujo.urls.push(url);
    return vi.importActual("./DibujoDelMapa.tsx");
  },
}));

const CAPA = () =>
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
  );

/** El mapa en una página recién abierta (registro de módulos vacío), como en MapaReintento.test.tsx. */
async function montarRecienAbierta() {
  const [{ default: Mapa }, { montar }] = await Promise.all([import("./Mapa.tsx"), import("./pruebas.test-utils.tsx")]);
  return montar(<Mapa params={{}} />, CAPA);
}

/**
 * Vacía el registro de módulos y vuelve a declarar el mock (que guarda el módulo que ya entregó): si la pantalla
 * volviera a llamar al import del dibujo, el mock correría de nuevo y el contador de pedidos subiría. Sin esto, el
 * registro devolvería el módulo ya cargado y el pedido no se vería.
 */
function olvidarLoCargado() {
  vi.resetModules();
  vi.doUnmock("./DibujoDelMapa.tsx");
  vi.doMock("./DibujoDelMapa.tsx", pedirElDibujo);
}

beforeEach(() => {
  olvidarLoCargado();
  dibujo.pedidos = 0;
  dibujo.fallaAlPintar = true;
  dibujo.urls = [];
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("el dibujo del mapa llegó y falló al pintarse", () => {
  it("REQ-RED-024: dice que el mapa no se pudo dibujar (no que el archivo no llegó), ofrece «Reintentar» y al reintentar dibuja sin pedir el archivo de nuevo (T1-228)", async () => {
    // React avisa en la consola del error que atrapa el límite: es lo esperado acá.
    vi.spyOn(console, "error").mockImplementation(() => {});
    await montarRecienAbierta();
    const alerta = await screen.findByRole("alert");
    expect(alerta.textContent).toContain("No pudimos dibujar el mapa");
    expect(alerta.textContent).toContain("El mapa no se pudo dibujar");
    expect(alerta.textContent).toContain("La tabla de tramos de abajo tiene los mismos datos");
    expect(alerta.textContent).not.toContain("archivo");
    expect(within(alerta).queryByRole("button", { name: "Recargar la página" })).toBeNull();
    expect(dibujo.pedidos).toBe(1);
    olvidarLoCargado();
    dibujo.fallaAlPintar = false;
    await userEvent.click(within(alerta).getByRole("button", { name: "Reintentar" }));
    expect(await screen.findByRole("group", { name: /^Mapa de la capa de la concesión/ })).toBeTruthy();
    expect(screen.queryByRole("alert")).toBeNull();
    expect(dibujo.pedidos).toBe(1);
    expect(dibujo.urls).toEqual([]);
  });

  it("REQ-RED-024: si el pintado vuelve a fallar, lo dice sin culpar al archivo, deja reintentar otra vez y la tabla sigue (T1-228)", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    await montarRecienAbierta();
    olvidarLoCargado();
    await userEvent.click(within(await screen.findByRole("alert")).getByRole("button", { name: "Reintentar" }));
    const alerta = await screen.findByRole("alert");
    expect(alerta.textContent).toContain("No pudimos dibujar el mapa");
    expect(alerta.textContent).toContain("tampoco se pudo dibujar");
    expect(alerta.textContent).toContain("La tabla de tramos de abajo tiene los mismos datos");
    expect(alerta.textContent).not.toContain("archivo");
    expect(within(alerta).queryByRole("button", { name: "Recargar la página" })).toBeNull();
    expect(screen.getByRole("table", { name: "Tramos de la capa con su estado y sus km" })).toBeTruthy();
    olvidarLoCargado();
    dibujo.fallaAlPintar = false;
    await userEvent.click(within(alerta).getByRole("button", { name: "Reintentar" }));
    expect(await screen.findByRole("group", { name: /^Mapa de la capa de la concesión/ })).toBeTruthy();
    expect(dibujo.pedidos).toBe(1);
    expect(dibujo.urls).toEqual([]);
  });
});
