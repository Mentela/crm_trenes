// @vitest-environment jsdom
import { cleanup, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { PasivoRelevado, PuntoRelevado } from "./api.ts";
import Campo from "./Campo.tsx";
import { escrituraDePunto, RUTA_DE_PASIVOS, RUTA_DE_PUNTOS } from "./modelo.ts";
import { CUADRILLA, json, montar, nuevaCola, nunca, type Responder, sinRed } from "./pruebas.test-utils.tsx";

const punto: PuntoRelevado = {
  id: "pt_1",
  linea: "belgrano",
  ramal: "c3",
  km: 12.4,
  descripcion: "Banquina con residuos de balasto",
  relevadoEl: "2026-11-20",
  cantidadDeFotos: 3,
};

const pasivo: PasivoRelevado = {
  id: "pa_1",
  linea: "belgrano",
  ramal: "c3",
  kmInicio: 12.4,
  kmFin: 12.65,
  tipo: "basural",
  descripcion: null,
  extensionEstimadaM: 250,
  relevadoEl: "2026-11-21",
  cantidadDeFotos: 2,
};

const listados =
  (puntos: PuntoRelevado[], pasivos: PasivoRelevado[], siguiente: string | null = null): Responder =>
  ({ url }) =>
    url.pathname === RUTA_DE_PUNTOS ? json({ puntos, siguiente }) : json({ pasivos, siguiente });

const mostrar = (responder: Responder, opciones?: Parameters<typeof montar>[2]) =>
  montar((cola) => <Campo params={{}} cola={cola} />, responder, opciones);

const altaDePrueba = escrituraDePunto(
  { linea: "belgrano", ramal: "c3", relevadoEl: "2026-11-27", km: "12,4", descripcion: "Banquina" },
  [
    {
      id: "f1",
      nombre: "a.jpg",
      tipo: "image/jpeg",
      tamano: 3,
      contenido: "/9j/",
      archivo: {},
      dispositivo: { tomadaEn: "2026-11-26T10:00:00.000Z", posicion: { lat: -26.75, lon: -65.2 } },
    },
  ],
);

beforeEach(() => localStorage.clear());
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("portada de la app de campo de la línea de base", () => {
  it("REQ-AMB-001: mientras carga, anuncia la carga de los puntos y de los pasivos", () => {
    mostrar(nunca);
    expect(screen.getByRole("heading", { level: 1, name: "Relevamiento de campo" })).toBeTruthy();
    const estados = screen.getAllByRole("status").map((s) => s.textContent);
    expect(estados).toContain("Cargando puntos de la línea de base…");
    expect(estados).toContain("Cargando pasivos de la línea de base…");
  });

  it("REQ-AMB-001: sin nada relevado, estados vacíos que llevan a capturar", async () => {
    mostrar(listados([], []));
    expect(await screen.findByRole("heading", { name: "Todavía no hay puntos relevados" })).toBeTruthy();
    expect(await screen.findByRole("heading", { name: "Todavía no hay pasivos relevados" })).toBeTruthy();
    const capturar = screen.getAllByRole("link", { name: "Capturar punto" });
    expect(capturar.every((a) => a.getAttribute("href") === "/modulos/ambiente/campo/punto")).toBe(true);
    expect(await screen.findByRole("heading", { name: "Nada pendiente de envío" })).toBeTruthy();
  });

  it("REQ-AMB-001: si la API falla, el error lo dice y deja reintentar", async () => {
    const usuario = userEvent.setup();
    let estado = 403;
    mostrar(({ url }) =>
      url.pathname === RUTA_DE_PUNTOS
        ? estado === 200
          ? json({ puntos: [punto], siguiente: null })
          : json({ title: "Prohibido" }, estado)
        : json({ pasivos: [], siguiente: null }),
    );
    const error = await screen.findByRole("alert");
    expect(error.textContent).toContain("No pudimos cargar puntos de la línea de base");
    expect(error.textContent).toContain("Tu rol no permite ver la línea de base.");
    estado = 200;
    await usuario.click(within(error).getByRole("button", { name: "Reintentar" }));
    expect(await screen.findByText("Banquina con residuos de balasto")).toBeTruthy();
  });

  it("REQ-AMB-001 y REQ-AMB-002: muestra lo relevado con ramal, km, fecha y cantidad de fotos", async () => {
    mostrar(listados([punto], [pasivo]));
    await screen.findByText("Banquina con residuos de balasto");
    await screen.findByText("Basural");
    const puntos = screen.getByRole("table", { name: "Puntos de la línea de base" });
    const fila = within(puntos).getAllByRole("row")[1] as HTMLElement;
    expect(
      within(fila)
        .getAllByRole("cell")
        .map((c) => c.textContent),
    ).toEqual(["Ramal c3km 12,400", "Banquina con residuos de balasto", "20/11/2026", "3"]);
    const pasivos = screen.getByRole("table", { name: "Pasivos de la línea de base" });
    const otra = within(pasivos).getAllByRole("row")[1] as HTMLElement;
    expect(
      within(otra)
        .getAllByRole("cell")
        .map((c) => c.textContent),
    ).toEqual(["Basural", "Ramal c3km 12,400 a 12,650", "250", "—", "21/11/2026", "2"]);
  });

  it("REQ-AMB-001: con más de una página, dice que se ven los primeros", async () => {
    mostrar(listados([punto], [pasivo], "pt_1"));
    expect(await screen.findByText(/Se ven los primeros 50 puntos de la vista/)).toBeTruthy();
    expect(await screen.findByText(/Se ven los primeros 50 pasivos de la vista/)).toBeTruthy();
  });

  it("REQ-AMB-001: pide a la API solo la línea y el ramal de la vista; la API filtra por el alcance del token", async () => {
    const { pedidos } = mostrar(listados([], []), { permitido: { lineas: ["belgrano"], ramales: ["c3"] } });
    await screen.findByRole("heading", { name: "Todavía no hay pasivos relevados" });
    const lecturas = pedidos.filter((p) => p.metodo === "GET");
    expect(lecturas.map((p) => `${p.url.pathname}${p.url.search}`).sort()).toEqual([
      `${RUTA_DE_PASIVOS}?linea=belgrano&ramal=c3&limite=50`,
      `${RUTA_DE_PUNTOS}?linea=belgrano&ramal=c3&limite=50`,
    ]);
    expect(screen.getByText("Belgrano · Ramal c3")).toBeTruthy();
  });

  it("REQ-AMB-001: lo pendiente se envía con «Enviar ahora» y dice si sigue sin conexión", async () => {
    const usuario = userEvent.setup();
    const cola = nuevaCola();
    await cola.encolar(altaDePrueba, CUADRILLA);
    let conSenal = false;
    const { escrituras } = mostrar(
      (pedido) =>
        pedido.metodo === "POST" ? (conSenal ? json({ id: "pt_9" }, 201) : sinRed()) : listados([], [])(pedido),
      { cola },
    );
    const pendientes = await screen.findByRole("list", { name: "Registros guardados en el teléfono" });
    expect(within(pendientes).getByRole("listitem").textContent).toContain("Pendiente de envío");

    // La pantalla intenta sola al abrir con conexión; sin señal, queda pendiente.
    await waitFor(() => expect(escrituras()).toHaveLength(1));
    const enviar = screen.getByRole("button", { name: "Enviar ahora" });
    await usuario.click(enviar);
    expect(await screen.findByText(/Sigue sin conexión/)).toBeTruthy();

    conSenal = true;
    await usuario.click(enviar);
    expect(await screen.findByText("Se envió 1 registro.")).toBeTruthy();
    expect(await screen.findByRole("heading", { name: "Nada pendiente de envío" })).toBeTruthy();
    expect(new Set(escrituras().map((e) => e.encabezados.get("idempotency-key"))).size).toBe(1);
    expect(screen.getByRole("button", { name: "Enviar ahora" }).hasAttribute("disabled")).toBe(true);
  });

  it("ante el 403 de rol reservado no habilitado, avisa que revisen la asignación de roles y retiene lo pendiente", async () => {
    const usuario = userEvent.setup();
    const cola = nuevaCola();
    await cola.encolar(altaDePrueba, CUADRILLA);
    const rolNoHabilitado = () =>
      json({ title: "Rol no habilitado", status: 403, codigo: "rol-reservado-no-habilitado" }, 403);
    const { escrituras } = mostrar(
      (pedido) => (pedido.metodo === "POST" ? rolNoHabilitado() : listados([], [])(pedido)),
      { cola },
    );
    await screen.findByRole("list", { name: "Registros guardados en el teléfono" });
    await waitFor(() => expect(escrituras()).toHaveLength(1));

    await usuario.click(screen.getByRole("button", { name: "Enviar ahora" }));
    const estado = await screen.findByText(/asignación de roles/);
    expect(estado.textContent).toBe(
      "Tu usuario tiene un rol que no corresponde a tu empresa: pedí que revisen tu asignación de roles. Lo pendiente queda guardado en el teléfono.",
    );
    expect(estado.textContent).not.toContain("rechaz");
    // No es un rechazo del registro: sigue pendiente, sin motivo ni «Descartar».
    const item = within(screen.getByRole("list", { name: "Registros guardados en el teléfono" })).getByRole("listitem");
    expect(item.textContent).toContain("Pendiente de envío");
    expect(within(item).queryByRole("button", { name: /Descartar/ })).toBeNull();
  });

  it("un 403 con otro código sigue siendo un rechazo con su motivo junto al registro", async () => {
    const cola = nuevaCola();
    await cola.encolar(altaDePrueba, CUADRILLA);
    const { escrituras } = mostrar(
      (pedido) =>
        pedido.metodo === "POST"
          ? json({ title: "Fuera de alcance", status: 403, codigo: "fuera-de-alcance" }, 403)
          : listados([], [])(pedido),
      { cola },
    );
    // La pantalla intenta sola al abrir con conexión; ese 403 es un rechazo definitivo del registro.
    await waitFor(() => expect(escrituras()).toHaveLength(1));
    await screen.findByText("Rechazado");
    const item = within(screen.getByRole("list", { name: "Registros guardados en el teléfono" })).getByRole("listitem");
    expect(item.textContent).toContain("La API lo rechazó (403)");
    expect(within(item).getByRole("button", { name: /Descartar/ })).toBeTruthy();
    expect(screen.queryByText(/asignación de roles/)).toBeNull();
  });

  it("se recorre con el teclado: las acciones de captura, las pestañas y las tablas", async () => {
    const usuario = userEvent.setup();
    mostrar(listados([punto], [pasivo]));
    await screen.findByText("Basural");
    const vistos: string[] = [];
    for (let i = 0; i < 7; i++) {
      await usuario.tab();
      const activo = document.activeElement as HTMLElement;
      vistos.push(activo.getAttribute("aria-label") ?? activo.textContent ?? "");
    }
    expect(vistos).toEqual([
      "Capturar punto",
      "Capturar pasivo",
      "Relevamiento de campo",
      "Capturar punto",
      "Capturar pasivo",
      "Puntos de la línea de base",
      "Pasivos de la línea de base",
    ]);
  });
});
