// @vitest-environment jsdom
import { cleanup, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ficha, RAMALES, redDePrueba, tramo } from "./datos.test-utils.ts";
import { hoyEnArgentina } from "./modelo.ts";
import { json, montar, nunca, type Responder } from "./pruebas.test-utils.tsx";
import Tira from "./Tira.tsx";

const mostrar = (responder: Responder, permitido?: Parameters<typeof montar>[2]) =>
  montar(<Tira params={{}} />, responder, permitido);

/** Solo el ramal F1 de Belgrano: la barra lo deja elegido. */
const SOLO_F1 = { lineas: ["belgrano"], ramales: ["f1"] };

const fallo = () => json({ title: "Error", status: 500, codigo: "interno" }, 500);

beforeEach(() => localStorage.clear());
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("pantalla de la tira del ramal", () => {
  it("REQ-RED-001: mientras trae los ramales, anuncia la carga una sola vez y ya muestra el título", () => {
    mostrar(nunca);
    expect(screen.getByRole("heading", { level: 1, name: "Tira del ramal" })).toBeTruthy();
    expect(screen.getAllByRole("status").map((s) => s.textContent)).toEqual(["Cargando los ramales…"]);
  });

  it("REQ-RED-001: sin ramales en su alcance, un estado vacío que lo explica", async () => {
    mostrar(redDePrueba({ ramales: { lineas: [] } }));
    expect(await screen.findByRole("heading", { name: "No tenés ramales para ver" })).toBeTruthy();
    expect(screen.queryByRole("img")).toBeNull();
  });

  it("REQ-RED-001: si no llegan los ramales, un error con reintento que vuelve a pedir", async () => {
    let fallar = true;
    const red = redDePrueba({});
    const { pedidos } = mostrar((url) => (fallar ? fallo() : red(url)));
    const alerta = await screen.findByRole("alert");
    expect(alerta.textContent).toContain("No pudimos traer los ramales");
    expect(alerta.textContent).toContain("El servidor no respondió");
    fallar = false;
    await userEvent.click(within(alerta).getByRole("button", { name: "Reintentar" }));
    expect(await screen.findByRole("img", { name: /^Ramal C3/ })).toBeTruthy();
    expect(pedidos.filter((p) => p.pathname === "/api/red/ramales")).toHaveLength(2);
  });

  it("REQ-RED-001: mientras trae la tira, la anuncia con el ramal", async () => {
    const red = redDePrueba({});
    mostrar((url) => (url.pathname === "/api/red/ramales" ? red(url) : nunca()));
    expect(await screen.findByText("Cargando la tira del ramal C3…")).toBeTruthy();
  });

  it("REQ-RED-001: un ramal sin tramos a esa fecha da un estado vacío que dice qué probar", async () => {
    mostrar(redDePrueba({ tramos: () => [] }));
    const hoy = hoyEnArgentina().split("-").reverse().join("/");
    expect(
      await screen.findByRole("heading", { name: `El ramal C3 no tenía tramos concesionados el ${hoy}` }),
    ).toBeTruthy();
    expect(screen.queryByRole("img")).toBeNull();
  });

  it("REQ-RED-001: si la tira falla, un error con reintento", async () => {
    let fallar = true;
    const red = redDePrueba({});
    mostrar((url) => (fallar && url.pathname === "/api/red/tramos" ? fallo() : red(url)));
    const alerta = await screen.findByRole("alert");
    expect(alerta.textContent).toContain("No pudimos cargar la tira del ramal C3");
    fallar = false;
    await userEvent.click(within(alerta).getByRole("button", { name: "Reintentar" }));
    expect(await screen.findByRole("img", { name: /^Ramal C3/ })).toBeTruthy();
  });

  it("REQ-RED-001: muestra el ramal a la fecha con cada tramo, su situación y lo que hay a lo largo de los km", async () => {
    const { pedidos } = mostrar(
      redDePrueba({
        tramos: () => [
          tramo({ tramoId: "1", kmDesde: 0, kmHasta: 10 }),
          tramo({ tramoId: "2", kmDesde: 10, kmHasta: 40 }),
        ],
        situacionEn: (km) => (km < 10 ? "en-operacion" : "clausurado-transitorio"),
      }),
    );
    const figura = await screen.findByRole("img", { name: /^Ramal C3/ });
    expect(figura.getAttribute("aria-label")).toBe(
      "Ramal C3, del km 0,000 al 40,000 (ascendente): km 0,000 a 10,000 en operación; km 10,000 a 40,000 clausurado transitorio. 1 estación, 1 paso a nivel y 1 obra de arte.",
    );
    const hoy = hoyEnArgentina();
    const tramos = pedidos.find((p) => p.pathname === "/api/red/tramos");
    expect(tramos?.searchParams.get("fecha")).toBe(hoy);
    expect(tramos?.searchParams.get("ramal")).toBe("c3");
    // Lo cercano se pide una vez, desde el medio del ramal con un radio que lo cubre entero.
    const cercanos = pedidos.find((p) => p.pathname === "/api/red/ficha" && p.searchParams.get("distanciaKm") !== "0");
    expect(cercanos?.search).toBe(`?fecha=${hoy}&ramal=c3&km=20&distanciaKm=20`);

    const botones = screen.getAllByRole("button", { name: /^Tramo km/ });
    expect(botones.map((b) => b.getAttribute("aria-label"))).toEqual([
      "Tramo km 0,000 a 10,000, en operación: ver la ficha",
      "Tramo km 10,000 a 40,000, clausurado transitorio: ver la ficha",
    ]);
    const leyenda = screen.getByRole("list", { name: "Situación del tramo" });
    expect(
      within(leyenda)
        .getAllByRole("listitem")
        .map((l) => l.textContent),
    ).toEqual(["En operación", "Clausurado transitorio"]);

    const tabla = screen.getByRole("table", { name: "Lo que hay a lo largo del ramal" });
    const filas = within(tabla).getAllByRole("row").slice(1);
    expect(filas.map((f) => f.textContent)).toEqual([
      "km 12,000Paso a nivelRuta 9Vehicular · Barrera automática",
      "km 12,500EstaciónCevil PozoEstación",
      "km 13,000Obra de artePuente metálicoTablero abierto · Regular",
    ]);
  });

  it("REQ-RED-003: un ramal descendente se dibuja en su sentido, del km mayor al menor", async () => {
    mostrar(
      redDePrueba({
        tramos: () => [
          tramo({ tramoId: "2", ramal: "f1", kmDesde: 60, kmHasta: 0 }),
          tramo({ tramoId: "1", ramal: "f1", kmDesde: 100, kmHasta: 60 }),
        ],
        ficha: () =>
          ficha({
            ramal: "f1",
            estaciones: [
              { ...ficha().estaciones[0], estacionId: "e1", nombre: "Origen", km: 95 },
              { ...ficha().estaciones[0], estacionId: "e2", nombre: "Destino", km: 5 },
            ],
            pasosANivel: [],
            obrasDeArte: [],
          }),
      }),
      SOLO_F1,
    );
    const figura = await screen.findByRole("img", { name: /^Ramal F1/ });
    expect(figura.getAttribute("aria-label")).toContain("del km 100,000 al 0,000 (descendente)");
    expect(screen.getByLabelText("Ramal")).toHaveProperty("value", "f1");
    expect(screen.getByText("km 100,000 → 0,000 · descendente")).toBeTruthy();
    // El primer tramo a la izquierda es el que empieza en el km 100.
    const botones = screen.getAllByRole("button", { name: /^Tramo km/ });
    expect(botones[0]?.getAttribute("aria-label")).toContain("km 100,000 a 60,000");
    // Cada tramo en su columna de la tira, de izquierda a derecha (T1-101: grilla por tramo, sin superposiciones).
    expect(botones[0]?.getAttribute("style")).toContain("--columna: 1");
    expect(botones[1]?.getAttribute("style")).toContain("--columna: 2");
    const filas = within(screen.getByRole("table")).getAllByRole("row").slice(1);
    expect(filas.map((f) => f.querySelector("td")?.textContent)).toEqual(["km 95,000", "km 5,000"]);
  });

  it("REQ-RED-001: la tira a otra fecha pide esa fecha y la dice en la bajada", async () => {
    const { pedidos } = mostrar(redDePrueba({}));
    await screen.findByRole("img", { name: /^Ramal C3/ });
    const fecha = screen.getByLabelText("Red al");
    await userEvent.clear(fecha);
    await userEvent.type(fecha, "2027-02-01");
    await waitFor(() =>
      expect(
        pedidos
          .filter((p) => p.pathname === "/api/red/tramos")
          .at(-1)
          ?.searchParams.get("fecha"),
      ).toBe("2027-02-01"),
    );
    expect(await screen.findByText("01/02/2027")).toBeTruthy();
  });

  it("REQ-RED-001: elegir otro ramal trae su tira", async () => {
    const { pedidos } = mostrar(redDePrueba({ tramos: (ramal) => [tramo({ ramal })] }));
    await screen.findByRole("img", { name: /^Ramal C3/ });
    await userEvent.selectOptions(screen.getByLabelText("Ramal"), "u1");
    expect(await screen.findByRole("img", { name: /^Ramal U1/ })).toBeTruthy();
    expect(
      pedidos
        .filter((p) => p.pathname === "/api/red/tramos")
        .at(-1)
        ?.searchParams.get("ramal"),
    ).toBe("u1");
  });

  it("REQ-RED-035: tocar un tramo abre la ficha de ese km, a la fecha de la tira, y lleva el foco a ella", async () => {
    const { pedidos } = mostrar(redDePrueba({ tramos: () => [tramo({ kmDesde: 0, kmHasta: 40 })] }));
    await screen.findByRole("img", { name: /^Ramal C3/ });
    await userEvent.click(screen.getByRole("button", { name: /^Tramo km 0,000 a 40,000/ }));
    const titulo = await screen.findByRole("heading", { level: 2, name: "Ficha del km 20,000" });
    const pedido = pedidos.filter((p) => p.pathname === "/api/red/ficha").at(-1);
    expect(pedido?.search).toBe(`?fecha=${hoyEnArgentina()}&ramal=c3&km=20&distanciaKm=1`);
    expect(await screen.findByRole("heading", { name: "Tramo y situación" })).toBeTruthy();
    const region = titulo.closest("section");
    expect(region?.contains(document.activeElement)).toBe(true);
    const enlace = screen.getByRole("link", { name: "Abrir la ficha en su página" });
    expect(enlace.getAttribute("href")).toBe(`/modulos/red/ficha/${hoyEnArgentina()}/c3/20`);
    await userEvent.click(screen.getByRole("button", { name: "Cerrar la ficha" }));
    expect(screen.queryByRole("heading", { name: "Ficha del km 20,000" })).toBeNull();
  });

  it("REQ-RED-035: el km de algo a lo largo del ramal abre su ficha", async () => {
    const { pedidos } = mostrar(redDePrueba({}));
    await screen.findByRole("img", { name: /^Ramal C3/ });
    await userEvent.click(screen.getByRole("button", { name: "km 12,500: ver la ficha de Cevil Pozo" }));
    expect(await screen.findByRole("heading", { name: "Ficha del km 12,500" })).toBeTruthy();
    expect(
      pedidos
        .filter((p) => p.pathname === "/api/red/ficha")
        .at(-1)
        ?.searchParams.get("km"),
    ).toBe("12.5");
  });

  it("REQ-RED-003: la ficha de un km escrito a mano: con coma decimal; si no es un km, dice cómo corregirlo", async () => {
    const { pedidos } = mostrar(redDePrueba({}));
    await screen.findByRole("img", { name: /^Ramal C3/ });
    const campo = screen.getByLabelText("Km");
    await userEvent.type(campo, "doce");
    await userEvent.click(screen.getByRole("button", { name: "Ver la ficha" }));
    expect(campo.getAttribute("aria-invalid")).toBe("true");
    expect(screen.getByText(/«doce» no es un km/)).toBeTruthy();
    await userEvent.clear(campo);
    await userEvent.type(campo, "7,25{Enter}");
    expect(await screen.findByRole("heading", { name: "Ficha del km 7,250" })).toBeTruthy();
    expect(campo.getAttribute("aria-invalid")).toBeNull();
    expect(
      pedidos
        .filter((p) => p.pathname === "/api/red/ficha")
        .at(-1)
        ?.searchParams.get("km"),
    ).toBe("7.25");
  });

  it("se recorre con el teclado: ramal, fecha, tramos, el km a mano y lo que hay a lo largo, en ese orden", async () => {
    mostrar(
      redDePrueba({
        tramos: () => [
          tramo({ tramoId: "1", kmDesde: 0, kmHasta: 10 }),
          tramo({ tramoId: "2", kmDesde: 10, kmHasta: 40 }),
        ],
      }),
    );
    await screen.findByRole("img", { name: /^Ramal C3/ });
    const orden = [
      screen.getByLabelText("Ramal"),
      screen.getByLabelText("Red al"),
      ...screen.getAllByRole("button", { name: /^Tramo km/ }),
      screen.getByLabelText("Km"),
      screen.getByRole("button", { name: "Ver la ficha" }),
      screen.getByRole("region", { name: "Lo que hay a lo largo del ramal" }),
      screen.getByRole("button", { name: "km 12,000: ver la ficha de Ruta 9" }),
    ];
    await userEvent.click(document.body);
    for (const elemento of orden) {
      await userEvent.tab();
      expect(document.activeElement).toBe(elemento);
    }
    // Enter sobre un tramo abre la ficha de su km medio.
    orden[3]?.focus();
    await userEvent.keyboard("{Enter}");
    expect(await screen.findByRole("heading", { name: "Ficha del km 25,000" })).toBeTruthy();
  });

  it("los ramales se ofrecen agrupados por línea", async () => {
    mostrar(redDePrueba({}));
    await screen.findByRole("img", { name: /^Ramal C3/ });
    const grupos = screen.getByLabelText("Ramal").querySelectorAll("optgroup");
    expect([...grupos].map((g) => [g.label, [...g.querySelectorAll("option")].map((o) => o.textContent)])).toEqual([
      ["Belgrano", ["C3", "F1"]],
      ["Urquiza", ["U1"]],
    ]);
    expect(RAMALES.lineas).toHaveLength(2);
  });
});

