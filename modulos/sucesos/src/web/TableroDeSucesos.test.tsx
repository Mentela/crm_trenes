// @vitest-environment jsdom
import { type Pedir, SIN_RESTRICCION, useAlcance } from "@crm/ui";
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
  RelojDelTablero,
  ResumenDeRecurrencia,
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

const RECURRENTE: ResumenDeRecurrencia = {
  recurrente: true,
  antecedentes: 2,
  truncado: false,
  toleranciaKm: 0.1,
  pasoANivel: null,
};
const NO_RECURRENTE: ResumenDeRecurrencia = { ...RECURRENTE, recurrente: false, antecedentes: 0 };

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
  recurrencia: NO_RECURRENTE,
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
};

const abrir = (r: Responder, props: { ahora?: Date; refresco?: number } = {}) =>
  montar((cliente) => <TableroDeSucesos params={{}} ahora={AHORA} cliente={cliente} {...props} />, r);

/** El encabezado de la página: el título y la bajada con el resumen. */
const encabezado = () => screen.getByRole("heading", { level: 1 }).closest("header")?.textContent ?? "";
const lista = () => screen.findByRole("list", { name: "Sucesos abiertos" });
const tablero = (pedidos: Pedido[]) => pedidos.filter((p) => p.ruta.startsWith(TABLERO));

/** Una respuesta que el test suelta cuando quiere. */
function demorada() {
  let soltar: (r: Response) => void = () => {};
  const respuesta = new Promise<Response>((listo) => {
    soltar = listo;
  });
  return { respuesta, soltar: (r: Response) => act(async () => soltar(r)) };
}

/**
 * La primera lectura del tablero que solo puede pedir el refresco periódico. La segunda no alcanza: con la máquina
 * cargada, lo recién leído ya venció (`staleTime`) al dibujarse y se vuelve a pedir una vez aunque no haya refresco.
 */
const LECTURA_PERIODICA = 3;

/** Una página cuya hora fija el test, como la que corre sola cada 30 s. */
let fijarAhora: (d: Date) => void = () => {};
function ConHora({ cliente }: { cliente: Pedir }) {
  const [ahora, setAhora] = useState(AHORA);
  fijarAhora = setAhora;
  return <TableroDeSucesos params={{}} ahora={ahora} cliente={cliente} />;
}

