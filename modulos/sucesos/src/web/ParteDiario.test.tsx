// @vitest-environment jsdom
import { cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it } from "vitest";
import { clasesDe, reglasDe } from "./estilos.test-utils.ts";
import type { NovedadDelParte, ParteDelDia } from "./informes.ts";
import ParteDiario from "./ParteDiario.tsx";
import {
  conRutasQueFallan,
  consultaDe,
  json,
  montar,
  nunca,
  type Pedido,
  porRuta,
  type Responder,
  refetchFallido,
} from "./pruebas.test-utils.tsx";

/** 09:00 del viernes 10/9/2027 en la hora oficial. */
const AHORA = new Date("2027-09-10T12:00:00Z");
const PARTE = "/api/sucesos/parte-diario";

const novedad = (cambios: Partial<NovedadDelParte> = {}): NovedadDelParte => ({
  sucesoId: "suc_1",
  numero: "BEL-2027-0007",
  linea: "belgrano",
  ramal: "c3",
  km: 210.5,
  horaSuceso: "2027-09-10T10:00:00.000Z",
  clase: "accidente",
  categoria: "descarrilamiento",
  subtipo: null,
  gravedad: "accidente_leve",
  interrumpe: true,
  victimas: { fatales: 0, heridosGraves: 1, heridosLeves: 0 },
  normalizadoEn: null,
  cerradoEn: null,
  ...cambios,
});

const parte = (cambios: Partial<ParteDelDia> = {}): ParteDelDia => ({
  dia: "2027-09-10",
  corte: "2027-09-10T12:00:00.000Z",
  completo: false,
  seRemite: true,
  filtro: { linea: null },
  novedadesDelDia: [novedad()],
  novedadesAnteriores: [
    novedad({
      sucesoId: "suc_2",
      numero: "BEL-2027-0005",
      horaSuceso: "2027-09-08T15:00:00.000Z",
      clase: "incidente",
      categoria: "incidencia",
      gravedad: "incidente",
      interrumpe: false,
      victimas: { fatales: 0, heridosGraves: 0, heridosLeves: 0 },
      normalizadoEn: "2027-09-08T20:00:00.000Z",
    }),
  ],
  ampliaciones: [
    { sucesoId: "suc_2", numero: "BEL-2027-0005", tipo: "expediente_presentado", en: "2027-09-10T11:00:00.000Z" },
  ],
  cortesDeVia: [
    {
      sucesoId: "suc_1",
      numero: "BEL-2027-0007",
      linea: "belgrano",
      ramal: "c3",
      km: 210.5,
      desde: "2027-09-10T10:00:00.000Z",
      minutos: 120,
    },
  ],
  ...cambios,
});

const VACIO = parte({ novedadesDelDia: [], novedadesAnteriores: [], ampliaciones: [], cortesDeVia: [] });

const abrir = (r: Responder, ahora = AHORA) =>
  montar((cliente) => <ParteDiario params={{}} ahora={ahora} cliente={cliente} />, r);

const partes = (pedidos: Pedido[]) => pedidos.filter((p) => p.ruta.startsWith(PARTE));
const encabezado = () => screen.getByRole("heading", { level: 1 }).closest("header")?.textContent ?? "";

afterEach(cleanup);

describe("parte diario: estados de la página", () => {
  it("REQ-SUC-018: mientras llega el parte, lo dice sin mostrar novedades a medias", () => {
    abrir(() => nunca());
    expect(screen.getByRole("heading", { level: 1, name: "Parte diario de novedades" })).toBeTruthy();
    expect(screen.getAllByRole("status").map((s) => s.textContent)).toContain("Cargando el parte del 10/09/2027…");
    expect(screen.queryByRole("table")).toBeNull();
  });

  it("REQ-SUC-018: si la API no responde, lo dice y deja reintentar con el teclado", async () => {
    const usuario = userEvent.setup();
    let intentos = 0;
    abrir(porRuta({ [PARTE]: () => (++intentos === 1 ? json({ title: "Error" }, 503) : json(parte())) }));
    const alerta = await screen.findByRole("alert");
    expect(within(alerta).getByText("No pudimos traer el parte")).toBeTruthy();
    expect(alerta.textContent).toContain("El servidor no respondió.");
    within(alerta).getByRole("button", { name: "Reintentar" }).focus();
    await usuario.keyboard("{Enter}");
    expect(await screen.findByRole("table", { name: "Novedades del día" })).toBeTruthy();
  });

  it("REQ-SUC-018: sin permiso, lo dice y no ofrece reintentar", async () => {
    abrir(porRuta({ [PARTE]: () => json({ title: "Prohibido" }, 403) }));
    const alerta = await screen.findByRole("alert");
    expect(alerta.textContent).toContain("Tu rol no permite ver el parte diario.");
    expect(within(alerta).queryByRole("button")).toBeNull();
  });

  it("REQ-SUC-018: con demasiados sucesos, dice que se pida por línea", async () => {
    abrir(
      porRuta({
        [PARTE]: () => json({ title: "Demasiados", detail: "Hay más de 1000 sucesos: pedilo por línea" }, 422),
      }),
    );
    const alerta = await screen.findByRole("alert");
    expect(alerta.textContent).toContain("Hay más de 1000 sucesos: pedilo por línea");
  });

  it("REQ-SUC-018: un día sin novedades lo dice en cada sección", async () => {
    abrir(porRuta({ [PARTE]: () => json(VACIO) }));
    expect(await screen.findByRole("heading", { name: "Sin novedades este día" })).toBeTruthy();
    expect(screen.getByRole("heading", { name: "Ningún suceso anterior abierto" })).toBeTruthy();
    expect(screen.getByRole("heading", { name: "Sin ampliaciones" })).toBeTruthy();
    expect(screen.getByText("No hay cortes de vía vigentes.")).toBeTruthy();
    expect(encabezado()).toContain("Sin novedades");
  });
});

