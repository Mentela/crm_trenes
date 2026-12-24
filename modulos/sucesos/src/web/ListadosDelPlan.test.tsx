// @vitest-environment jsdom
// Los tres listados del plan de respuesta de a páginas (T1-155): «Ver más», el error que conserva lo cargado, el foco
// (WCAG 2.4.3) y los anuncios (WCAG 4.1.3). Lo demás de la pantalla está en PlanDeRespuesta.test.tsx.
import { act, cleanup, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it } from "vitest";
import PlanDeRespuesta from "./PlanDeRespuesta.tsx";
import { consultaDe, json, montar, type Pedido, porRuta } from "./pruebas.test-utils.tsx";

const PLAN = "/api/sucesos/plan-de-respuesta";
const RELOJ = {
  base: "2027-03-01",
  vence: "2028-03-01T02:59:59.999Z",
  avisoDesde: "2028-01-31T02:59:59.999Z",
  estado: "en_curso",
};
const SITUACION = {
  empresaId: "emp-1",
  empresas: ["emp-1", "emp-2"],
  linea: "belgrano",
  fecha: "2027-09-10",
  vigente: { origen: "anexo_1", version: null, documentos: ["SO-001"] },
  revision: { ...RELOJ, ultimaVersion: null },
  revisionPendiente: false,
  cambiosPendientes: [],
  simulacro: { ...RELOJ, ultimo: null },
};

type Fila = { id: string } & Record<string, unknown>;
type Caso = {
  req: string;
  ruta: string;
  region: string;
  tabla: string;
  enFrase: string;
  uno: string;
  varios: string;
  vacio: string;
  /** La fila `n`, con la fecha dada; `texto` es lo que la distingue en la tabla. */
  fila: (n: number, fecha: string) => Fila;
};

const CASOS: Caso[] = [
  {
    req: "REQ-SUC-021",
    ruta: "simulacros",
    region: "Simulacros",
    tabla: "Simulacros de la línea",
    enFrase: "simulacros de la línea",
    uno: "simulacro",
    varios: "simulacros",
    vacio: "Sin simulacros registrados",
    fila: (n, fecha) => ({
      id: `sim_${n}`,
      linea: "belgrano",
      ramal: "c3",
      km: n,
      fecha,
      escenario: `Escenario ${n}`,
      participantes: [],
      resultados: "",
      acciones: [],
    }),
  },
  {
    req: "REQ-SUC-022",
    ruta: "capacitaciones",
    region: "Capacitación del personal",
    tabla: "Capacitaciones de 2027",
    enFrase: "capacitaciones de 2027",
    uno: "capacitación",
    varios: "capacitaciones",
    vacio: "Sin capacitaciones en 2027",
    fila: (n, fecha) => ({
      id: `cap_${n}`,
      linea: "belgrano",
      fecha,
      contenido: `Contenido ${n}`,
      instructor: "Ing. Paz",
      asistentes: [],
      constancia: "Acta",
    }),
  },
  {
    req: "REQ-SUC-019",
    ruta: "versiones",
    region: "Versiones",
    tabla: "Versiones del PRE",
    enFrase: "versiones del PRE",
    uno: "versión",
    varios: "versiones",
    vacio: "Sin versiones propias",
    fila: (n, fecha) => ({
      id: `pre_${n}`,
      linea: "belgrano",
      numero: n,
      titulo: "PRE",
      documento: "PRE",
      revisadaEl: "2027-01-01",
      motivo: "",
      responsable: "",
      vigenteDesde: fecha,
      comunicadaEl: null,
      constanciaCnrt: null,
      coordinaciones: [],
    }),
  },
];

/** Una respuesta que llega cuando el test la suelta. */
function demorada() {
  let soltar: (r: Response) => void = () => {};
  const respuesta = new Promise<Response>((resolver) => {
    soltar = resolver;
  });
  return {
    respuesta,
    soltar: (r: Response) =>
      act(async () => {
        soltar(r);
        await new Promise((listo) => setTimeout(listo, 20));
      }),
  };
}

const error = (estado = 503) => json({ title: "Error" }, estado);

afterEach(cleanup);