/** El tablero con la barra de alcance: un botón por línea, como el selector del shell. */
function ConAlcance({ cliente }: { cliente: Pedir }) {
  const { elegir } = useAlcance();
  return (
    <>
      <button type="button" onClick={() => elegir({ linea: "belgrano", ramal: null })}>
        Elegir Belgrano
      </button>
      <button type="button" onClick={() => elegir({ linea: "san-martin", ramal: null })}>
        Elegir San Martín
      </button>
      <TableroDeSucesos params={{}} ahora={AHORA} cliente={cliente} />
    </>
  );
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
    const conLoNuevo = demorada();
    let lecturas = 0;
    abrir(
      responder({
        ...comunes,
        [TABLERO]: () => {
          if (++lecturas === LECTURA_PERIODICA) return conLoNuevo.respuesta;
          return json(pagina(lecturas < LECTURA_PERIODICA ? [PRIMERO] : [PRIMERO, SEGUNDO]));
        },
      }),
      { refresco: 30 },
    );
    expect(within(await lista()).getAllByRole("article")).toHaveLength(1);
    // Lo nuevo se pide solo y no llega hasta que el test miró lo de antes: no depende de la carga de la máquina (T1-415).
    await waitFor(() => expect(lecturas).toBe(LECTURA_PERIODICA));
    expect(within(await lista()).getAllByRole("article")).toHaveLength(1);
    await conLoNuevo.soltar(json(pagina([PRIMERO, SEGUNDO])));
    await waitFor(() =>
      expect(within(screen.getByRole("list", { name: "Sucesos abiertos" })).getAllByRole("article")).toHaveLength(2),
    );
  });

  it("REQ-SUC-034: si una lectura periódica falla, sigue mostrando lo último que leyó y lo dice", async () => {
    let lecturas = 0;
    abrir(
      responder({
        ...comunes,
        [TABLERO]: () =>
          ++lecturas < LECTURA_PERIODICA ? json(pagina([PRIMERO])) : json({ title: "Error interno" }, 503),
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
    const recurrente = { ...PRIMERO, km: 12, recurrencia: RECURRENTE };
    const { pedidos } = abrir(responder({ ...comunes, [TABLERO]: () => json(pagina([recurrente, SEGUNDO])) }));
    const [primero, segundo] = within(await lista()).getAllByRole("article");
    expect(
      await within(primero as HTMLElement).findByText(
        "Recurrente: 2 antecedentes en 12 meses a 100 m o menos del km 12,000",
      ),
    ).toBeTruthy();
    expect(segundo?.textContent).not.toContain("Recurrente");
    // Viene en el tablero (T1-153): no se pide por tarjeta.
    expect(pedidos.filter((p) => p.ruta.includes("/recurrencia"))).toEqual([]);
  });

  it("REQ-SUC-035: si la cuenta se cortó dice «al menos», y si la API no manda la recurrencia, que no hay dato", async () => {
    const { recurrencia: _sin, ...sinDato } = SEGUNDO;
    const truncado = { ...PRIMERO, recurrencia: { ...RECURRENTE, antecedentes: 500, truncado: true } };
    abrir(responder({ ...comunes, [TABLERO]: () => json(pagina([truncado, sinDato])) }));
    const [primero, segundo] = within(await lista()).getAllByRole("article");
    expect(primero?.textContent).toContain("Recurrente: al menos 500 antecedentes en 12 meses");
    expect(segundo?.textContent).toContain("Recurrencia sin datos");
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
    expect(document.activeElement).toBe(screen.getByRole("combobox", { name: "Investigación" }));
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

describe("tablero de sucesos: cambio de alcance, páginas y anuncios (T1-153)", () => {
  const novedad = () => document.querySelector(".encabezado [role=status]") as HTMLElement;
  const numerosDe = (l: HTMLElement) =>
    within(l)
      .getAllByRole("article")
      .map((a) => within(a).getByRole("heading").textContent?.replace("Suceso ", ""));
  const numeros = () => numerosDe(screen.getByRole("list", { name: "Sucesos abiertos" }));
  const esperar = (ms: number) => act(() => new Promise((listo) => setTimeout(listo, ms)));
  const cursorDe = (p: Pedido) => new URLSearchParams(p.ruta.split("?")[1]).get("despuesDe");

  /** Un suceso con su próximo vencimiento a las `hora` del 29/11. */
  const alas = (n: number, hora: number) =>
    suceso({
      id: `suc_${n}`,
      numero: `N-${n}`,
      proximoVencimiento: `2026-11-29T${String(hora).padStart(2, "0")}:00:00.000Z`,
    });

  it("REQ-SUC-034: al cambiar de Belgrano a San Martín nunca queda un suceso de Belgrano bajo San Martín", async () => {
    const usuario = userEvent.setup();
    const sanMartin = demorada();
    montar(
      (cliente) => <ConAlcance cliente={cliente} />,
      responder({
        ...comunes,
        [TABLERO]: (p) => (p.ruta.includes("linea=san-martin") ? sanMartin.respuesta : json(pagina([PRIMERO]))),
      }),
    );
    await usuario.click(screen.getByRole("button", { name: "Elegir Belgrano" }));
    await lista();
    expect(encabezado()).toContain("en Belgrano");
    const region = novedad();

    await usuario.click(screen.getByRole("button", { name: "Elegir San Martín" }));
    expect(screen.queryByText("Suceso LB-2026-0007")).toBeNull();
    expect(screen.queryByRole("list", { name: "Sucesos abiertos" })).toBeNull();
    expect(screen.getByText("Cargando el tablero…")).toBeTruthy();
    // La misma región de estado sigue montada durante la carga.
    expect(novedad()).toBe(region);

    await sanMartin.soltar(json(pagina([SEGUNDO])));
    await lista();
    expect(encabezado()).toContain("en San Martín");
    expect(numeros()).toEqual(["LSM-2026-0003"]);
    expect(novedad()).toBe(region);
  });

  it("REQ-SUC-036: al cambiar solo el escenario de peaje el tablero sigue a la vista y dice que se actualiza", async () => {
    const usuario = userEvent.setup();
    const conPiso = demorada();
    abrir(
      responder({
        ...comunes,
        [TABLERO]: (p) => (p.ruta.includes("escenario=belgrano_piso") ? conPiso.respuesta : json(pagina([PRIMERO]))),
      }),
    );
    await lista();
    const selector = await screen.findByRole("combobox", { name: "Escenario de peaje" });
    await waitFor(() => expect(within(selector).getAllByRole("option")).toHaveLength(3));
    await usuario.selectOptions(selector, "belgrano_piso");
    expect(numeros()).toEqual(["LB-2026-0007"]);
    expect(novedad().textContent).toBe("Actualizando con el escenario elegido…");
    await conPiso.soltar(json(pagina([PRIMERO], { escenario: PISO })));
    await waitFor(() => expect(novedad().textContent).toBe(""));
  });

  it("REQ-SUC-034: si «Ver más» falla lo dice, conserva lo cargado y «Reintentar» vuelve a pedir esa página", async () => {
    const usuario = userEvent.setup();
    let intentos = 0;
    const { pedidos } = abrir(
      responder({
        ...comunes,
        [TABLERO]: (p) => {
          if (cursorDe(p) !== "cur1") return json(pagina([PRIMERO, SEGUNDO], { siguiente: "cur1" }));
          return ++intentos === 1 ? json({ title: "Error interno" }, 503) : json(pagina([TERCERO]));
        },
      }),
      { refresco: 60 },
    );
    await lista();
    await usuario.click(screen.getByRole("button", { name: "Ver más sucesos" }));
    const alerta = await screen.findByRole("alert");
    expect(alerta.textContent).toContain("No pudimos traer más sucesos");
    expect(alerta.textContent).toContain("El servidor no respondió. Probá de nuevo en un momento.");
    expect(numeros()).toEqual(["LB-2026-0007", "LSM-2026-0003"]);
    const reintentar = within(alerta).getByRole("button", { name: "Reintentar" });
    // El botón que tenía el foco ya no está: queda en el que lo reemplaza.
    await waitFor(() => expect(document.activeElement).toBe(reintentar));
    // El refresco de la primera página no borra el aviso.
    await esperar(150);
    expect(screen.getByRole("alert")).toBe(alerta);

    await usuario.click(reintentar);
    await waitFor(() => expect(numeros()).toEqual(["LB-2026-0007", "LSM-2026-0003", "LU-2026-0001"]));
    expect(screen.queryByRole("alert")).toBeNull();
    expect(pedidos.filter((p) => cursorDe(p) === "cur1")).toHaveLength(2);
  });

  it("REQ-SUC-034: si «Ver más» falla por permisos, lo dice y no ofrece reintentar", async () => {
    const usuario = userEvent.setup();
    abrir(
      responder({
        ...comunes,
        [TABLERO]: (p) =>
          cursorDe(p) ? json({ title: "Prohibido" }, 403) : json(pagina([PRIMERO], { siguiente: "cur1" })),
      }),
    );
    await lista();
    await usuario.click(screen.getByRole("button", { name: "Ver más sucesos" }));
    const alerta = await screen.findByRole("alert");
    expect(alerta.textContent).toContain("Tu rol no permite ver el tablero de sucesos.");
    expect(within(alerta).queryByRole("button")).toBeNull();
    await waitFor(() => expect(document.activeElement?.contains(alerta)).toBe(true));
    expect(document.activeElement).not.toBe(document.body);
  });

  it("REQ-SUC-034: al llegar la página siguiente el foco va al primer suceso nuevo", async () => {
    const usuario = userEvent.setup();
    abrir(
      responder({
        ...comunes,
        // La página siguiente repite uno que ya estaba: el foco va al primero nuevo.
        [TABLERO]: (p) =>
          json(cursorDe(p) ? pagina([SEGUNDO, TERCERO]) : pagina([PRIMERO, SEGUNDO], { siguiente: "cur1" })),
      }),
    );
    await lista();
    screen.getByRole("button", { name: "Ver más sucesos" }).focus();
    await usuario.keyboard("{Enter}");
    await waitFor(() =>
      expect(document.activeElement).toBe(screen.getByRole("article", { name: "Suceso LU-2026-0001" })),
    );
    expect(numeros()).toEqual(["LB-2026-0007", "LSM-2026-0003", "LU-2026-0001"]);
    // Se puede enfocar por código pero no se suma al recorrido del teclado.
    expect(document.activeElement?.getAttribute("tabindex")).toBe("-1");
  });

  it("REQ-SUC-034: si la persona siguió por otro lado mientras cargaba, «Ver más» no le saca el foco", async () => {
    const usuario = userEvent.setup();
    const segunda = demorada();
    abrir(
      responder({
        ...comunes,
        [TABLERO]: (p) => (cursorDe(p) ? segunda.respuesta : json(pagina([PRIMERO], { siguiente: "cur1" }))),
      }),
    );
    await lista();
    await usuario.click(screen.getByRole("button", { name: "Ver más sucesos" }));
    const enlace = screen.getByRole("link", { name: "Suceso LB-2026-0007" });
    enlace.focus();
    await segunda.soltar(json(pagina([TERCERO])));
    await waitFor(() => expect(numeros()).toHaveLength(2));
    await esperar(20);
    expect(document.activeElement).toBe(enlace);
  });

  it("REQ-SUC-034: con tres páginas cargadas, cada refresco pide solo la primera y actualiza sus relojes", async () => {
    const usuario = userEvent.setup();
    const REFRESCO = 200;
    let cumplido = false;
    const { pedidos } = abrir(
      responder({
        ...comunes,
        [TABLERO]: (p) => {
          const cursor = cursorDe(p);
          if (cursor === "cur1") return json(pagina([alas(2, 2)], { siguiente: "cur2" }));
          if (cursor === "cur2") return json(pagina([alas(3, 3)]));
          const relojes = [
            reloj("hecho_relevante", "2026-11-28T11:00:00.000Z", "2026-11-28T05:00:00.000Z", {
              cumplidoEn: cumplido ? "2026-11-28T10:00:00.000Z" : null,
            }),
          ];
          return json(pagina([{ ...alas(1, 1), relojes }], { siguiente: "cur1" }));
        },
      }),
      { refresco: REFRESCO },
    );
    await lista();
    await usuario.click(screen.getByRole("button", { name: "Ver más sucesos" }));
    await waitFor(() => expect(numeros()).toHaveLength(2));
    await usuario.click(screen.getByRole("button", { name: "Ver más sucesos" }));
    await waitFor(() => expect(numeros()).toEqual(["N-1", "N-2", "N-3"]));
    expect(encabezado()).toContain("1 reloj vencido");

    cumplido = true;
    const antes = tablero(pedidos).length;
    await esperar(REFRESCO * 4.5);
    const refrescos = tablero(pedidos).slice(antes);
    // Una por intervalo (con margen por el reloj de la máquina), siempre la primera página.
    expect(refrescos.length).toBeGreaterThanOrEqual(2);
    expect(refrescos.length).toBeLessThanOrEqual(5);
    expect(refrescos.map(cursorDe).filter(Boolean)).toEqual([]);
    expect(encabezado()).toContain("0 relojes vencidos");
    expect(numeros()).toEqual(["N-1", "N-2", "N-3"]);
    expect(novedad().textContent).toBe("");
  });

  it("REQ-SUC-034: si cambia qué sucesos trae la primera página, no pierde ninguno, lo dice y deja actualizar la lista", async () => {
    const usuario = userEvent.setup();
    let entroUno = false;
    abrir(
      responder({
        ...comunes,
        [TABLERO]: (p) => {
          if (entroUno) {
            return json(
              cursorDe(p) ? pagina([alas(2, 2), alas(3, 3)]) : pagina([alas(9, 0), alas(1, 1)], { siguiente: "curB" }),
            );
          }
          return json(cursorDe(p) ? pagina([alas(3, 3)]) : pagina([alas(1, 1), alas(2, 2)], { siguiente: "curA" }));
        },
      }),
      { refresco: 60 },
    );
    await lista();
    await usuario.click(screen.getByRole("button", { name: "Ver más sucesos" }));
    await waitFor(() => expect(numeros()).toEqual(["N-1", "N-2", "N-3"]));
    entroUno = true;
    // El que entró va primero y el que la primera página corrió hacia abajo sigue a la vista.
    await waitFor(() => expect(numeros()).toEqual(["N-9", "N-1", "N-2", "N-3"]));
    expect(novedad().textContent).toContain("La lista cambió desde que cargaste más sucesos");
    await usuario.click(screen.getByRole("button", { name: "Actualizar la lista" }));
    await waitFor(() => expect(novedad().textContent).toBe(""));
    // Sigue habiendo dos páginas, y la segunda no se actualiza sola: el botón queda para volver a pedirla.
    const botones = within(document.querySelector(".sucesos-tablero__pie") as HTMLElement).getAllByRole("button");
    expect(botones.map((b) => [b.textContent, b.getAttribute("aria-disabled")])).toEqual([
      ["Actualizar la lista", null],
    ]);
    expect(numeros()).toEqual(["N-9", "N-1", "N-2", "N-3"]);
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole("article", { name: "Suceso N-9" })));
  });

  /** Dos páginas cargadas: N-1 y N-2, y N-3 con «Ver más». `responde` cambia lo que contesta la API después. */
  async function conDosPaginas(responde: (p: Pedido) => Response | Promise<Response> | null, refresco?: number) {
    const usuario = userEvent.setup();
    const { pedidos } = abrir(
      responder({
        ...comunes,
        [TABLERO]: (p) =>
          responde(p) ??
          json(cursorDe(p) ? pagina([alas(3, 3)]) : pagina([alas(1, 1), alas(2, 2)], { siguiente: "cur1" })),
      }),
      refresco === undefined ? {} : { refresco },
    );
    await lista();
    await usuario.click(screen.getByRole("button", { name: "Ver más sucesos" }));
    await waitFor(() => expect(numeros()).toEqual(["N-1", "N-2", "N-3"]));
    return { usuario, pedidos };
  }

  const botonActualizar = () => screen.getByRole("button", { name: "Actualizar la lista" });
  const caida = () => json({ title: "Error interno" }, 503);

  it("REQ-SUC-034: si falla la primera lectura, el tablero se recupera solo, sin tocar «Reintentar»", async () => {
    let lecturas = 0;
    abrir(responder({ ...comunes, [TABLERO]: () => (++lecturas <= 2 ? caida() : json(pagina([PRIMERO]))) }), {
      refresco: 60,
    });
    expect((await screen.findByRole("alert")).textContent).toContain("No pudimos traer el tablero");
    expect(numerosDe(await lista())).toEqual(["LB-2026-0007"]);
    expect(lecturas).toBeGreaterThanOrEqual(3);
  });

  it("REQ-SUC-034: si falló la primera lectura, volver a la ventana la vuelve a pedir; ya leída, no", async () => {
    const volver = () => act(() => void window.dispatchEvent(new Event("visibilitychange")));
    let arriba = false;
    const { pedidos } = abrir(
      responder({
        ...comunes,
        [TABLERO]: () => (arriba ? json(pagina([PRIMERO])) : caida()),
      }),
    );
    expect((await screen.findByRole("alert")).textContent).toContain("No pudimos traer el tablero");
    arriba = true;
    await volver();
    await lista();
    const antes = tablero(pedidos).length;
    await volver();
    await esperar(30);
    // Lo recién leído todavía vale (menos de un intervalo): no se pide de nuevo.
    expect(tablero(pedidos)).toHaveLength(antes);
  });

  it("REQ-SUC-034: con una sola página dice que se actualiza solo; con más, cuáles no, y deja pedirlas", async () => {
    let cumplido = false;
    const vencido = () =>
      reloj("hecho_relevante", "2026-11-28T11:00:00.000Z", "2026-11-28T05:00:00.000Z", {
        cumplidoEn: cumplido ? "2026-11-28T10:00:00.000Z" : null,
      });
    const { usuario } = await conDosPaginas((p) =>
      cursorDe(p) ? json(pagina([{ ...alas(3, 3), relojes: [vencido()] }])) : null,
    );
    expect(encabezado()).toContain("los primeros 2 sucesos se actualizan solos; los demás, con «Actualizar la lista»");
    expect(encabezado()).not.toContain("se actualiza solo");
    expect(encabezado()).toContain("1 reloj vencido");
    expect(novedad().textContent).toBe("");
    cumplido = true;
    await usuario.click(botonActualizar());
    await waitFor(() => expect(encabezado()).toContain("0 relojes vencidos"));

    cleanup();
    abrir(responder({ ...comunes, [TABLERO]: () => json(pagina([PRIMERO])) }));
    await lista();
    expect(encabezado()).toContain("se actualiza solo.");
    expect(screen.queryByRole("button", { name: "Actualizar la lista" })).toBeNull();
  });

  it("REQ-SUC-034: si «Actualizar la lista» falla, lo dice, conserva lo cargado y el foco sigue en el botón (WCAG 2.4.3)", async () => {
    const lectura = demorada();
    let actualizando = false;
    const { usuario, pedidos } = await conDosPaginas(() => (actualizando ? lectura.respuesta : null));
    actualizando = true;
    const boton = botonActualizar();
    boton.focus();
    await usuario.keyboard("{Enter}");
    await waitFor(() => expect(boton.getAttribute("aria-busy")).toBe("true"));
    expect(boton.getAttribute("aria-disabled")).toBe("true");
    expect(document.activeElement).toBe(boton);
    // Mientras trabaja no se pide dos veces.
    const antes = tablero(pedidos).length;
    await usuario.keyboard("{Enter}");
    expect(tablero(pedidos)).toHaveLength(antes);

    await lectura.soltar(caida());
    await waitFor(() => expect(novedad().textContent).toContain("No pudimos actualizar la lista"));
    expect(novedad().textContent).toContain("Probá de nuevo con «Actualizar la lista»");
    expect(numeros()).toEqual(["N-1", "N-2", "N-3"]);
    expect(botonActualizar()).toBe(boton);
    expect(boton.getAttribute("aria-disabled")).toBeNull();
    expect(document.activeElement).toBe(boton);
  });

  it("REQ-SUC-034: si «Actualizar la lista» falla dos veces, lo dice junto al botón y anuncia cada falla (WCAG 4.1.3)", async () => {
    let lectura = demorada();
    let actualizando = false;
    const { usuario } = await conDosPaginas(() => (actualizando ? lectura.respuesta : null));
    const pie = () => document.querySelector(".sucesos-tablero__pie") as HTMLElement;
    actualizando = true;
    for (const _vez of [1, 2]) {
      lectura = demorada();
      await usuario.click(botonActualizar());
      // Mientras trabaja la región cambia: si vuelve a fallar, el lector de pantalla lo anuncia otra vez.
      await waitFor(() => expect(novedad().textContent).toBe("Actualizando la lista…"));
      expect(pie().textContent).not.toContain("No pudimos actualizar la lista");
      await lectura.soltar(caida());
      await waitFor(() => expect(novedad().textContent).toContain("No pudimos actualizar la lista"));
      expect(pie().textContent).toContain("No pudimos actualizar la lista");
    }
  });

  it("REQ-SUC-034: mientras se recupera sola la primera lectura, el error y el foco en «Reintentar» quedan (WCAG 2.4.3)", async () => {
    const segunda = demorada();
    let lecturas = 0;
    abrir(responder({ ...comunes, [TABLERO]: () => (++lecturas === 1 ? caida() : segunda.respuesta) }), {
      refresco: 60,
    });
    const alerta = await screen.findByRole("alert");
    const boton = within(alerta).getByRole("button", { name: "Reintentar" });
    boton.focus();
    await waitFor(() => expect(lecturas).toBe(2));
    await waitFor(() => expect(boton.getAttribute("aria-busy")).toBe("true"));
    expect(screen.getByRole("alert")).toBe(alerta);
    expect(document.activeElement).toBe(boton);
    await segunda.soltar(caida());
    await waitFor(() => expect(boton.getAttribute("aria-busy")).toBeNull());
    expect(screen.getByRole("alert")).toBe(alerta);
    expect(document.activeElement).toBe(boton);
  });

  it("REQ-SUC-034: sin permiso, no vuelve a pedir el tablero cada tanto", async () => {
    const { pedidos } = abrir(responder({ ...comunes, [TABLERO]: () => json({ title: "Prohibido" }, 403) }), {
      refresco: 30,
    });
    await screen.findByRole("alert");
    const antes = tablero(pedidos).length;
    await esperar(200);
    expect(tablero(pedidos)).toHaveLength(antes);
  });

  it("REQ-SUC-034: si «Reintentar» sale bien, el foco va al título y se anuncia; con más de una falla, cada una se anuncia (WCAG 2.4.3 y 4.1.3)", async () => {
    const usuario = userEvent.setup();
    let lectura = demorada();
    let lecturas = 0;
    abrir(responder({ ...comunes, [TABLERO]: () => (++lecturas === 1 ? caida() : lectura.respuesta) }));
    const boton = await screen.findByRole("button", { name: "Reintentar" });
    // La primera falla la anuncia la alerta.
    expect(novedad().textContent).toBe("");
    boton.focus();
    for (const _vez of [1, 2]) {
      lectura = demorada();
      await usuario.keyboard("{Enter}");
      await waitFor(() => expect(novedad().textContent).toBe("Volviendo a pedir el tablero…"));
      await lectura.soltar(caida());
      await waitFor(() => expect(novedad().textContent).toBe("Seguimos sin poder traer el tablero."));
      expect(document.activeElement).toBe(boton);
    }
    lectura = demorada();
    await usuario.keyboard("{Enter}");
    await lectura.soltar(json(pagina([PRIMERO])));
    await lista();
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole("heading", { level: 1 })));
    expect(novedad().textContent).toBe("Tablero actualizado.");
  });

  it("REQ-SUC-034: si la primera lectura se recupera sola, se anuncia, y el foco solo se mueve si estaba en «Reintentar»", async () => {
    for (const enElBoton of [true, false]) {
      const segunda = demorada();
      let lecturas = 0;
      abrir(responder({ ...comunes, [TABLERO]: () => (++lecturas === 1 ? caida() : segunda.respuesta) }), {
        refresco: 300,
      });
      const boton = await screen.findByRole("button", { name: "Reintentar" });
      const escenario = screen.getByRole("combobox", { name: "Escenario de peaje" });
      (enElBoton ? boton : escenario).focus();
      await waitFor(() => expect(lecturas).toBe(2));
      await segunda.soltar(json(pagina([PRIMERO])));
      await lista();
      await waitFor(() => expect(novedad().textContent).toBe("Tablero actualizado."));
      expect(document.activeElement).toBe(enElBoton ? screen.getByRole("heading", { level: 1 }) : escenario);
      cleanup();
    }
  });

  it("REQ-SUC-034: un pedido que la API rechaza (400, 404) no se repite solo, y el escenario se puede cambiar", async () => {
    for (const estado of [400, 404]) {
      const { pedidos } = abrir(responder({ ...comunes, [TABLERO]: () => json({ title: "Rechazado" }, estado) }), {
        refresco: 30,
      });
      await screen.findByRole("alert");
      expect(screen.getByRole("combobox", { name: "Escenario de peaje" })).toBeTruthy();
      const antes = tablero(pedidos).length;
      await esperar(200);
      expect(tablero(pedidos)).toHaveLength(antes);
      cleanup();
    }
  });

  it("REQ-SUC-034: «hay más» se dice solo si queda una página por leer; si la lista cambió, que puede haber", async () => {
    let entroUno = false;
    await conDosPaginas(
      (p) => (entroUno && !cursorDe(p) ? json(pagina([alas(9, 0), alas(1, 1)], { siguiente: "curB" })) : null),
      60,
    );
    expect(encabezado()).toContain("3 sucesos abiertos");
    expect(encabezado()).not.toContain("a la vista");
    entroUno = true;
    await waitFor(() => expect(encabezado()).toContain("4 sucesos abiertos a la vista (puede haber más)"));
    expect(encabezado()).not.toContain("(hay más)");
  });

  it("REQ-SUC-034: al actualizar la lista con éxito se va el aviso de que no se pudo actualizar", async () => {
    const REFRESCO = 400;
    let abajo = false;
    const { usuario, pedidos } = await conDosPaginas(() => (abajo ? caida() : null), REFRESCO);
    abajo = true;
    await waitFor(() => expect(novedad().textContent).toContain("No pudimos actualizar el tablero"));
    abajo = false;
    const antes = tablero(pedidos).length;
    await usuario.click(botonActualizar());
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole("article", { name: "Suceso N-1" })));
    expect(novedad().textContent).toBe("");
    // Se fue con la lista (dos páginas), no porque llegó el refresco siguiente.
    expect(tablero(pedidos).slice(antes).map(cursorDe)).toEqual([null, "cur1"]);
  });

  it("REQ-SUC-034: la región de estado está siempre, vacía sin novedad, y es la misma cuando hay algo que decir", async () => {
    let falla = false;
    const primera = demorada();
    let lecturas = 0;
    abrir(
      responder({
        ...comunes,
        [TABLERO]: () => {
          if (++lecturas === 1) return primera.respuesta;
          return falla ? json({ title: "Error interno" }, 503) : json(pagina([PRIMERO]));
        },
      }),
      { refresco: 40 },
    );
    const region = novedad();
    expect(region.textContent).toBe("");
    await primera.soltar(json(pagina([PRIMERO])));
    await lista();
    expect(novedad()).toBe(region);
    expect(region.textContent).toBe("");
    falla = true;
    await waitFor(() => expect(region.textContent).toContain("No pudimos actualizar el tablero"));
    expect(novedad()).toBe(region);
    falla = false;
    await waitFor(() => expect(region.textContent).toBe(""));
    expect(novedad()).toBe(region);
  });

  it("REQ-SUC-034: la insignia y la cinta dicen el mismo estado con el inicio del aviso de la API", async () => {
    const relojes = [
      // A las 12:00 el último cuarto ya empezó, pero la API avisa recién a las 13:00: en curso.
      reloj("expediente", "2026-11-28T13:30:00.000Z", "2026-11-28T13:00:00.000Z"),
      // A las 12:00 faltan 24 h de 48 (antes del último cuarto), pero la API avisa desde las 11:00: por vencer.
      reloj("restablecimiento", "2026-11-29T12:00:00.000Z", "2026-11-28T11:00:00.000Z"),
    ];
    abrir(responder({ ...comunes, [TABLERO]: () => json(pagina([suceso({ relojes })])) }));
    await lista();
    const renglon = (nombre: string) => screen.getByRole("group", { name: nombre }).closest("li") as HTMLElement;
    const expediente = renglon("Presentar el expediente");
    expect(expediente.querySelector("[data-estado]")?.textContent).toBe("En curso");
    expect(expediente.querySelector(".reloj--corriendo")).not.toBeNull();
    const restablecer = renglon("Restablecer la circulación");
    expect(restablecer.querySelector("[data-estado]")?.textContent).toBe("Por vencer");
    expect(restablecer.querySelector(".reloj--por-vencer")).not.toBeNull();
  });
});

