// @vitest-environment jsdom
// T1-101: el «Reintentar» del dibujo del mapa vuelve a pedir su archivo. Un `lazy` de React guarda la promesa fallida y,
// sin volver a crearlo, reintentar mostraría el mismo error sin intentar nada. Y nunca se reintenta con el mismo
// especificador: si el error no dice qué archivo falló, se ofrece recargar la página desde el primer fallo (T1-228).
import { cleanup, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { capa, tramoDeLaCapa } from "./datosDelMapa.test-utils.ts";
import { json } from "./pruebas.test-utils.tsx";

const archivo = vi.hoisted(() => ({
  fallar: true,
  pedidos: 0,
  /** El error con que falla el archivo; por omisión, uno que no dice la URL. */
  error: (): Error => new Error("No llegó el archivo del dibujo"),
  /** Las URL que se pidieron aparte, al reintentar con una URL nueva (T1-169). */
  urls: [] as string[],
}));

/** El pedido del archivo del dibujo: cuenta cada vez que se pide y falla mientras `archivo.fallar`. */
const pedirElDibujo = vi.hoisted(() => async (original: () => Promise<unknown>) => {
  archivo.pedidos += 1;
  if (archivo.fallar) throw archivo.error();
  return original();
});

vi.mock("./DibujoDelMapa.tsx", pedirElDibujo);

// En el navegador, un `import()` de una URL nueva es un pedido nuevo: acá se registra la URL y se da el módulo real.
vi.mock("./importarModulo.ts", () => ({
  importarModulo: async (url: string) => {
    archivo.urls.push(url);
    if (archivo.fallar) throw archivo.error();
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

/**
 * El mapa en una página recién abierta: con el registro de módulos vacío (`vi.resetModules` en el `beforeEach`), así el
 * archivo del dibujo no quedó cargado por otro test y su primer pedido pasa por el mock.
 */
async function montarRecienAbierta() {
  const [{ default: MapaNuevo }, { montar: montarNuevo }] = await Promise.all([
    import("./Mapa.tsx"),
    import("./pruebas.test-utils.tsx"),
  ]);
  return montarNuevo(<MapaNuevo params={{}} />, CAPA);
}

/** El chunk del dibujo como lo nombra el navegador al fallar (Chromium y Firefox dicen la URL). */
const CHUNK = `${window.location.origin}/assets/DibujoDelMapa-Ab12.js`;

beforeEach(() => {
  // Cada test arranca sin el archivo del dibujo en el registro de módulos, como una página recién abierta: el mock
  // guarda el módulo que ya entregó, así que se vuelve a declarar.
  vi.resetModules();
  vi.doUnmock("./DibujoDelMapa.tsx");
  vi.doMock("./DibujoDelMapa.tsx", pedirElDibujo);
  archivo.fallar = true;
  archivo.urls = [];
  archivo.error = () => new Error("No llegó el archivo del dibujo");
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("reintentar el dibujo del mapa", () => {
  it("REQ-RED-024: si el archivo del dibujo no llegó y el error no dice cuál, ofrece recargar desde el primer fallo, sin volver a pedirlo por el mismo import (T1-228)", async () => {
    // React avisa en la consola del error que atrapa el límite: es lo esperado acá.
    vi.spyOn(console, "error").mockImplementation(() => {});
    const recargar = vi.fn();
    vi.stubGlobal("location", { ...window.location, reload: recargar });
    await montarRecienAbierta();
    const alerta = await screen.findByRole("alert");
    expect(alerta.textContent).toContain("No pudimos dibujar el mapa");
    expect(alerta.textContent).toContain("El navegador no trajo el archivo del dibujo");
    // Un «Reintentar» volvería a llamar a import("./DibujoDelMapa.tsx"): el navegador devolvería el fallo guardado.
    expect(within(alerta).queryByRole("button", { name: "Reintentar" })).toBeNull();
    const pedidosAntes = archivo.pedidos;
    archivo.fallar = false;
    await userEvent.click(within(alerta).getByRole("button", { name: "Recargar la página" }));
    expect(recargar).toHaveBeenCalledTimes(1);
    expect(archivo.pedidos).toBe(pedidosAntes);
    expect(archivo.urls).toEqual([]);
  });

  it("REQ-RED-024: el segundo intento pide el archivo con una URL nueva: el navegador no devuelve el fallo guardado (T1-169)", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    archivo.error = () => new TypeError(`Failed to fetch dynamically imported module: ${CHUNK}`);
    await montarRecienAbierta();
    const alerta = await screen.findByRole("alert");
    expect(alerta.textContent).toContain("No pudimos dibujar el mapa");
    expect(archivo.urls).toEqual([]);
    archivo.fallar = false;
    await userEvent.click(within(alerta).getByRole("button", { name: "Reintentar" }));
    expect(await screen.findByRole("group", { name: /^Mapa de la capa de la concesión/ })).toBeTruthy();
    expect(archivo.urls).toEqual([`${CHUNK}?reintento=1`]);
  });

  it("REQ-RED-024: si vuelve a fallar con la URL nueva, el próximo reintento pide otra más (T1-169)", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    archivo.error = () => new TypeError(`Failed to fetch dynamically imported module: ${CHUNK}`);
    await montarRecienAbierta();
    const primera = await screen.findByRole("alert");
    // El primer reintento también falla, y el error trae la URL con que se pidió.
    archivo.error = () => new TypeError(`Failed to fetch dynamically imported module: ${CHUNK}?reintento=1`);
    await userEvent.click(within(primera).getByRole("button", { name: "Reintentar" }));
    const alerta = await screen.findByRole("alert");
    expect(archivo.urls).toEqual([`${CHUNK}?reintento=1`]);
    archivo.fallar = false;
    await userEvent.click(within(alerta).getByRole("button", { name: "Reintentar" }));
    expect(await screen.findByRole("group", { name: /^Mapa de la capa de la concesión/ })).toBeTruthy();
    expect(archivo.urls).toEqual([`${CHUNK}?reintento=1`, `${CHUNK}?reintento=2`]);
  });

  it("REQ-RED-024: con el error de Safari (sin la URL del archivo) dice desde el primer fallo que el archivo no llegó y ofrece recargar la página, y la tabla sigue (T1-228)", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const recargar = vi.fn();
    vi.stubGlobal("location", { ...window.location, reload: recargar });
    archivo.error = () => new TypeError("Importing a module script failed.");
    await montarRecienAbierta();
    const alerta = await screen.findByRole("alert");
    expect(alerta.textContent).toContain("No pudimos dibujar el mapa");
    expect(alerta.textContent).toContain("El navegador no trajo el archivo del dibujo");
    expect(alerta.textContent).toContain("Recargá la página para volver a pedirlo");
    expect(alerta.textContent).toContain("La tabla de tramos de abajo tiene los mismos datos");
    expect(alerta.textContent).not.toContain("Volvimos a intentarlo");
    expect(within(alerta).queryByRole("button", { name: "Reintentar" })).toBeNull();
    const pedidosAntes = archivo.pedidos;
    await userEvent.click(within(alerta).getByRole("button", { name: "Recargar la página" }));
    expect(recargar).toHaveBeenCalledTimes(1);
    expect(archivo.pedidos).toBe(pedidosAntes);
    expect(archivo.urls).toEqual([]);
    expect(screen.getByRole("table", { name: "Tramos de la capa con su estado y sus km" })).toBeTruthy();
  });
});