describe("parte diario: el contenido", () => {
  it("REQ-SUC-018: muestra las novedades del día, las anteriores abiertas, las ampliaciones y los cortes de vía", async () => {
    abrir(porRuta({ [PARTE]: () => json(parte()) }));
    const delDia = await screen.findByRole("table", { name: "Novedades del día" });
    const fila = within(delDia).getAllByRole("row")[1] as HTMLElement;
    expect(within(fila).getByRole("link", { name: "BEL-2027-0007" }).getAttribute("href")).toBe(
      "/modulos/sucesos/suc_1",
    );
    expect(fila.textContent).toContain("Belgrano · ramal c3 · km 210,500");
    expect(fila.textContent).toContain("1 herido grave");
    expect(fila.textContent).toContain("Interrumpe");
    const anteriores = screen.getByRole("table", { name: "Sucesos anteriores abiertos" });
    expect(anteriores.textContent).toContain("BEL-2027-0005");
    expect(anteriores.textContent).toContain("Normalizado");
    expect(screen.getByRole("table", { name: "Ampliaciones" }).textContent).toContain("Expediente presentado");
    const cortes = screen.getByRole("list", { name: "Cortes de vía vigentes" });
    expect(cortes.textContent).toContain("BEL-2027-0007");
    expect(cortes.textContent).toContain("2 h");
  });

  it("REQ-SUC-018: la bajada resume el día y aclara que el parte de hoy llega hasta ahora", async () => {
    abrir(porRuta({ [PARTE]: () => json(parte()) }));
    await screen.findByRole("table", { name: "Novedades del día" });
    expect(encabezado()).toContain("1 novedad del día");
    expect(encabezado()).toContain("1 suceso anterior abierto");
    expect(encabezado()).toContain("1 corte de vía");
    expect(encabezado()).toContain("En curso: llega hasta las 09:00");
  });

  it("REQ-SUC-018: el parte de hoy todavía no corre: su reloj empieza mañana", async () => {
    abrir(porRuta({ [PARTE]: () => json(parte()) }));
    const remision = await screen.findByRole("region", { name: "Remisión a la CNRT" });
    expect(remision.textContent).toContain("se emite el 11/09/2027 y vence al terminar ese día");
    expect(within(remision).queryByRole("group")).toBeNull();
  });

  it("REQ-SUC-018: el parte de ayer muestra su reloj con la norma; el envío no se da por hecho", async () => {
    const usuario = userEvent.setup();
    const r = abrir(
      porRuta({
        [PARTE]: (p) => json(parte({ dia: consultaDe(p).dia ?? "", completo: true })),
        "/api/sucesos/documentos-a-la-cnrt": () => json({ veTodasLasEmpresas: true, documentos: [], siguiente: null }),
      }),
    );
    await screen.findByRole("table", { name: "Novedades del día" });
    await usuario.click(screen.getByRole("button", { name: "Día anterior" }));
    const reloj = await screen.findByRole("group", { name: "Parte diario a la CNRT" });
    expect(reloj.textContent).toContain("SO-PE-001 V.1.5 y V.1.12");
    expect(reloj.textContent).toContain("restan");
    const remision = screen.getByRole("region", { name: "Remisión a la CNRT" });
    expect(within(remision).getByText(/^Estado:/).textContent).toBe("Estado: Pendiente");
    expect(remision.textContent).toContain("No hay ningún parte emitido de Belgrano");
    expect(within(remision).getByRole("button").textContent).toBe("Emitir el parte de Belgrano");
    expect(encabezado()).toContain("Completo");
    expect(partes(r.pedidos).map((p) => consultaDe(p).dia)).toEqual(["2027-09-10", "2027-09-09"]);
  });
});