describe("la tira en lote, accesible y resistente a errores (T1-101)", () => {
  const tresTramos = () => [
    tramo({ tramoId: "1", kmDesde: 0, kmHasta: 10 }),
    tramo({ tramoId: "2", kmDesde: 10, kmHasta: 20 }),
    tramo({ tramoId: "3", kmDesde: 20, kmHasta: 40 }),
  ];
  const nombres = () => screen.getAllByRole("button", { name: /^Tramo km/ }).map((b) => b.getAttribute("aria-label"));

  it("REQ-RED-005: pide la situación de todos los tramos en un solo pedido, no una ficha por tramo", async () => {
    const { pedidos } = mostrar(
      redDePrueba({
        tramos: tresTramos,
        situacionEn: (km) => (km < 10 ? "en-operacion" : km < 20 ? "sin-circulacion" : null),
      }),
    );
    await screen.findByRole("img", { name: /^Ramal C3/ });
    expect(nombres()).toEqual([
      "Tramo km 0,000 a 10,000, en operación: ver la ficha",
      "Tramo km 10,000 a 20,000, sin circulación: ver la ficha",
      "Tramo km 20,000 a 40,000, sin situación registrada: ver la ficha",
    ]);
    const situaciones = pedidos.filter((p) => p.pathname === "/api/red/situaciones");
    expect(situaciones.map((p) => p.search)).toEqual([`?fecha=${hoyEnArgentina()}&ramal=c3`]);
    // La única ficha que pide la tira es la de lo que hay a lo largo del ramal.
    const fichas = pedidos.filter((p) => p.pathname === "/api/red/ficha");
    expect(fichas.map((p) => p.searchParams.get("distanciaKm"))).toEqual(["20"]);
  });

  it("REQ-RED-005: si la situación no llega, la tira se dibuja igual, lo dice y «Reintentar» la trae", async () => {
    let fallar = true;
    const red = redDePrueba({ tramos: tresTramos });
    const { pedidos } = mostrar((url) => (fallar && url.pathname === "/api/red/situaciones" ? fallo() : red(url)));
    await screen.findByRole("img", { name: /^Ramal C3/ });
    const alerta = await screen.findByRole("alert");
    expect(alerta.textContent).toContain("No pudimos traer la situación de los tramos");
    expect(alerta.textContent).toContain("El servidor no respondió");
    expect(nombres().every((n) => n?.includes("situación no disponible"))).toBe(true);
    const leyenda = screen.getByRole("list", { name: "Situación del tramo" });
    expect(
      within(leyenda)
        .getAllByRole("listitem")
        .map((l) => l.textContent),
    ).toEqual(["Situación no disponible"]);
    expect(
      within(screen.getByRole("table", { name: "Lo que hay a lo largo del ramal" })).getAllByRole("row"),
    ).toHaveLength(4);
    fallar = false;
    await userEvent.click(within(alerta).getByRole("button", { name: "Reintentar" }));
    await waitFor(() => expect(screen.queryByRole("alert")).toBeNull());
    expect(nombres().every((n) => n?.includes("en operación"))).toBe(true);
    expect(pedidos.filter((p) => p.pathname === "/api/red/situaciones")).toHaveLength(2);
    expect(pedidos.filter((p) => p.pathname === "/api/red/tramos")).toHaveLength(1);
  });

  it("REQ-RED-005: la leyenda usa la misma muestra que el tramo, y «sin operación» y «sin circulación» no la comparten", async () => {
    mostrar(
      redDePrueba({
        tramos: tresTramos,
        situacionEn: (km) => (km < 10 ? "sin-operacion" : km < 20 ? "sin-circulacion" : "en-operacion"),
      }),
    );
    const figura = await screen.findByRole("img", { name: /^Ramal C3/ });
    const leyenda = screen.getByRole("list", { name: "Situación del tramo" });
    const muestras = within(leyenda)
      .getAllByRole("listitem")
      .map((l) => [l.textContent, l.querySelector("[aria-hidden]")?.className]);
    expect(muestras).toEqual([
      ["En operación", "red-tira__muestra red-tira__tramo--en-operacion"],
      ["Sin operación", "red-tira__muestra red-tira__tramo--sin-operacion"],
      ["Sin circulación", "red-tira__muestra red-tira__tramo--sin-circulacion"],
    ]);
    const tramos = [...figura.querySelectorAll(".red-tira__pista > *")].map((t) => t.className);
    expect(tramos).toEqual([
      "red-tira__tramo red-tira__tramo--sin-operacion",
      "red-tira__tramo red-tira__tramo--sin-circulacion",
      "red-tira__tramo red-tira__tramo--en-operacion",
    ]);
  });

  it("al cerrar la ficha, el foco vuelve al botón que la abrió (WCAG 2.4.3)", async () => {
    mostrar(redDePrueba({ tramos: tresTramos }));
    await screen.findByRole("img", { name: /^Ramal C3/ });
    const tramo2 = screen.getByRole("button", { name: /^Tramo km 10,000 a 20,000/ });
    await userEvent.click(tramo2);
    await screen.findByRole("heading", { name: "Ficha del km 15,000" });
    await userEvent.click(screen.getByRole("button", { name: "Cerrar la ficha" }));
    expect(screen.queryByRole("heading", { name: "Ficha del km 15,000" })).toBeNull();
    expect(document.activeElement).toBe(tramo2);

    // Lo mismo desde la tabla de lo que hay a lo largo, con el teclado.
    const km = screen.getByRole("button", { name: "km 12,500: ver la ficha de Cevil Pozo" });
    km.focus();
    await userEvent.keyboard("{Enter}");
    expect((await screen.findByRole("heading", { name: "Ficha del km 12,500" })).textContent).toBe(
      "Ficha del km 12,500",
    );
    screen.getByRole("button", { name: "Cerrar la ficha" }).focus();
    await userEvent.keyboard("{Enter}");
    expect(screen.queryByRole("heading", { name: "Ficha del km 12,500" })).toBeNull();
    expect(document.activeElement).toBe(km);
  });

  it("la ficha abierta se recarga a la fecha nueva sin robar el foco, y se cierra al cambiar de ramal", async () => {
    const { pedidos } = mostrar(redDePrueba({ tramos: (ramal) => [tramo({ ramal })] }));
    await screen.findByRole("img", { name: /^Ramal C3/ });
    await userEvent.click(screen.getByRole("button", { name: /^Tramo km 0,000 a 40,000/ }));
    await screen.findByRole("heading", { name: "Ficha del km 20,000" });
    const fecha = screen.getByLabelText("Red al");
    await userEvent.clear(fecha);
    await userEvent.type(fecha, "2027-02-01");
    expect((await screen.findByText("Ramal C3 · al 01/02/2027")).textContent).toBe("Ramal C3 · al 01/02/2027");
    expect(screen.getByRole("heading", { name: "Ficha del km 20,000" }).textContent).toBe("Ficha del km 20,000");
    expect(document.activeElement).toBe(fecha);
    await waitFor(() =>
      expect(
        pedidos.filter((p) => p.pathname === "/api/red/ficha" && p.searchParams.get("distanciaKm") === "1").at(-1)
          ?.search,
      ).toBe("?fecha=2027-02-01&ramal=c3&km=20&distanciaKm=1"),
    );
    await userEvent.selectOptions(screen.getByLabelText("Ramal"), "u1");
    await screen.findByRole("img", { name: /^Ramal U1/ });
    expect(screen.queryByRole("heading", { name: /^Ficha del km/ })).toBeNull();
  });

  /** Cambia la fecha de la tira con la ficha abierta, como lo haría alguien con el teclado. */
  const cambiarLaFecha = async (fecha: string) => {
    const campo = screen.getByLabelText("Red al");
    await userEvent.clear(campo);
    await userEvent.type(campo, fecha);
  };

  it("REQ-RED-035: al cerrar la ficha tras cambiar la fecha, el foco vuelve al mismo tramo de la tira redibujada (WCAG 2.4.3)", async () => {
    mostrar(redDePrueba({ tramos: tresTramos }));
    await screen.findByRole("img", { name: /^Ramal C3/ });
    const antes = screen.getByRole("button", { name: /^Tramo km 10,000 a 20,000/ });
    await userEvent.click(antes);
    await screen.findByRole("heading", { name: "Ficha del km 15,000" });
    await cambiarLaFecha("2027-02-01");
    await screen.findByText("Ramal C3 · al 01/02/2027");
    // La tira se vuelve a dibujar con los datos de la fecha nueva: el botón que abrió la ficha ya no es el mismo.
    const tramo2 = await screen.findByRole("button", { name: /^Tramo km 10,000 a 20,000/ });
    expect(antes.isConnected).toBe(false);
    await userEvent.click(screen.getByRole("button", { name: "Cerrar la ficha" }));
    expect(screen.queryByRole("heading", { name: "Ficha del km 15,000" })).toBeNull();
    expect(document.activeElement).toBe(tramo2);
  });

  it("REQ-RED-035: al cerrar la ficha tras cambiar la fecha, el foco vuelve al km de la tabla que la abrió", async () => {
    mostrar(redDePrueba({ tramos: tresTramos }));
    await screen.findByRole("img", { name: /^Ramal C3/ });
    screen.getByRole("button", { name: "km 12,500: ver la ficha de Cevil Pozo" }).focus();
    await userEvent.keyboard("{Enter}");
    await screen.findByRole("heading", { name: "Ficha del km 12,500" });
    await cambiarLaFecha("2027-02-01");
    await screen.findByText("Ramal C3 · al 01/02/2027");
    const km = await screen.findByRole("button", { name: "km 12,500: ver la ficha de Cevil Pozo" });
    await userEvent.click(screen.getByRole("button", { name: "Cerrar la ficha" }));
    expect(document.activeElement).toBe(km);
  });

  it("REQ-RED-035: si el tramo que abrió la ficha ya no está a la fecha nueva, al cerrarla el foco va al título de la tira, no al body", async () => {
    mostrar(
      redDePrueba({
        tramos: (_ramal, fecha) =>
          fecha === "2027-02-01" ? [tramo({ tramoId: "9", kmDesde: 0, kmHasta: 40 })] : tresTramos(),
      }),
    );
    await screen.findByRole("img", { name: /^Ramal C3/ });
    await userEvent.click(screen.getByRole("button", { name: /^Tramo km 10,000 a 20,000/ }));
    await screen.findByRole("heading", { name: "Ficha del km 15,000" });
    await cambiarLaFecha("2027-02-01");
    await screen.findByRole("button", { name: /^Tramo km 0,000 a 40,000/ });
    await userEvent.click(screen.getByRole("button", { name: "Cerrar la ficha" }));
    expect(document.activeElement).not.toBe(document.body);
    expect(document.activeElement).toBe(screen.getByRole("heading", { level: 2, name: "Ramal C3" }));
  });

  it("REQ-RED-035: si la ficha se cierra mientras la tira de la fecha nueva todavía carga, el foco va al título de la tira", async () => {
    const red = redDePrueba({ tramos: tresTramos });
    mostrar((url) =>
      url.pathname === "/api/red/tramos" && url.searchParams.get("fecha") === "2027-02-01" ? nunca() : red(url),
    );
    await screen.findByRole("img", { name: /^Ramal C3/ });
    await userEvent.click(screen.getByRole("button", { name: /^Tramo km 10,000 a 20,000/ }));
    await screen.findByRole("heading", { name: "Ficha del km 15,000" });
    await cambiarLaFecha("2027-02-01");
    await screen.findByText("Cargando la tira del ramal C3…");
    await userEvent.click(screen.getByRole("button", { name: "Cerrar la ficha" }));
    expect(document.activeElement).toBe(screen.getByRole("heading", { level: 2, name: "Ramal C3" }));
  });

  it("si el ramal es más largo que el radio de la ficha, avisa que lo que hay a lo largo puede estar incompleto", async () => {
    const { pedidos } = mostrar(redDePrueba({ tramos: () => [tramo({ kmDesde: 0, kmHasta: 2500 })] }));
    await screen.findByRole("img", { name: /^Ramal C3/ });
    const cercanos = pedidos.find((p) => p.pathname === "/api/red/ficha");
    expect(cercanos?.search).toBe(`?fecha=${hoyEnArgentina()}&ramal=c3&km=1250&distanciaKm=1000`);
    const aviso = screen.getByRole("note");
    expect(aviso.textContent).toBe(
      "Este listado puede estar incompleto: el ramal es más largo de lo que abarca una consulta, y muestra lo que hay a hasta 1.000 km del km 1.250,000. Para lo que falte, abrí la ficha de un km.",
    );
    // Un ramal que entra entero no lleva el aviso.
    cleanup();
    mostrar(redDePrueba({}));
    await screen.findByRole("img", { name: /^Ramal C3/ });
    expect(screen.queryByRole("note")).toBeNull();
  });

  it("los tramos ocupan columnas propias en el sentido del ramal, con un hueco donde no hay tramo", async () => {
    mostrar(
      redDePrueba({
        tramos: () => [
          tramo({ tramoId: "1", kmDesde: 0, kmHasta: 10 }),
          tramo({ tramoId: "2", kmDesde: 20, kmHasta: 40 }),
        ],
      }),
    );
    const figura = await screen.findByRole("img", { name: /^Ramal C3/ });
    const lienzo = figura.closest(".red-tira__lienzo") as HTMLElement;
    expect(lienzo.style.getPropertyValue("--columnas")).toBe(
      "minmax(var(--red-tramo-minimo), 25fr) minmax(0, 25fr) minmax(var(--red-tramo-minimo), 50fr)",
    );
    const columnas = screen
      .getAllByRole("button", { name: /^Tramo km/ })
      .map((b) => b.style.getPropertyValue("--columna"));
    expect(columnas).toEqual(["1", "3"]);
  });
});
