// @vitest-environment jsdom
import { type Pedir, SIN_RESTRICCION } from "@crm/ui";
import { act, cleanup, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { afterEach, describe, expect, it } from "vitest";
import { RELOJES } from "./detalle.ts";
import { json, montar, nunca, type Pedido, type Responder } from "./pruebas.test-utils.tsx";
import TableroDeSucesos from "./TableroDeSucesos.tsx";
import type {
  EscenariosDePeaje,
  ExposicionDelReloj,
  IndicadoresDelPeriodo,
  PaginaDelTablero,
  RecurrenciaDelSuceso,
  RelojDelTablero,
  SucesoDelTablero,
} from "./tablero.ts";

/** 09:00 del 28/11 en la hora oficial. */
const AHORA = new Date("2026-11-28T12:00:00Z");
const TABLERO = "/api/sucesos/tablero";

const TOPE: ExposicionDelReloj["escenario"] = {
  id: "belgrano_tope",
  nombre: "Belgrano · tope",
  linea: "belgrano",
  peajeMaximo: 0.02163,
  norma: "PBCP Belgrano 7.2",
};
const PISO = {
  ...TOPE,
  id: "belgrano_piso",
  nombre: "Belgrano · piso",
  peajeMaximo: 0.00755,
  norma: "PBCP Belgrano 7.1",
};

const reloj = (tipo: string, vence: string, avisoDesde: string, extra: Partial<RelojDelTablero> = {}) =>
  ({
    clave: tipo,
    tipo,
    nombre: RELOJES[tipo]?.nombre ?? tipo,
    inicio: "2026-11-27T12:00:00.000Z",
    vence,
    avisoDesde,
    cumplidoEn: null,
    estado: "en_curso",
    exposicion: null,
    ...extra,
  }) satisfies RelojDelTablero;

const exposicion = (escenario = TOPE, usd = 2596.5): ExposicionDelReloj => ({
  rotulo: "Exposición de referencia",
  exigible: false,
  up: 1200,
  dias: null,
  usd,
  norma: "Anexo IV 5.2",
  descripcion: "Hecho relevante informado fuera de plazo",
  escenario,
});

const suceso = (cambios: Partial<SucesoDelTablero>): SucesoDelTablero => ({
  id: "suc_1",
  numero: "LB-2026-0007",
  linea: "belgrano",
  ramal: "c3",
  km: 12.4,
  estado: "informado",
  clase: "accidente",
  gravedad: "accidente_leve",
  horaSuceso: "2026-11-27T12:00:00.000Z",
  proximoVencimiento: "2026-11-28T11:00:00.000Z",
  relojes: [],
  ...cambios,
});

const PRIMERO = suceso({
  relojes: [
    reloj("expediente", "2026-12-04T12:00:00.000Z", "2026-12-03T00:00:00.000Z"),
    reloj("restitucion", "2026-11-28T12:00:00.000Z", "2026-11-28T06:00:00.000Z", {
      cumplidoEn: "2026-11-27T14:00:00.000Z",
    }),
    reloj("hecho_relevante", "2026-11-28T11:00:00.000Z", "2026-11-28T05:00:00.000Z", { exposicion: exposicion() }),
    reloj("restablecimiento", "2026-11-28T13:30:00.000Z", "2026-11-28T07:30:00.000Z"),
  ],
});

const SEGUNDO = suceso({
  id: "suc_2",
  numero: "LSM-2026-0003",
  linea: "san_martin",
  ramal: "a1",
  km: 300.5,
  estado: "registrado",
  clase: "incidente",
  gravedad: "incidente_grave",
  proximoVencimiento: "2026-12-04T12:00:00.000Z",
  relojes: [reloj("expediente", "2026-12-04T12:00:00.000Z", "2026-12-03T00:00:00.000Z")],
});

const TERCERO = suceso({ id: "suc_3", numero: "LU-2026-0001", linea: "urquiza", ramal: "u1", relojes: [] });

const pagina = (sucesos: SucesoDelTablero[], cambios: Partial<PaginaDelTablero> = {}): PaginaDelTablero => ({
  calculadoEn: AHORA.toISOString(),
  escenario: null,
  advertencia: "Interpretación: validar con el asesor",
  sucesos,
  siguiente: null,
  ...cambios,
});

const ESCENARIOS: EscenariosDePeaje = {
  upPorPeajeMaximo: 100,
  advertencia: "Interpretación: validar con el asesor",
  escenarios: [PISO, TOPE],
};

const INDICADORES: IndicadoresDelPeriodo = {
  periodo: { desde: "2025-12-01", hasta: "2026-11-28" },
  total: 14,
  porClase: [
    { id: "accidente", nombre: "Accidente", cantidad: 9 },
    { id: "incidente", nombre: "Incidente", cantidad: 5 },
  ],
  porGravedad: [
    { id: "accidente_grave", nombre: "Accidente grave", cantidad: 2 },
    { id: "accidente_leve", nombre: "Accidente leve o importante", cantidad: 7 },
  ],
};

const RECURRENTE: RecurrenciaDelSuceso = {
  recurrente: true,
  km: 12,
  toleranciaKm: 0.1,
  pasoANivel: null,
  antecedentes: [{ id: "suc_8" }, { id: "suc_9" }],
};
const NO_RECURRENTE: RecurrenciaDelSuceso = { ...RECURRENTE, recurrente: false, antecedentes: [] };

/** Responde por ruta (sin la consulta); lo que no está, 404. */
const responder =
  (rutas: Record<string, (p: Pedido) => Response | Promise<Response>>): Responder =>
  (p) => {
    const ruta = p.ruta.split("?")[0] ?? "";
    const r = rutas[ruta];
    return r ? r(p) : json({ title: "No existe" }, 404);
  };

const comunes = {
  "/api/sucesos/escenarios-de-peaje": () => json(ESCENARIOS),
  "/api/sucesos/indicadores": () => json(INDICADORES),
  "/api/sucesos/suc_1/recurrencia": () => json(RECURRENTE),
  "/api/sucesos/suc_2/recurrencia": () => json(NO_RECURRENTE),
  "/api/sucesos/suc_3/recurrencia": () => json(NO_RECURRENTE),
};

const abrir = (r: Responder, props: { ahora?: Date; refresco?: number } = {}) =>
  montar((cliente) => <TableroDeSucesos params={{}} ahora={AHORA} cliente={cliente} {...props} />, r);

/** El encabezado de la página: el título y la bajada con el resumen. */
const encabezado = () => screen.getByRole("heading", { level: 1 }).closest("header")?.textContent ?? "";
const lista = () => screen.findByRole("list", { name: "Sucesos abiertos" });
const tablero = (pedidos: Pedido[]) => pedidos.filter((p) => p.ruta.startsWith(TABLERO));

/** Una página cuya hora fija el test, como la que corre sola cada 30 s. */
let fijarAhora: (d: Date) => void = () => {};
function ConHora({ cliente }: { cliente: Pedir }) {
  const [ahora, setAhora] = useState(AHORA);
  fijarAhora = setAhora;
  return <TableroDeSucesos params={{}} ahora={ahora} cliente={cliente} />;
}

afterEach(cleanup);

describe("tablero de sucesos: estados de la página", () => {
  it("REQ-SUC-034: mientras llega el tablero, lo dice sin mostrar sucesos a medias", () => {
    abrir(() => nunca());
    expect(screen.getByRole("heading", { level: 1, name: "Tablero de sucesos" })).toBeTruthy();
    expect(screen.getAllByRole("status").map((s) => s.textContent)).toContain("Cargando el tablero…");
    expect(screen.queryByRole("list", { name: "Sucesos abiertos" })).toBeNull();
  });

  it("REQ-SUC-034: si la API no responde, lo dice y deja reintentar con el teclado", async () => {
    const usuario = userEvent.setup();
    let intentos = 0;
    abrir(
      responder({
        ...comunes,
        [TABLERO]: () => (++intentos === 1 ? json({ title: "Error interno" }, 503) : json(pagina([PRIMERO]))),
      }),
    );
    const alerta = await screen.findByRole("alert");
    expect(within(alerta).getByText("No pudimos traer el tablero")).toBeTruthy();
    expect(alerta.textContent).toContain("El servidor no respondió. Probá de nuevo en un momento.");
    const reintentar = within(alerta).getByRole("button", { name: "Reintentar" });
    reintentar.focus();
    await usuario.keyboard("{Enter}");
    expect(await lista()).toBeTruthy();
  });

  it("REQ-SUC-034: sin permiso, lo dice y no ofrece reintentar", async () => {
    abrir(responder({ ...comunes, [TABLERO]: () => json({ title: "Prohibido" }, 403) }));
    const alerta = await screen.findByRole("alert");
    expect(alerta.textContent).toContain("Tu rol no permite ver el tablero de sucesos.");
    expect(within(alerta).queryByRole("button")).toBeNull();
  });

  it("REQ-SUC-034: sin sucesos abiertos, lo dice y ofrece registrar un aviso", async () => {
    abrir(responder({ ...comunes, [TABLERO]: () => json(pagina([])) }));
    expect(await screen.findByRole("heading", { name: "No hay sucesos abiertos" })).toBeTruthy();
    expect(screen.getByRole("link", { name: "Registrar un aviso" }).getAttribute("href")).toBe(
      "/modulos/sucesos/nuevo",
    );
    expect(screen.getByText(/Ningún suceso abierto en tu alcance/).textContent).toBeTruthy();
  });
});

describe("tablero de sucesos: los sucesos y sus relojes", () => {
  it("REQ-SUC-034: lista los sucesos abiertos con sus relojes, el más comprometido primero, y enlaza al detalle", async () => {
    abrir(responder({ ...comunes, [TABLERO]: () => json(pagina([PRIMERO, SEGUNDO])) }));
    const sucesos = within(await lista()).getAllByRole("article");
    expect(sucesos.map((s) => s.getAttribute("aria-labelledby") && within(s).getByRole("heading").textContent)).toEqual(
      ["Suceso LB-2026-0007", "Suceso LSM-2026-0003"],
    );
    const enlace = within(sucesos[0] as HTMLElement).getByRole("link", { name: "Suceso LB-2026-0007" });
    expect(enlace.getAttribute("href")).toBe("/modulos/sucesos/suc_1");
    expect(sucesos[0]?.textContent).toContain("Belgrano · ramal c3 · km 12,400");
    expect(sucesos[0]?.textContent).toContain("Accidente leve o importante");

    const relojes = within(sucesos[0] as HTMLElement).getAllByRole("group");
    expect(relojes.map((r) => r.getAttribute("aria-label"))).toEqual([
      "Informar el hecho relevante",
      "Restablecer la circulación",
      "Presentar el expediente",
      "Iniciar la restitución",
    ]);
    // La norma va en el mismo renglón que el reloj (DESIGN.md).
    expect(relojes[0]?.textContent).toContain("Contrato 24.3.1 y 4.1.1 inc. 20");
  });

  it("REQ-SUC-034: el estado de cada reloj se dice con texto e ícono, no solo con color", async () => {
    abrir(responder({ ...comunes, [TABLERO]: () => json(pagina([PRIMERO])) }));
    await lista();
    const relojes = screen.getByRole("list", { name: "Relojes de LB-2026-0007" });
    const estados = within(relojes)
      .getAllByRole("listitem")
      .map((li) => li.querySelector("[data-estado]") as HTMLElement);
    expect(estados.map((e) => e.textContent)).toEqual(["Vencido", "Por vencer", "En curso", "Cumplido"]);
    for (const e of estados) {
      const icono = e.querySelector("svg");
      expect(icono?.getAttribute("aria-hidden")).toBe("true");
    }
    expect(new Set(estados.map((e) => e.querySelector("svg")?.innerHTML)).size).toBe(4);
  });

  it("REQ-SUC-034: la bajada resume cuántos sucesos están abiertos y cuántos relojes vencidos y por vencer hay", async () => {
    abrir(responder({ ...comunes, [TABLERO]: () => json(pagina([PRIMERO, SEGUNDO])) }));
    await lista();
    const bajada = encabezado();
    expect(bajada).toContain("2 sucesos abiertos");
    expect(bajada).toContain("1 reloj vencido");
    expect(bajada).toContain("1 por vencer");
  });

  it("REQ-SUC-034: el estado de los relojes se actualiza con la hora, sin recargar ni volver a pedir el tablero", async () => {
    const { pedidos } = montar(
      (cliente) => <ConHora cliente={cliente} />,
      responder({ ...comunes, [TABLERO]: () => json(pagina([PRIMERO])) }),
    );
    const restablecimiento = () =>
      within(screen.getByRole("group", { name: "Restablecer la circulación" }).closest("li") as HTMLElement).getByText(
        /Por vencer|Vencido/,
      ).textContent;
    await lista();
    expect(restablecimiento()).toBe("Por vencer");
    const pedidosAntes = tablero(pedidos).length;
    act(() => fijarAhora(new Date("2026-11-28T14:00:00Z")));
    expect(restablecimiento()).toBe("Vencido");
    expect(encabezado()).toContain("2 relojes vencidos");
    expect(tablero(pedidos)).toHaveLength(pedidosAntes);
  });

  it("REQ-SUC-034: vuelve a leer el tablero solo cada tanto y muestra lo nuevo sin recargar", async () => {
    let lecturas = 0;
    abrir(
      responder({
        ...comunes,
        [TABLERO]: () => json(pagina(++lecturas === 1 ? [PRIMERO] : [PRIMERO, SEGUNDO])),
      }),
      { refresco: 30 },
    );
    expect(within(await lista()).getAllByRole("article")).toHaveLength(1);
    await waitFor(() =>
      expect(within(screen.getByRole("list", { name: "Sucesos abiertos" })).getAllByRole("article")).toHaveLength(2),
    );
  });

  it("REQ-SUC-034: si una lectura periódica falla, sigue mostrando lo último que leyó y lo dice", async () => {
    let lecturas = 0;
    abrir(
      responder({
        ...comunes,
        [TABLERO]: () => (++lecturas === 1 ? json(pagina([PRIMERO])) : json({ title: "Error interno" }, 503)),
      }),
      { refresco: 30 },
    );
    await lista();
    expect(await screen.findByText(/No pudimos actualizar el tablero/)).toBeTruthy();
    expect(screen.getByRole("list", { name: "Sucesos abiertos" })).toBeTruthy();
    expect(screen.queryByRole("heading", { name: "No pudimos traer el tablero" })).toBeNull();
  });

  it("REQ-SUC-034: con más páginas por leer, la bajada aclara que la cuenta es de lo que está a la vista", async () => {
    abrir(responder({ ...comunes, [TABLERO]: () => json(pagina([PRIMERO, SEGUNDO], { siguiente: "cur1" })) }));
    await lista();
    expect(encabezado()).toContain("2 sucesos abiertos a la vista (hay más)");
  });

  it("REQ-SUC-034: pide el tablero y los indicadores con el alcance elegido en la barra y lo dice en la bajada", async () => {
    const { pedidos } = montar(
      (cliente) => <TableroDeSucesos params={{}} ahora={AHORA} cliente={cliente} />,
      responder({ ...comunes, [TABLERO]: () => json(pagina([PRIMERO])) }),
      { lineas: ["belgrano"], ramales: SIN_RESTRICCION },
    );
    await lista();
    expect(tablero(pedidos)[0]?.ruta).toBe(`${TABLERO}?linea=belgrano`);
    expect(
      pedidos.some((p) => p.ruta.startsWith("/api/sucesos/indicadores?") && p.ruta.endsWith("&linea=belgrano")),
    ).toBe(true);
    expect(encabezado()).toContain("1 suceso abierto en Belgrano");
  });

  it("REQ-SUC-034: pide la página siguiente con el cursor y la suma debajo", async () => {
    const usuario = userEvent.setup();
    const { pedidos } = abrir(
      responder({
        ...comunes,
        [TABLERO]: (p) =>
          p.ruta.includes("despuesDe=cur1")
            ? json(pagina([TERCERO]))
            : json(pagina([PRIMERO, SEGUNDO], { siguiente: "cur1" })),
      }),
    );
    await lista();
    await usuario.click(screen.getByRole("button", { name: "Ver más sucesos" }));
    await waitFor(() =>
      expect(within(screen.getByRole("list", { name: "Sucesos abiertos" })).getAllByRole("article")).toHaveLength(3),
    );
    expect(tablero(pedidos).map((p) => p.ruta)).toContain(`${TABLERO}?despuesDe=cur1`);
    expect(screen.queryByRole("button", { name: "Ver más sucesos" })).toBeNull();
  });

  it("REQ-SUC-006: un reloj a validar no se dibuja como vencido ni corre: muestra la hora declarada (Contrato 24.3.1)", async () => {
    // Como lo manda GET /tablero: sin cumplidoEn y con la hora declarada; la hora del test ya pasó el vencimiento.
    const aValidar = suceso({
      relojes: [
        reloj("hecho_relevante", "2026-11-28T12:00:00.000Z", "2026-11-28T06:00:00.000Z", {
          estado: "a_validar",
          aValidarEn: "2026-11-27T20:00:00.000Z",
        }),
      ],
    });
    abrir(responder({ ...comunes, [TABLERO]: () => json(pagina([aValidar])) }), {
      ahora: new Date("2026-11-29T00:00:00Z"),
    });
    await lista();
    const relojes = screen.getByRole("list", { name: "Relojes de LB-2026-0007" });
    const item = within(relojes).getByRole("listitem");
    expect(item.querySelector("[data-estado]")?.textContent).toBe("A validar");
    expect(item.textContent).not.toMatch(/vencid/i);
    expect(item.textContent).not.toMatch(/restan|por vencer|cumplido/i);
    expect(item.querySelector(".reloj--vencido")).toBeNull();
    expect(item.querySelector(".reloj__cinta")).toBeNull();
    const grupo = within(item).getByRole("group", { name: "Informar el hecho relevante" });
    expect(grupo.textContent).toContain("Contrato 24.3.1");
    expect(grupo.textContent).toContain("Envío declarado");
    expect(grupo.querySelector("time")?.getAttribute("dateTime")).toBe("2026-11-27T20:00:00.000Z");
    expect(grupo.textContent).toContain("a validar por otro usuario");
  });
});

describe("tablero de sucesos: exposición, recurrencia e indicadores", () => {
  it("REQ-SUC-036: muestra la exposición de referencia del reloj vencido como lectura propia, nunca exigible", async () => {
    abrir(responder({ ...comunes, [TABLERO]: () => json(pagina([PRIMERO])) }));
    await lista();
    const vencido = screen.getByRole("group", { name: "Informar el hecho relevante" }).closest("li") as HTMLElement;
    expect(vencido.textContent).toContain("Exposición de referencia");
    expect(vencido.textContent).toContain("1.200 UP · US$ 2.596,50 con Belgrano · tope · Anexo IV 5.2 · no exigible");
    expect(screen.getByText(/Interpretación: validar con el asesor/)).toBeTruthy();
  });

  it("REQ-SUC-036: al elegir otro escenario de peaje vuelve a pedir el tablero con ese escenario", async () => {
    const usuario = userEvent.setup();
    const { pedidos } = abrir(
      responder({
        ...comunes,
        [TABLERO]: (p) =>
          p.ruta.includes("escenario=belgrano_piso")
            ? json(
                pagina(
                  [
                    {
                      ...PRIMERO,
                      relojes: PRIMERO.relojes.map((r) =>
                        r.exposicion ? { ...r, exposicion: exposicion(PISO, 906) } : r,
                      ),
                    },
                  ],
                  { escenario: PISO },
                ),
              )
            : json(pagina([PRIMERO])),
      }),
    );
    await lista();
    const selector = await screen.findByRole("combobox", { name: "Escenario de peaje" });
    await waitFor(() => expect(within(selector).getAllByRole("option")).toHaveLength(3));
    await usuario.selectOptions(selector, "belgrano_piso");
    expect(await screen.findByText(/US\$ 906,00 con Belgrano · piso/)).toBeTruthy();
    expect(tablero(pedidos).at(-1)?.ruta).toBe(`${TABLERO}?escenario=belgrano_piso`);
  });

  it("REQ-SUC-035: marca el suceso recurrente con sus antecedentes en palabras", async () => {
    abrir(responder({ ...comunes, [TABLERO]: () => json(pagina([PRIMERO, SEGUNDO])) }));
    const [primero, segundo] = within(await lista()).getAllByRole("article");
    expect(
      await within(primero as HTMLElement).findByText(
        "Recurrente: 2 antecedentes en 12 meses a 100 m o menos del km 12,000",
      ),
    ).toBeTruthy();
    expect(segundo?.textContent).not.toContain("Recurrente");
  });

  it("REQ-SUC-035: resume los indicadores de los últimos 12 meses por clase y gravedad", async () => {
    const { pedidos } = abrir(responder({ ...comunes, [TABLERO]: () => json(pagina([PRIMERO])) }));
    const region = await screen.findByRole("region", { name: "Indicadores" });
    await within(region).findByText("14");
    expect(region.textContent).toContain("Accidente leve o importante");
    expect(region.textContent).toContain("01/12/2025 al 28/11/2026");
    expect(pedidos.some((p) => p.ruta === "/api/sucesos/indicadores?desde=2025-12-01&hasta=2026-11-28")).toBe(true);
  });

  it("REQ-SUC-035: si los indicadores fallan, el tablero sigue y se reintentan solos", async () => {
    let intentos = 0;
    abrir(
      responder({
        ...comunes,
        [TABLERO]: () => json(pagina([PRIMERO])),
        "/api/sucesos/indicadores": () => (++intentos === 1 ? json({}, 500) : json(INDICADORES)),
      }),
    );
    expect(await lista()).toBeTruthy();
    const region = await screen.findByRole("region", { name: "Indicadores" });
    const alerta = await within(region).findByRole("alert");
    await userEvent.setup().click(within(alerta).getByRole("button", { name: "Reintentar" }));
    expect(await within(region).findByText("14")).toBeTruthy();
  });
});

describe("tablero de sucesos: teclado y ARIA", () => {
  it("REQ-SUC-034: se recorre con el teclado en orden: escenario, cada suceso y la página siguiente", async () => {
    const usuario = userEvent.setup();
    abrir(
      responder({
        ...comunes,
        [TABLERO]: () => json(pagina([PRIMERO, SEGUNDO], { siguiente: "cur1" })),
      }),
    );
    await lista();
    await waitFor(() =>
      expect(within(screen.getByRole("combobox", { name: "Escenario de peaje" })).getAllByRole("option")).toHaveLength(
        3,
      ),
    );
    await usuario.tab();
    expect(document.activeElement).toBe(screen.getByRole("combobox", { name: "Escenario de peaje" }));
    await usuario.tab();
    expect(document.activeElement).toBe(screen.getByRole("link", { name: "Suceso LB-2026-0007" }));
    await usuario.tab();
    expect(document.activeElement).toBe(screen.getByRole("link", { name: "Suceso LSM-2026-0003" }));
    await usuario.tab();
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Ver más sucesos" }));
  });

  it("REQ-SUC-034: nombra las regiones y la lista para los lectores de pantalla", async () => {
    abrir(responder({ ...comunes, [TABLERO]: () => json(pagina([PRIMERO])) }));
    await lista();
    expect(screen.getByRole("region", { name: "Sucesos abiertos" })).toBeTruthy();
    expect(screen.getByRole("region", { name: "Indicadores" })).toBeTruthy();
    const articulo = screen.getByRole("article", { name: "Suceso LB-2026-0007" });
    expect(within(articulo).getByRole("list", { name: "Relojes de LB-2026-0007" })).toBeTruthy();
  });
});

describe("tablero de sucesos: enlaces a las consultas del módulo (T1-159)", () => {
  const CONSULTAS = [
    ["Parte diario", "/modulos/sucesos/parte-diario"],
    ["Registro semestral", "/modulos/sucesos/registro-semestral"],
    ["Plan de respuesta", "/modulos/sucesos/plan-de-respuesta"],
  ];
  const enlacesDeConsultas = () =>
    within(screen.getByRole("navigation", { name: "Consultas del módulo" }))
      .getAllByRole("link")
      .map((a) => [a.textContent, a.getAttribute("href")]);

  it("REQ-SUC-018, REQ-SUC-014 y REQ-SUC-019: la portada enlaza al parte diario, al registro semestral y al plan de respuesta con el texto de su miga", async () => {
    abrir(responder({ ...comunes, [TABLERO]: () => json(pagina([PRIMERO])) }));
    await lista();
    expect(enlacesDeConsultas()).toEqual(CONSULTAS);
  });

  it("REQ-SUC-018, REQ-SUC-014 y REQ-SUC-019: la CNRT, que solo lee, ve los mismos tres enlaces (técnico 10.2)", async () => {
    montar(
      (cliente) => <TableroDeSucesos params={{}} ahora={AHORA} cliente={cliente} />,
      responder({ ...comunes, [TABLERO]: () => json(pagina([])) }),
      undefined,
      { id: "u-cnrt", nombre: "CNRT", empresa: "cnrt", roles: ["cnrt"] },
    );
    expect(await screen.findByRole("heading", { name: "No hay sucesos abiertos" })).toBeTruthy();
    expect(screen.queryByRole("link", { name: "Registrar un aviso" })).toBeNull();
    expect(enlacesDeConsultas()).toEqual(CONSULTAS);
  });

  it("REQ-SUC-018, REQ-SUC-014 y REQ-SUC-019: si el tablero no se pudo traer, las consultas del módulo siguen enlazadas", async () => {
    abrir(responder({ ...comunes, [TABLERO]: () => json({ title: "Error interno" }, 503) }));
    await screen.findByRole("alert");
    expect(enlacesDeConsultas()).toEqual(CONSULTAS);
  });

  it("REQ-SUC-018, REQ-SUC-014 y REQ-SUC-019: mientras llega el tablero, las consultas del módulo ya están enlazadas", () => {
    abrir(() => nunca());
    expect(screen.getAllByRole("status").map((s) => s.textContent)).toContain("Cargando el tablero…");
    expect(enlacesDeConsultas()).toEqual(CONSULTAS);
  });
});