describe.each(CASOS)("listado de $ruta del plan, por páginas (T1-155)", (caso) => {
  const { req, tabla, varios, enFrase } = caso;
  const pagina = (filas: Fila[], siguiente: string | null = null) => json({ [caso.ruta]: filas, siguiente });
  const UNA = caso.fila(1, "2027-08-01");
  const DOS = caso.fila(2, "2027-07-01");
  const TRES = caso.fila(3, "2027-06-01");
  const CUATRO = caso.fila(4, "2027-05-01");

  /** Abre la pantalla; las respuestas del listado salen de la cola, en orden de pedido. */
  const abrir = (...cola: (() => Response | Promise<Response>)[]) => {
    const vacias = Object.fromEntries(
      CASOS.map((c) => [`${PLAN}/${c.ruta}`, () => json({ [c.ruta]: [], siguiente: null })]),
    );
    const r = montar(
      (cliente) => <PlanDeRespuesta params={{}} ahora={new Date("2027-09-10T15:00:00Z")} cliente={cliente} />,
      porRuta({
        ...vacias,
        [`${PLAN}/situacion`]: (p) => json({ ...SITUACION, empresaId: consultaDe(p).empresa ?? "emp-1" }),
        [`${PLAN}/capacitaciones/faltantes`]: () => json({ anio: 2027, personal: [] }),
        [`${PLAN}/${caso.ruta}`]: () => (cola.shift() ?? (() => pagina([])))(),
      }),
      { lineas: ["belgrano"], ramales: [] },
    );
    const pedidos = () => r.pedidos.filter((p: Pedido) => p.ruta.split("?")[0] === `${PLAN}/${caso.ruta}`);
    return { ...r, delListado: pedidos };
  };

  const region = () => within(screen.getByRole("region", { name: caso.region }));
  const filas = () =>
    within(screen.getByRole("table", { name: tabla }))
      .getAllByRole("row")
      .slice(1);
  /** Las fechas a la vista: cada fila de prueba tiene la suya. */
  const fechas = () => filas().map((f) => f.textContent?.match(/\d\d\/0[5-8]\/2027/)?.[0]);
  const verMas = () => screen.findByRole("button", { name: `Ver más ${varios}` });
  const estado = () =>
    region()
      .getAllByRole("status")
      .map((s) => s.textContent)
      .join("|");

  it(`${req}: «Ver más» pide la página siguiente, dice cuántos se ven y lleva el foco a la primera fila nueva`, async () => {
    const usuario = userEvent.setup();
    const r = abrir(
      () => pagina([UNA, DOS], "cur1"),
      () => pagina([TRES, CUATRO], null),
    );
    (await verMas()).focus();
    expect(region().getByText(`2 ${varios} a la vista, lo más reciente primero; hay más.`)).toBeTruthy();
    await usuario.keyboard("{Enter}");
    await waitFor(() => expect(filas()).toHaveLength(4));
    expect(fechas()).toEqual(["01/08/2027", "01/07/2027", "01/06/2027", "01/05/2027"]);
    expect(consultaDe(r.delListado()[1] as Pedido).despuesDe).toBe("cur1");
    await waitFor(() => expect(document.activeElement).toBe(filas()[2]));
    // Recibe el foco pero no se suma al recorrido del teclado.
    expect(document.activeElement?.getAttribute("tabindex")).toBe("-1");
    expect(estado()).toContain(`4 ${varios} a la vista; no hay más.`);
    expect(region().getAllByText(`4 ${varios} a la vista; no hay más.`)).toHaveLength(2);
    expect(screen.queryByRole("button", { name: `Ver más ${varios}` })).toBeNull();
  });

  it(`${req}: si entran todos en una página, no hay «Ver más» ni aviso`, async () => {
    abrir(() => pagina([UNA]));
    await waitFor(() => expect(fechas()).toEqual(["01/08/2027"]));
    expect(screen.queryByRole("button", { name: `Ver más ${varios}` })).toBeNull();
    expect(region().queryByText(/a la vista/)).toBeNull();
  });

  it(`${req}: si la página siguiente falla, lo dice, conserva lo cargado y «Reintentar» no pierde el foco ni queda sin anunciar`, async () => {
    const usuario = userEvent.setup();
    const otra = demorada();
    const ultima = demorada();
    const r = abrir(
      () => pagina([UNA, DOS], "cur1"),
      () => error(),
      () => otra.respuesta,
      () => ultima.respuesta,
    );
    (await verMas()).focus();
    await usuario.keyboard("{Enter}");
    const alerta = await region().findByRole("alert");
    expect(alerta.textContent).toContain(`No pudimos traer más ${varios}`);
    expect(alerta.textContent).toContain("Lo que ya se ve queda como está.");
    expect(filas()).toHaveLength(2);
    const reintentar = region().getByRole("button", { name: "Reintentar" });
    expect(document.activeElement).toBe(reintentar);

    // Vuelve a fallar: mientras pide y al fallar lo dice, y el foco sigue en el botón.
    await usuario.keyboard("{Enter}");
    expect(estado()).toContain(`Volviendo a pedir más ${varios}…`);
    expect(reintentar.getAttribute("aria-busy")).toBe("true");
    expect(document.activeElement).toBe(reintentar);
    await usuario.keyboard("{Enter}"); // ocupado: no pide de nuevo
    await otra.soltar(error());
    expect(estado()).toContain(`Seguimos sin poder traer más ${varios}.`);
    expect(document.activeElement).toBe(reintentar);
    expect(filas()).toHaveLength(2);

    // Sale bien: la misma página, el foco en la primera nueva y la cuenta anunciada.
    await usuario.keyboard("{Enter}");
    expect(estado()).toContain(`Volviendo a pedir más ${varios}…`);
    await ultima.soltar(pagina([TRES], "cur2"));
    expect(filas()).toHaveLength(3);
    expect(document.activeElement).toBe(filas()[2]);
    expect(estado()).toContain(`3 ${varios} a la vista, lo más reciente primero; hay más.`);
    expect(region().queryByRole("alert")).toBeNull();
    expect(await verMas()).toBeTruthy();
    expect(r.delListado().map((p) => consultaDe(p).despuesDe)).toEqual([undefined, "cur1", "cur1", "cur1"]);
  });

  it(`${req}: si la página siguiente falla por permisos, no ofrece reintentar y el foco queda en el aviso`, async () => {
    const usuario = userEvent.setup();
    abrir(
      () => pagina([UNA], "cur1"),
      () => error(403),
    );
    await usuario.click(await verMas());
    const alerta = await region().findByRole("alert");
    expect(region().queryByRole("button", { name: /Reintentar|Ver más/ })).toBeNull();
    await waitFor(() => expect(document.activeElement).not.toBe(document.body));
    expect(document.activeElement?.contains(alerta)).toBe(true);
  });

  it(`${req}: si la persona siguió por otro lado mientras cargaba, «Ver más» no le saca el foco`, async () => {
    const usuario = userEvent.setup();
    const segunda = demorada();
    abrir(
      () => pagina([UNA], "cur1"),
      () => segunda.respuesta,
    );
    await usuario.click(await verMas());
    const empresa = screen.getByRole("combobox", { name: "Empresa" });
    empresa.focus();
    await segunda.soltar(pagina([DOS]));
    expect(filas()).toHaveLength(2);
    expect(document.activeElement).toBe(empresa);
  });

  it(`${req}: si falla la primera página, «Reintentar» no pierde el foco ni queda sin anunciar, falle o salga bien`, async () => {
    const usuario = userEvent.setup();
    const otra = demorada();
    const ultima = demorada();
    abrir(
      () => error(),
      () => otra.respuesta,
      () => ultima.respuesta,
    );
    await screen.findByRole("region", { name: caso.region });
    const alerta = await region().findByRole("alert");
    expect(alerta.textContent).toContain(`No pudimos cargar ${enFrase}`);
    const reintentar = within(alerta).getByRole("button", { name: "Reintentar" });
    reintentar.focus();
    await usuario.keyboard("{Enter}");
    // La pantalla de error sigue en su lugar mientras pide.
    expect(region().getByRole("alert")).toBe(alerta);
    expect(document.activeElement).toBe(reintentar);
    expect(estado()).toContain(`Volviendo a pedir ${enFrase}…`);
    await otra.soltar(error());
    expect(document.activeElement).toBe(reintentar);
    expect(estado()).toContain(`Seguimos sin poder cargar ${enFrase}.`);

    await usuario.keyboard("{Enter}");
    await ultima.soltar(pagina([UNA]));
    expect(region().queryByRole("alert")).toBeNull();
    expect(document.activeElement).toBe(screen.getByRole("table", { name: tabla }).closest("section"));
    expect(estado()).toContain(`1 ${caso.uno} a la vista; no hay más.`);
  });

  it(`${req}: si al reintentar la primera página no hay ninguno, el foco queda en el listado y se anuncia`, async () => {
    const usuario = userEvent.setup();
    abrir(
      () => error(),
      () => pagina([]),
    );
    await screen.findByRole("region", { name: caso.region });
    (await region().findByRole("button", { name: "Reintentar" })).focus();
    await usuario.keyboard("{Enter}");
    const vacio = await region().findByRole("heading", { name: caso.vacio });
    await waitFor(() => expect(document.activeElement?.contains(vacio)).toBe(true));
    expect(document.activeElement).not.toBe(document.body);
    expect(estado()).toContain(`${caso.vacio}.`);
  });

  it(`${req}: al elegir otra empresa, ni el error ni lo cargado de la anterior quedan a la vista`, async () => {
    const usuario = userEvent.setup();
    abrir(
      () => pagina([UNA], "cur1"),
      () => pagina([DOS], "cur9"),
      () => error(),
    );
    const elegir = (empresa: string) =>
      usuario.selectOptions(screen.getByRole("combobox", { name: "Empresa" }), empresa);
    await verMas();
    await elegir("emp-2");
    await waitFor(() => expect(fechas()).toEqual(["01/07/2027"]));
    await elegir("emp-1");
    await waitFor(() => expect(fechas()).toEqual(["01/08/2027"]));
    await usuario.click(await verMas());
    await region().findByRole("alert");
    // Las dos situaciones ya están leídas: el cambio es en el acto, sin pasar por «cargando» ni desmontar la pantalla.
    await elegir("emp-2");
    await waitFor(() => expect(fechas()).toEqual(["01/07/2027"]));
    expect(region().queryByRole("alert")).toBeNull();
    expect(await verMas()).toBeTruthy();
  });
});

