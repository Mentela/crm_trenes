// @vitest-environment jsdom
import { cleanup, screen, waitFor, within } from "@testing-library/react";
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
      // T1-101: la huella va entera en un campo de solo lectura, con su botón para copiarla (ver «la huella del archivo»).
      "Huella SHA-256: Copiar",
    ]);
    expect((screen.getByRole("textbox", { name: "Huella SHA-256" }) as HTMLInputElement).value).toBe("a".repeat(64));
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

describe("la huella del archivo (T1-101)", () => {
  it("REQ-RED-004: la huella SHA-256 completa se lee, se selecciona y se copia con el teclado", async () => {
    const escrito: string[] = [];
    const portapapeles = { writeText: vi.fn(async (texto: string) => void escrito.push(texto)) };
    Object.defineProperty(navigator, "clipboard", { value: portapapeles, configurable: true });
    mostrar(() => json(informeDeRamales()));
    const huella = (await screen.findByRole("textbox", { name: "Huella SHA-256" })) as HTMLInputElement;
    expect(huella.readOnly).toBe(true);
    expect(huella.value).toBe("a".repeat(64));
    // Con Tab llega al campo, que se selecciona entero para copiarlo con Ctrl+C.
    screen.getByRole("link", { name: "Ver todas las importaciones" }).focus();
    for (let i = 0; i < 10 && document.activeElement !== huella; i++) await userEvent.tab();
    expect(document.activeElement).toBe(huella);
    expect([huella.selectionStart, huella.selectionEnd]).toEqual([0, 64]);
    // Y el botón de al lado la copia y lo anuncia.
    await userEvent.tab();
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Copiar la huella" }));
    await userEvent.keyboard("{Enter}");
    expect(escrito).toEqual(["a".repeat(64)]);
    expect((await screen.findByRole("status")).textContent).toBe("Huella copiada");
  });

  it("REQ-RED-004: cada clic en «Copiar» se vuelve a anunciar: el aviso se vacía antes de escribirse (WCAG 4.1.3)", async () => {
    const portapapeles = { writeText: vi.fn(async () => {}) };
    Object.defineProperty(navigator, "clipboard", { value: portapapeles, configurable: true });
    mostrar(() => json(informeDeRamales()));
    const copiar = await screen.findByRole("button", { name: "Copiar la huella" });
    const aviso = screen.getByRole("status");
    // Lo que el lector ve cambiar en el aviso, en orden.
    const textos: string[] = [];
    const observador = new MutationObserver(() => textos.push(aviso.textContent ?? ""));
    observador.observe(aviso, { childList: true, characterData: true, subtree: true });
    await userEvent.click(copiar);
    await waitFor(() => expect(aviso.textContent).toBe("Huella copiada"));
    await userEvent.click(copiar);
    // El segundo clic vacía el aviso y lo vuelve a escribir: el cambio hace que el lector lo lea otra vez.
    await waitFor(() => expect(textos.filter((t) => t !== "")).toEqual(["Huella copiada", "Huella copiada"]));
    observador.disconnect();
    expect(portapapeles.writeText).toHaveBeenCalledTimes(2);
    expect(textos.slice(textos.indexOf("Huella copiada") + 1, -1)).toContain("");
    expect(aviso.textContent).toBe("Huella copiada");
  });
});
