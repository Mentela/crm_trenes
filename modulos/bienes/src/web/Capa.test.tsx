// @vitest-environment jsdom
import { cleanup, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import Capa from "./Capa.tsx";
import { aplicarHojaDeBienes, geometria, TOKENS } from "./geometria.test-utils.ts";
import type { ItemDeLaCapa } from "./modelo.ts";
import { json, montar, nunca } from "./pruebas.test-utils.tsx";

const item = (bienId: string, cambios: Partial<ItemDeLaCapa>): ItemDeLaCapa => ({
  bienId,
  clase: "transferido",
  tipo: "via",
  descripcion: `Bien ${bienId}`,
  linea: "belgrano",
  ramal: "c3",
  km: 10,
  actoDeAfectacion: null,
  tramo: { tramoId: "trm_c3", kmDesde: 0, kmHasta: 100 },
  situacion: "en-operacion",
  estado: "en_operacion",
  ...cambios,
});

const CAPA: ItemDeLaCapa[] = [
  item("b1", { descripcion: "Vía del km 10" }),
  item("b2", { descripcion: "Vía del km 20", km: 20 }),
  item("b3", {
    descripcion: "Puente del km 150",
    tipo: "obra_de_arte",
    km: 150.25,
    tramo: { tramoId: "trm_c3b", kmDesde: 100, kmHasta: 200 },
    situacion: "en-traspaso",
    estado: "en_traspaso",
  }),
  item("b4", {
    descripcion: "Galpón afectado",
    km: 250,
    tramo: null,
    situacion: null,
    estado: "fuera_de_la_concesion",
    actoDeAfectacion: { referencia: "Resolución 12/2027", fecha: "2027-02-01" },
  }),
  item("b5", {
    descripcion: "Vía del C-14",
    ramal: "c14",
    km: 20,
    tramo: { tramoId: "trm_c14", kmDesde: 0, kmHasta: 500 },
    situacion: "clausurado-transitorio",
    estado: "sin_operacion",
  }),
];

const pagina = (bienes: ItemDeLaCapa[], fecha = "2027-03-01", siguiente: string | null = null) =>
  json({ fecha, bienes, siguiente });
const mostrar = (responder: Parameters<typeof montar>[1]) => montar(<Capa params={{}} />, responder);

beforeEach(() => localStorage.clear());
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("pantalla de la capa geográfica de bienes", () => {
  it("REQ-BIE-008: mientras carga, anuncia la carga una sola vez y muestra el título", () => {
    mostrar(nunca);
    expect(screen.getByRole("heading", { level: 1, name: "Capa geográfica de bienes" })).toBeTruthy();
    expect(screen.getAllByRole("status").map((s) => s.textContent)).toEqual(["Cargando tramos y bienes…"]);
    expect(screen.queryByRole("img")).toBeNull();
  });

  it("REQ-BIE-008: sin bienes ubicados por km, un estado vacío que dice por qué", async () => {
    mostrar(() => pagina([]));
    expect(await screen.findByRole("heading", { name: "No hay bienes ubicados por km" })).toBeTruthy();
    expect(screen.queryByRole("img")).toBeNull();
  });

  it("REQ-BIE-008: si la API falla, el error lo dice y deja reintentar", async () => {
    let fallar = true;
    mostrar(() => (fallar ? json({ title: "x", status: 502, codigo: "x" }, 502) : pagina(CAPA)));
    const alerta = await screen.findByRole("alert");
    expect(alerta.textContent).toContain("No pudimos cargar tramos y bienes");
    fallar = false;
    await userEvent.click(within(alerta).getByRole("button", { name: "Reintentar" }));
    expect(await screen.findByRole("img", { name: /Ramal C3/ })).toBeTruthy();
  });

  it("REQ-BIE-008: muestra cada tramo con su estado en una tira por ramal, con leyenda y su descripción en palabras", async () => {
    mostrar(() => pagina(CAPA));
    const c3 = await screen.findByRole("img", { name: /Ramal C3/ });
    expect(c3.getAttribute("aria-label")).toBe(
      "Ramal C3 de Belgrano, del km 0,000 al 250,000: km 0,000 a 100,000 en operación (2 bienes); " +
        "km 100,000 a 200,000 en traspaso (1 bien); km 250,000 fuera de la concesión (1 bien)",
    );
    expect(screen.getByRole("img", { name: /Ramal C14/ }).getAttribute("aria-label")).toContain(
      "km 0,000 a 500,000 sin operación (1 bien)",
    );
    const leyenda = screen.getByRole("list", { name: "Estados del tramo" });
    expect(
      within(leyenda)
        .getAllByRole("listitem")
        .map((i) => i.textContent),
    ).toEqual(["En operación", "Sin operación", "En traspaso", "Fuera de la concesión", "Sin situación registrada"]);
  });

  it("REQ-BIE-008: cada tramo de la tira lleva la marca de su estado (no solo el color) y la leyenda usa las mismas muestras", async () => {
    mostrar(() => pagina(CAPA));
    const c3 = await screen.findByRole("img", { name: /Ramal C3/ });
    const marcaDe = (elemento: Element) =>
      [...elemento.classList]
        .filter((c) => /^capa__(tramo|marca)--/.test(c))
        .sort()
        .join(" ");
    const tramos = [...c3.querySelectorAll(".capa__tramo")].map(marcaDe);
    expect(tramos).toEqual([
      "capa__marca--lisa capa__tramo--en_operacion",
      "capa__marca--punteada capa__tramo--en_traspaso",
      "capa__marca--rombo capa__tramo--fuera_de_la_concesion",
    ]);
    const leyenda = screen.getByRole("list", { name: "Estados del tramo" });
    const muestras = [...leyenda.querySelectorAll(".capa__muestra")].map(marcaDe);
    expect(muestras).toEqual([
      "capa__marca--lisa capa__tramo--en_operacion",
      "capa__marca--rayada capa__tramo--sin_operacion",
      "capa__marca--punteada capa__tramo--en_traspaso",
      "capa__marca--rombo capa__tramo--fuera_de_la_concesion",
      "capa__marca--contorno capa__tramo--sin_situacion",
    ]);
    for (const tramo of tramos) expect(muestras).toContain(tramo);
  });

  it("REQ-BIE-008: los bienes fuera de la concesión a los dos lados de un tramo se dibujan por km, sin taparlo", async () => {
    const fuera = { tramo: null, situacion: null, estado: "fuera_de_la_concesion" } as const;
    mostrar(() =>
      pagina([
        item("antes", { km: 0, ...fuera }),
        item("dentro", { km: 70, tramo: { tramoId: "trm_c3", kmDesde: 50, kmHasta: 100 } }),
        item("despues", { km: 200, ...fuera }),
      ]),
    );
    const c3 = await screen.findByRole("img", { name: /Ramal C3/ });
    expect(c3.getAttribute("aria-label")).toBe(
      "Ramal C3 de Belgrano, del km 0,000 al 200,000: km 0,000 fuera de la concesión (1 bien); " +
        "km 50,000 a 100,000 en operación (1 bien); km 200,000 fuera de la concesión (1 bien)",
    );
    const posiciones = [...c3.querySelectorAll<HTMLElement>(".capa__tramo")].map((t) => [
      t.style.getPropertyValue("--desde"),
      t.style.getPropertyValue("--largo"),
    ]);
    expect(posiciones).toEqual([
      ["0%", "0%"],
      ["25%", "25%"],
      ["100%", "0%"],
    ]);
    const filas = within(screen.getByRole("table", { name: "Tramos y bienes" }))
      .getAllByRole("row")
      .slice(1);
    expect(filas.map((f) => f.textContent?.includes("Fuera de la concesión"))).toEqual([true, false, true]);
  });

  // T1-190: lo que mide la tira en Chromium con el marco de la aplicación (medido con Playwright): 305 px a 375 y 890 px
  // a 1280.
  const ANCHOS_DE_LA_TIRA = { "375 px": 305, "1280 px": 890 } as const;

  it("REQ-BIE-008: un tramo corto se dibuja con el ancho en que se lee su marca, a 375 y a 1280 px, sin salir de la tira", async () => {
    aplicarHojaDeBienes();
    mostrar(() =>
      pagina([
        item("al-inicio", {
          km: 0.05,
          tramo: { tramoId: "trm_a", kmDesde: 0, kmHasta: 0.1 },
          situacion: null,
          estado: "sin_situacion",
        }),
        item("largo", { km: 200, tramo: { tramoId: "trm_b", kmDesde: 100, kmHasta: 400 } }),
        item("en-el-medio", {
          km: 500.05,
          tramo: { tramoId: "trm_c", kmDesde: 500, kmHasta: 500.1 },
          situacion: "clausurado-transitorio",
          estado: "sin_operacion",
        }),
        item("al-final", {
          km: 999.95,
          tramo: { tramoId: "trm_d", kmDesde: 999.9, kmHasta: 1000 },
          situacion: "en-traspaso",
          estado: "en_traspaso",
        }),
      ]),
    );
    const c3 = await screen.findByRole("img", { name: /Ramal C3/ });
    const [alInicio, largo, enElMedio, alFinal] = [...c3.querySelectorAll(".capa__tramo")];
    // La marca con el paso más largo es la punteada (un punto cada --esp-2): un tramo corto muestra al menos dos.
    const anchoLegible = 2 * (TOKENS["--esp-2"] as number);
    for (const [pantalla, tira] of Object.entries(ANCHOS_DE_LA_TIRA)) {
      for (const corto of [alInicio, enElMedio, alFinal]) {
        const { izquierda, ancho } = geometria(corto as Element, tira);
        expect(ancho, pantalla).toBeGreaterThanOrEqual(anchoLegible);
        expect(izquierda, pantalla).toBeGreaterThanOrEqual(0);
        expect(izquierda + ancho, pantalla).toBeLessThanOrEqual(tira);
      }
      // Un tramo corto lejos de los extremos sigue en su km; uno largo, en su lugar y con su largo.
      expect(geometria(enElMedio as Element, tira).izquierda, pantalla).toBeCloseTo(tira / 2);
      expect(geometria(largo as Element, tira).izquierda, pantalla).toBeCloseTo(tira / 10);
      expect(geometria(largo as Element, tira).ancho, pantalla).toBeCloseTo((tira * 3) / 10);
    }
  });

  it("REQ-BIE-008: los rombos de los extremos quedan dentro de la tira, sin cambiar el km que anuncian", async () => {
    aplicarHojaDeBienes();
    const fuera = { tramo: null, situacion: null, estado: "fuera_de_la_concesion" } as const;
    mostrar(() =>
      pagina([
        item("primero", { km: 0, ...fuera }),
        item("dentro", { km: 55, tramo: { tramoId: "trm_c3", kmDesde: 50, kmHasta: 60 } }),
        item("medio", { km: 100, ...fuera }),
        item("ultimo", { km: 200, ...fuera }),
      ]),
    );
    const c3 = await screen.findByRole("img", { name: /Ramal C3/ });
    expect(c3.getAttribute("aria-label")).toBe(
      "Ramal C3 de Belgrano, del km 0,000 al 200,000: km 0,000 fuera de la concesión (1 bien); " +
        "km 50,000 a 60,000 en operación (1 bien); km 100,000 fuera de la concesión (1 bien); " +
        "km 200,000 fuera de la concesión (1 bien)",
    );
    const rombos = [...c3.querySelectorAll(".capa__marca--rombo")];
    expect(rombos).toHaveLength(3);
    for (const [pantalla, tira] of Object.entries(ANCHOS_DE_LA_TIRA)) {
      const centros = rombos.map((rombo) => {
        const { izquierda, ancho, transform } = geometria(rombo, tira);
        // El rombo es un cuadrado girado 45° y centrado en su `left`: ocupa media diagonal a cada lado.
        expect(transform).toBe("translateX(-50%) rotate(45deg)");
        const mediaDiagonal = ancho * Math.SQRT1_2;
        expect(izquierda - mediaDiagonal, pantalla).toBeGreaterThanOrEqual(0);
        expect(izquierda + mediaDiagonal, pantalla).toBeLessThanOrEqual(tira);
        return izquierda;
      });
      // El del medio no se mueve de su km.
      expect(centros[1], pantalla).toBeCloseTo(tira / 2);
    }
  });

  it("REQ-BIE-008: la alternativa en tabla lista cada tramo con su estado, la situación en la red y sus bienes", async () => {
    mostrar(() => pagina(CAPA));
    await screen.findByRole("img", { name: /Ramal C3/ });
    const tabla = screen.getByRole("table", { name: "Tramos y bienes" });
    expect(
      within(tabla)
        .getAllByRole("columnheader")
        .map((c) => c.textContent),
    ).toEqual(["Ramal", "Tramo", "Estado", "Situación en la red", "Bienes"]);
    const filas = within(tabla)
      .getAllByRole("row")
      .slice(1)
      .map((f) => f.textContent);
    expect(filas).toHaveLength(4);
    expect(filas[0]).toContain("C3");
    expect(filas[0]).toContain("km 0,000 a 100,000");
    expect(filas[0]).toContain("En operación");
    expect(filas[0]).toContain("Vía del km 10 · km 10,000");
    expect(filas[0]).toContain("Vía del km 20 · km 20,000");
    expect(filas[1]).toContain("En traspaso");
    expect(filas[2]).toContain("Fuera de la concesión");
    expect(filas[2]).toContain("Fuera del anexo I");
    expect(filas[2]).toContain("Resolución 12/2027");
    expect(filas[3]).toContain("Sin operación");
    expect(filas[3]).toContain("Clausurado transitorio");
  });

  it("REQ-BIE-008: a otra fecha pide la capa de ese día y la bajada dice la fecha de la red", async () => {
    const { pedidos } = mostrar((url) => pagina(CAPA, url.searchParams.get("fecha") ?? "2027-03-01"));
    await screen.findByRole("img", { name: /Ramal C3/ });
    expect(screen.getByText("01/03/2027")).toBeTruthy();
    await userEvent.type(screen.getByLabelText("Capa al"), "2027-02-15");
    await waitFor(() => expect(pedidos.at(-1)?.searchParams.get("fecha")).toBe("2027-02-15"));
    expect(await screen.findByText("15/02/2027")).toBeTruthy();
    expect(pedidos.at(-1)?.pathname).toBe("/api/bienes/capa");
  });

  it("manda el alcance elegido y se recorre con el teclado sin pasar por la tira", async () => {
    const { pedidos } = montar(<Capa params={{}} />, () => pagina(CAPA), { lineas: ["belgrano"], ramales: [] });
    await screen.findByRole("img", { name: /Ramal C3/ });
    expect(pedidos[0]?.searchParams.get("linea")).toBe("belgrano");
    const pestanas = within(screen.getByRole("navigation", { name: "Secciones de bienes" })).getAllByRole("link");
    expect(pestanas[2]?.getAttribute("aria-current")).toBe("page");
    const orden = [
      ...pestanas,
      screen.getByLabelText("Capa al"),
      screen.getByRole("region", { name: "Tramos y bienes" }),
    ];
    for (const elemento of orden) {
      await userEvent.tab();
      expect(document.activeElement).toBe(elemento);
    }
  });
});