describe("parte diario por páginas", () => {
  it("REQ-SUC-018: con más sucesos que una página, pide las siguientes con el cursor y muestra el parte entero", async () => {
    const segunda = novedad({ sucesoId: "suc_3", numero: "BEL-2027-0009", horaSuceso: "2027-09-10T11:00:00.000Z" });
    const r = abrir(
      porRuta({
        [PARTE]: (p) =>
          consultaDe(p).despuesDe === "pagina-2"
            ? json(parte({ novedadesAnteriores: [], ampliaciones: [], cortesDeVia: [], novedadesDelDia: [segunda] }))
            : json(parte({ siguiente: "pagina-2" })),
      }),
    );
    const tabla = await screen.findByRole("table", { name: "Novedades del día" });
    expect(within(tabla).getByText("BEL-2027-0007")).toBeTruthy();
    expect(within(tabla).getByText("BEL-2027-0009")).toBeTruthy();
    expect(partes(r.pedidos).map((p) => consultaDe(p).despuesDe ?? null)).toEqual([null, "pagina-2"]);
  });
});

describe("parte diario: el día y el alcance", () => {
  it("REQ-SUC-018: elegir otro día pide ese parte; no se puede pasar de hoy", async () => {
    const r = abrir(porRuta({ [PARTE]: (p) => json(parte({ dia: consultaDe(p).dia ?? "" })) }));
    await screen.findByRole("table", { name: "Novedades del día" });
    const siguiente = screen.getByRole("button", { name: "Día siguiente" });
    expect(siguiente.hasAttribute("disabled")).toBe(true);
    const dia = screen.getByLabelText("Día") as HTMLInputElement;
    expect(dia.max).toBe("2027-09-10");
    // Un día futuro no se pide; el selector de fecha del navegador cambia el valor de una vez.
    fireEvent.change(dia, { target: { value: "2027-09-20" } });
    expect(partes(r.pedidos)).toHaveLength(1);
    fireEvent.change(dia, { target: { value: "2027-09-01" } });
    await waitFor(() => expect(partes(r.pedidos).at(-1)?.ruta).toBe("/api/sucesos/parte-diario?dia=2027-09-01"));
    expect(encabezado()).toContain("Parte del 01/09/2027");
  });

  it("REQ-SUC-018: pide el parte de la línea elegida en la barra", async () => {
    const r = montar(
      (cliente) => <ParteDiario params={{}} ahora={AHORA} cliente={cliente} />,
      porRuta({ [PARTE]: () => json(parte({ filtro: { linea: "urquiza" } })) }),
      { lineas: ["urquiza"], ramales: [] },
    );
    await screen.findByRole("table", { name: "Novedades del día" });
    expect(consultaDe(partes(r.pedidos)[0] as Pedido).linea).toBe("urquiza");
    expect(encabezado()).toContain("Urquiza");
  });
});

describe("parte diario: teclado y ARIA", () => {
  it("REQ-SUC-018: se recorre con el teclado: día anterior, día, día siguiente, la tabla y cada suceso", async () => {
    const usuario = userEvent.setup();
    abrir(
      porRuta({ [PARTE]: () => json(parte({ dia: "2027-09-09", completo: true })) }),
      new Date("2027-09-11T12:00:00Z"),
    );
    await screen.findByRole("table", { name: "Novedades del día" });
    await usuario.click(screen.getByRole("button", { name: "Día anterior" }));
    await screen.findByRole("table", { name: "Novedades del día" });
    (document.activeElement as HTMLElement).blur();
    await usuario.tab();
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Día anterior" }));
    await usuario.tab();
    expect(document.activeElement).toBe(screen.getByLabelText("Día"));
    await usuario.tab();
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Día siguiente" }));
    // La tabla es una región que se desplaza con el teclado en el teléfono; después, el enlace de su suceso.
    await usuario.tab();
    expect(document.activeElement).toBe(screen.getByRole("table", { name: "Novedades del día" }).closest("section"));
    await usuario.tab();
    expect(document.activeElement).toBe(screen.getAllByRole("link", { name: "BEL-2027-0007" })[0]);
  });

  it("REQ-SUC-018: nombra las regiones y las tablas para los lectores de pantalla", async () => {
    abrir(porRuta({ [PARTE]: () => json(parte()) }));
    await screen.findByRole("table", { name: "Novedades del día" });
    for (const nombre of ["Del día", "Anteriores", "Novedades de los sucesos", "Remisión a la CNRT", "Cortes de vía"]) {
      expect(screen.getByRole("region", { name: nombre })).toBeTruthy();
    }
    for (const nombre of ["Novedades del día", "Sucesos anteriores abiertos", "Ampliaciones"]) {
      expect(screen.getByRole("table", { name: nombre })).toBeTruthy();
    }
    expect(screen.getAllByRole("columnheader").map((c) => c.textContent)).toContain("Víctimas");
  });
});