describe("tablero de sucesos: la investigación, aparte del estado", () => {
  const FILTRO = { name: "Investigación" };
  const conFiltro = (p: Pedido) => new URLSearchParams(p.ruta.split("?")[1] ?? "").get("investigacion");

  it("REQ-SUC-009: cada suceso dice su investigación en palabras junto a su estado", async () => {
    const sucesos = [
      { ...PRIMERO, investigacion: "sin_abrir" as const },
      { ...SEGUNDO, investigacion: "en_curso" as const },
      { ...TERCERO, estado: "normalizado", investigacion: "concluida" as const },
      suceso({ id: "suc_4", numero: "LB-2026-0009" }),
    ];
    abrir(responder({ ...comunes, [TABLERO]: () => json(pagina(sucesos)) }));
    const tarjetas = within(await lista()).getAllByRole("article");
    const textos = [
      ["Informado", "Investigación sin abrir"],
      ["Registrado", "Investigación en curso"],
      ["Normalizado", "Investigación concluida"],
      ["Informado", "Investigación sin datos"],
    ];
    for (const [i, [estado, investigacion]] of textos.entries()) {
      const tarjeta = within(tarjetas[i] as HTMLElement);
      expect(tarjeta.getByText(estado as string)).toBeTruthy();
      expect(tarjeta.getByText(investigacion as string)).toBeTruthy();
    }
  });

  it("REQ-SUC-009: el filtro pide solo esa investigación, sin dejar los otros sucesos a la vista, y lo anuncia", async () => {
    const usuario = userEvent.setup();
    let soltar: (r: Response) => void = () => {};
    const { pedidos } = abrir(
      responder({
        ...comunes,
        [TABLERO]: (p) => (conFiltro(p) ? new Promise((listo) => (soltar = listo)) : json(pagina([PRIMERO, SEGUNDO]))),
      }),
    );
    await lista();
    const filtro = screen.getByRole("combobox", FILTRO);
    expect(
      within(filtro)
        .getAllByRole("option")
        .map((o) => o.textContent),
    ).toEqual(["Todas", "Investigación sin abrir", "Investigación en curso", "Investigación concluida"]);
    await usuario.selectOptions(filtro, "en_curso");
    expect(tablero(pedidos).map(conFiltro)).toContain("en_curso");
    expect(screen.queryByRole("list", { name: "Sucesos abiertos" })).toBeNull();
    await act(async () => soltar(json(pagina([{ ...SEGUNDO, investigacion: "en_curso" }]))));
    expect(within(await lista()).getAllByRole("article")).toHaveLength(1);
    expect(screen.getAllByRole("status").map((s) => s.textContent)).toContain(
      "Se ven solo los sucesos con la investigación en curso.",
    );
    // La cuenta del encabezado dice que es la del filtro, no la de todo el alcance.
    expect(encabezado()).toMatch(
      /1 suceso abierto( en [^()]+)? \(solo con la investigación en curso\) con 0 relojes vencidos/,
    );
    // El selector sigue siendo el mismo y conserva el foco (WCAG 2.4.3).
    expect(document.activeElement).toBe(screen.getByRole("combobox", FILTRO));
  });

  it("REQ-SUC-009: sin sucesos en esa situación lo dice y deja quitar el filtro sin perder el foco", async () => {
    const usuario = userEvent.setup();
    abrir(responder({ ...comunes, [TABLERO]: (p) => json(pagina(conFiltro(p) ? [] : [PRIMERO])) }));
    await lista();
    await usuario.selectOptions(screen.getByRole("combobox", FILTRO), "concluida");
    expect(
      await screen.findByRole("heading", { name: "Ningún suceso abierto con la investigación concluida" }),
    ).toBeTruthy();
    expect(screen.queryByText(/todos los registrados están cerrados/)).toBeNull();
    await usuario.click(screen.getByRole("button", { name: "Ver todos los sucesos abiertos" }));
    expect(await lista()).toBeTruthy();
    expect((screen.getByRole("combobox", FILTRO) as HTMLSelectElement).value).toBe("");
    expect(document.activeElement).toBe(screen.getByRole("heading", { level: 1 }));
  });
});