describe("capacitaciones del plan: otro año (T1-155)", () => {
  it("REQ-SUC-022: al elegir otro año, el error de «Ver más» no queda y se pide desde la primera página", async () => {
    const usuario = userEvent.setup();
    const CAPACITACION = CASOS[1] as Caso;
    const { pedidos } = montar(
      (cliente) => <PlanDeRespuesta params={{}} ahora={new Date("2027-09-10T15:00:00Z")} cliente={cliente} />,
      porRuta({
        [`${PLAN}/situacion`]: () => json(SITUACION),
        [`${PLAN}/capacitaciones/faltantes`]: () => json({ anio: 2027, personal: [] }),
        [`${PLAN}/simulacros`]: () => json({ simulacros: [], siguiente: null }),
        [`${PLAN}/versiones`]: () => json({ versiones: [], siguiente: null }),
        [`${PLAN}/capacitaciones`]: (p) =>
          consultaDe(p).despuesDe
            ? error()
            : json({ capacitaciones: [CAPACITACION.fila(1, `${consultaDe(p).anio}-08-01`)], siguiente: "cur1" }),
      }),
      { lineas: ["belgrano"], ramales: [] },
    );
    await usuario.click(await screen.findByRole("button", { name: "Ver más capacitaciones" }));
    await screen.findByRole("alert");
    await usuario.selectOptions(screen.getByRole("combobox", { name: "Año" }), "2026");
    expect(await screen.findByText("01/08/2026")).toBeTruthy();
    expect(screen.queryByRole("alert")).toBeNull();
    expect(screen.getByRole("button", { name: "Ver más capacitaciones" })).toBeTruthy();
    const del2026 = pedidos.filter((p) => p.ruta.includes("/capacitaciones?") && consultaDe(p).anio === "2026");
    expect(del2026.map((p) => consultaDe(p).despuesDe)).toEqual([undefined]);
  });
});