describe("parte diario: el foco y el orden del día (T1-154)", () => {
  it("REQ-SUC-018: al llegar a hoy con «Día siguiente», que se deshabilita, el foco pasa al campo Día", async () => {
    const usuario = userEvent.setup();
    abrir(
      porRuta({ [PARTE]: (p) => json(parte({ dia: consultaDe(p).dia ?? "2027-09-11" })) }),
      new Date("2027-09-11T12:00:00Z"),
    );
    await screen.findByRole("table", { name: "Novedades del día" });
    await usuario.click(screen.getByRole("button", { name: "Día anterior" }));
    await waitFor(() => expect(encabezado()).toContain("Parte del 10/09/2027"));
    const siguiente = screen.getByRole("button", { name: "Día siguiente" });
    siguiente.focus();
    await usuario.keyboard("{Enter}");
    await waitFor(() => expect(encabezado()).toContain("Parte del 11/09/2027"));
    expect(siguiente.hasAttribute("disabled")).toBe(true);
    expect(document.activeElement).toBe(screen.getByLabelText("Día"));
    // Antes de hoy, «Día siguiente» no mueve el foco: se puede seguir avanzando con Enter.
    await usuario.click(screen.getByRole("button", { name: "Día anterior" }));
    await usuario.click(screen.getByRole("button", { name: "Día anterior" }));
    await waitFor(() => expect(encabezado()).toContain("Parte del 09/09/2027"));
    siguiente.focus();
    await usuario.keyboard("{Enter}");
    await waitFor(() => expect(encabezado()).toContain("Parte del 10/09/2027"));
    expect(document.activeElement).toBe(siguiente);
  });

  it("REQ-SUC-018: el orden del DOM del día es el visual en cualquier ancho (375 px incluido): ninguna regla lo reordena", async () => {
    abrir(porRuta({ [PARTE]: () => json(parte()) }));
    await screen.findByRole("table", { name: "Novedades del día" });
    const campo = screen.getByLabelText("Día");
    const controles = campo.closest(".campo")?.parentElement as HTMLElement;
    const enfocables = [...controles.querySelectorAll("button, input")].map(
      (e) => e.getAttribute("aria-label") ?? (e.tagName === "INPUT" ? "Día" : e.textContent),
    );
    expect(enfocables).toEqual(["Día anterior", "Día", "Día siguiente"]);
    // jsdom no aplica el CSS: se mira en las hojas que ninguna regla de esas clases (tampoco las del teléfono) invierta
    // ni reubique el orden de lectura y de tabulación (WCAG 1.3.2 y 2.4.3).
    const reordenan = reglasDe(clasesDe(controles)).filter((r) =>
      /(^|[;\s])order\s*:|row-reverse|column-reverse|wrap-reverse|grid-(row|column|area)\s*:|grid-template-areas|position\s*:\s*absolute/.test(
        r.cuerpo,
      ),
    );
    expect(reordenan).toEqual([]);
  });
});

describe("parte diario: un refetch fallido no desmonta lo que se ve (T1-341)", () => {
  it("REQ-SUC-018: con el parte a la vista, si falla volver a pedirlo, las novedades y el foco siguen", async () => {
    const red = conRutasQueFallan(porRuta({ [PARTE]: () => json(parte()) }));
    const { consultas } = abrir(red.responder);
    const delDia = await screen.findByRole("table", { name: "Novedades del día" });
    const enlace = within(delDia).getByRole("link", { name: "BEL-2027-0007" });
    enlace.focus();
    red.romper(PARTE);
    await refetchFallido(consultas, ["sucesos", "parte-diario"]);
    expect(screen.queryByText("No pudimos traer el parte")).toBeNull();
    expect(screen.getByRole("table", { name: "Novedades del día" })).toBe(delDia);
    expect(document.activeElement).toBe(enlace);
  });
});
