// @vitest-environment jsdom
import { cleanup, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it } from "vitest";
import type {
  Capacitacion,
  PaginaDeCapacitaciones,
  PaginaDeSimulacros,
  SinCapacitacion,
  SituacionDelPlan,
  VersionDelPre,
} from "./informes.ts";
import PlanDeRespuesta from "./PlanDeRespuesta.tsx";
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

/** 12:00 del 10/9/2027 en la hora oficial. */
const AHORA = new Date("2027-09-10T15:00:00Z");
const PLAN = "/api/sucesos/plan-de-respuesta";
const SITUACION = `${PLAN}/situacion`;
const VERSIONES = `${PLAN}/versiones`;
const SIMULACROS = `${PLAN}/simulacros`;
const CAPACITACIONES = `${PLAN}/capacitaciones`;
const FALTANTES = `${PLAN}/capacitaciones/faltantes`;

const VERSION: VersionDelPre = {
  id: "pre_1",
  linea: "belgrano",
  numero: 2,
  titulo: "PRE Belgrano revisión 2027",
  documento: "PRE-BEL rev. 2",
  revisadaEl: "2027-06-15",
  motivo: "Revisión anual",
  responsable: "Gerencia de Seguridad Operacional",
  vigenteDesde: "2027-07-01",
  comunicadaEl: "2027-06-20",
  constanciaCnrt: "NO-2027-123-CNRT",
  coordinaciones: [{ id: "coo_1", operador: "Trenes Argentinos", coordinadaEl: "2027-06-25", constancia: "Acta 7" }],
};

const ANEXO: SituacionDelPlan = {
  empresaId: "emp-1",
  empresas: ["emp-1"],
  linea: "belgrano",
  fecha: "2027-09-10",
  vigente: { origen: "anexo_1", version: null, documentos: ["SO-001", "SO-PE-001"] },
  revision: {
    base: "2027-03-01",
    vence: "2028-03-01T02:59:59.999Z",
    avisoDesde: "2028-01-31T02:59:59.999Z",
    estado: "en_curso",
    ultimaVersion: null,
  },
  revisionPendiente: false,
  cambiosPendientes: [],
  simulacro: {
    base: "2027-03-01",
    vence: "2028-03-01T02:59:59.999Z",
    avisoDesde: "2028-01-31T02:59:59.999Z",
    estado: "en_curso",
    ultimo: null,
  },
};

const PROPIO: SituacionDelPlan = {
  ...ANEXO,
  vigente: { origen: "propio", version: VERSION, documentos: null },
  revision: { ...ANEXO.revision, base: "2027-06-15", ultimaVersion: 2 },
  revisionPendiente: true,
  cambiosPendientes: [
    {
      id: "cpr_1",
      linea: "belgrano",
      tipo: "infraestructura",
      descripcion: "Nuevo paso a nivel en el km 212",
      ocurridoEl: "2027-08-20",
      pendiente: true,
    },
  ],
};

const SIMULACRO: PaginaDeSimulacros = {
  simulacros: [
    {
      id: "sim_1",
      linea: "belgrano",
      ramal: "c3",
      km: 15.2,
      fecha: "2027-05-20",
      escenario: "Descarrilamiento con derrame en zona urbana",
      participantes: [
        { tipo: "organismo", nombre: "Bomberos de Rosario" },
        { tipo: "propio", nombre: "Cuadrilla C3" },
      ],
      resultados: "Respuesta en 25 min",
      acciones: [
        {
          descripcion: "Actualizar contactos",
          responsable: "CCT",
          vence: "2027-07-01",
          estado: "pendiente",
          evidencia: null,
        },
        {
          descripcion: "Comprar barreras",
          responsable: "Logística",
          vence: null,
          estado: "cumplida",
          evidencia: { referencia: "OC 55", huella: null },
        },
      ],
    },
  ],
  siguiente: null,
};

const capacitacion = (cambios: Partial<Capacitacion> = {}): Capacitacion => ({
  id: "cap_1",
  linea: "belgrano",
  fecha: "2027-04-12",
  contenido: "Roles del PRE y comunicación al CCT",
  instructor: "Ing. Paz",
  asistentes: ["L-1", "L-2", "L-3"],
  constancia: "Acta de capacitación 12",
  ...cambios,
});

const CAPACITACIONES_DEL_ANIO: PaginaDeCapacitaciones = { capacitaciones: [capacitacion()], siguiente: null };
const FALTAN: SinCapacitacion = {
  anio: 2027,
  personal: [{ id: "per_1", linea: "belgrano", legajo: "L-9", nombre: "Juana Ruiz", categoria: "jerarquico" }],
};

const todo = (cambios: Record<string, (p: Pedido) => Response | Promise<Response>> = {}) =>
  porRuta({
    [SITUACION]: () => json(PROPIO),
    [VERSIONES]: () => json({ versiones: [VERSION], siguiente: null }),
    [SIMULACROS]: () => json(SIMULACRO),
    [CAPACITACIONES]: () => json(CAPACITACIONES_DEL_ANIO),
    [FALTANTES]: () => json(FALTAN),
    ...cambios,
  });

const BELGRANO = { lineas: ["belgrano"], ramales: [] };

const abrir = (r: Responder, permitido = BELGRANO) =>
  montar((cliente) => <PlanDeRespuesta params={{}} ahora={AHORA} cliente={cliente} />, r, permitido);

const encabezado = () => screen.getByRole("heading", { level: 1 }).closest("header")?.textContent ?? "";
const vigente = () => screen.findByRole("region", { name: "PRE vigente" });
const pedidosA = (pedidos: Pedido[], ruta: string) => pedidos.filter((p) => p.ruta.split("?")[0] === ruta);

afterEach(cleanup);

describe("plan de respuesta: estados de la página", () => {
  it("REQ-SUC-019: mientras llega la situación del plan, lo dice", () => {
    abrir(() => nunca());
    expect(screen.getByRole("heading", { level: 1, name: "Plan de respuesta ante emergencias" })).toBeTruthy();
    expect(screen.getAllByRole("status").map((s) => s.textContent)).toContain("Cargando la situación del plan…");
  });

  it("REQ-SUC-019: si la situación no llega, lo dice y deja reintentar con el teclado", async () => {
    const usuario = userEvent.setup();
    let intentos = 0;
    abrir(todo({ [SITUACION]: () => (++intentos === 1 ? json({ title: "Error" }, 503) : json(PROPIO)) }));
    const alerta = await screen.findByRole("alert");
    expect(within(alerta).getByText("No pudimos traer el plan de respuesta")).toBeTruthy();
    within(alerta).getByRole("button", { name: "Reintentar" }).focus();
    await usuario.keyboard("{Enter}");
    expect(await vigente()).toBeTruthy();
  });

  it("REQ-SUC-019: sin permiso, lo dice y no ofrece reintentar", async () => {
    abrir(todo({ [SITUACION]: () => json({ title: "Prohibido" }, 403) }));
    const alerta = await screen.findByRole("alert");
    expect(alerta.textContent).toContain("Tu rol no permite ver el plan de respuesta.");
    expect(within(alerta).queryByRole("button")).toBeNull();
  });

  it("REQ-SUC-019: un usuario sin líneas no pide nada y lo dice", () => {
    const r = abrir(todo(), { lineas: [], ramales: [] });
    expect(screen.getByRole("heading", { name: "Sin líneas asignadas" })).toBeTruthy();
    expect(r.pedidos).toEqual([]);
  });

  it("REQ-SUC-021: si los simulacros fallan, el resto se ve y esa sección deja reintentar", async () => {
    abrir(todo({ [SIMULACROS]: () => json({ title: "Error" }, 503) }));
    await vigente();
    const simulacros = screen.getByRole("region", { name: "Simulacros" });
    const alerta = await within(simulacros).findByRole("alert");
    expect(within(alerta).getByRole("button", { name: "Reintentar" })).toBeTruthy();
    expect(await screen.findByRole("table", { name: "Capacitaciones de 2027" })).toBeTruthy();
  });

  it("REQ-SUC-021 y REQ-SUC-022: sin simulacros ni capacitaciones, lo dice en cada sección", async () => {
    abrir(
      todo({
        [SIMULACROS]: () => json({ simulacros: [], siguiente: null }),
        [CAPACITACIONES]: () => json({ capacitaciones: [], siguiente: null }),
        [FALTANTES]: () => json({ anio: 2027, personal: [] }),
        [VERSIONES]: () => json({ versiones: [], siguiente: null }),
      }),
    );
    expect(await screen.findByRole("heading", { name: "Sin simulacros registrados" })).toBeTruthy();
    expect(await screen.findByRole("heading", { name: "Sin capacitaciones en 2027" })).toBeTruthy();
    expect(await screen.findByRole("heading", { name: "Todo el personal está capacitado" })).toBeTruthy();
    expect(await screen.findByRole("heading", { name: "Sin versiones propias" })).toBeTruthy();
  });
});

describe("plan de respuesta: el contenido", () => {
  it("REQ-SUC-019: sin versión propia comunicada, rige el PRE del anexo 1", async () => {
    abrir(todo({ [SITUACION]: () => json(ANEXO) }));
    const region = await vigente();
    expect(region.textContent).toContain("Rige el PRE del anexo 1");
    expect(region.textContent).toContain("SO-001 y SO-PE-001");
    expect(encabezado()).toContain("PRE del anexo 1");
  });

  it("REQ-SUC-019: con versión propia, muestra cuál rige, desde cuándo y su comunicación a la CNRT", async () => {
    abrir(todo());
    const region = await vigente();
    expect(region.textContent).toContain("Versión 2 · PRE Belgrano revisión 2027");
    expect(region.textContent).toContain("01/07/2027");
    expect(region.textContent).toContain("20/06/2027 · NO-2027-123-CNRT");
    expect(region.textContent).toContain("1 operador");
    expect(encabezado()).toContain("Belgrano");
  });

  it("REQ-SUC-020 y REQ-SUC-021: los relojes anuales de revisión y de simulacro, cada uno con su norma", async () => {
    abrir(todo());
    await vigente();
    const revision = screen.getByRole("group", { name: "Revisión anual del PRE" });
    expect(revision.textContent).toContain("Contrato 7.6.2.3; técnico 8.1.4");
    const simulacro = screen.getByRole("group", { name: "Simulacro anual" });
    expect(simulacro.textContent).toContain("Contrato 7.6.2.4");
  });

  it("REQ-SUC-020: un cambio significativo sin atender deja la revisión pendiente y lo lista", async () => {
    abrir(todo());
    await vigente();
    const cambios = screen.getByRole("list", { name: "Cambios significativos sin atender" });
    expect(cambios.textContent).toContain("Infraestructura");
    expect(cambios.textContent).toContain("Nuevo paso a nivel en el km 212");
    expect(screen.getByText("Revisión pendiente")).toBeTruthy();
  });

  it("REQ-SUC-021: los simulacros con su ubicación, sus participantes y las acciones pendientes", async () => {
    abrir(todo());
    const tabla = await screen.findByRole("table", { name: "Simulacros de la línea" });
    await within(tabla).findByText("Descarrilamiento con derrame en zona urbana");
    const fila = within(tabla).getAllByRole("row")[1] as HTMLElement;
    expect(fila.textContent).toContain("20/05/2027");
    expect(fila.textContent).toContain("Belgrano · ramal c3 · km 15,200");
    expect(fila.textContent).toContain("Organismo público: Bomberos de Rosario");
    expect(fila.textContent).toContain("1 pendiente de 2");
  });

  it("REQ-SUC-022: las capacitaciones del año y el personal que todavía no se capacitó", async () => {
    abrir(todo());
    const tabla = await screen.findByRole("table", { name: "Capacitaciones de 2027" });
    expect(await within(tabla).findByText("Roles del PRE y comunicación al CCT")).toBeTruthy();
    expect(tabla.textContent).toContain("3");
    const faltan = await screen.findByRole("table", { name: "Personal sin capacitación en 2027" });
    expect(await within(faltan).findByText("Juana Ruiz")).toBeTruthy();
    expect(faltan.textContent).toContain("Jerárquico");
  });

  it("REQ-SUC-022: elegir otro año pide sus capacitaciones y su faltante", async () => {
    const usuario = userEvent.setup();
    const r = abrir(todo());
    await screen.findByRole("table", { name: "Capacitaciones de 2027" });
    await usuario.selectOptions(screen.getByRole("combobox", { name: "Año" }), "2026");
    expect(await screen.findByRole("table", { name: "Capacitaciones de 2026" })).toBeTruthy();
    expect(consultaDe(pedidosA(r.pedidos, CAPACITACIONES).at(-1) as Pedido).anio).toBe("2026");
    expect(consultaDe(pedidosA(r.pedidos, FALTANTES).at(-1) as Pedido).anio).toBe("2026");
  });

  it("REQ-SUC-019: con varias líneas, elegir otra pide todo de esa línea", async () => {
    const usuario = userEvent.setup();
    const r = abrir(todo(), { lineas: ["belgrano", "urquiza"], ramales: [] });
    await vigente();
    expect(consultaDe(pedidosA(r.pedidos, SITUACION)[0] as Pedido).linea).toBe("belgrano");
    await usuario.selectOptions(screen.getByRole("combobox", { name: "Línea" }), "urquiza");
    await waitFor(() => expect(consultaDe(pedidosA(r.pedidos, SITUACION).at(-1) as Pedido).linea).toBe("urquiza"));
    for (const ruta of [SIMULACROS, CAPACITACIONES, FALTANTES, VERSIONES]) {
      await waitFor(() => expect(consultaDe(pedidosA(r.pedidos, ruta).at(-1) as Pedido).linea).toBe("urquiza"));
    }
  });
});

describe("plan de respuesta: la CNRT", () => {
  const CNRT = { id: "u-cnrt", nombre: "Inspección CNRT", empresa: "cnrt", roles: ["cnrt"] as const };
  const DE_LA_CONCESIONARIA: SituacionDelPlan = {
    ...PROPIO,
    empresaId: "concesionaria",
    empresas: ["concesionaria", "operador-sa"],
  };
  const DEL_OPERADOR: SituacionDelPlan = { ...ANEXO, empresaId: "operador-sa", empresas: DE_LA_CONCESIONARIA.empresas };
  const abrirComoCnrt = () =>
    montar(
      (cliente) => <PlanDeRespuesta params={{}} ahora={AHORA} cliente={cliente} />,
      todo({
        [SITUACION]: (p) => json(consultaDe(p).empresa === "operador-sa" ? DEL_OPERADOR : DE_LA_CONCESIONARIA),
      }),
      BELGRANO,
      { ...CNRT, roles: [...CNRT.roles] },
    );

  it("REQ-SUC-019: ve el PRE de la empresa que eligió la API y las tablas son de esa misma empresa", async () => {
    const r = abrirComoCnrt();
    await vigente();
    expect(encabezado()).toContain("la versión 2 del PRE propio");
    expect(encabezado()).toContain("concesionaria");
    expect(consultaDe(pedidosA(r.pedidos, SITUACION)[0] as Pedido).empresa).toBeUndefined();
    for (const ruta of [SIMULACROS, CAPACITACIONES, FALTANTES, VERSIONES]) {
      await waitFor(() => expect(consultaDe(pedidosA(r.pedidos, ruta).at(-1) as Pedido).empresa).toBe("concesionaria"));
    }
  });

  it("REQ-SUC-019: elegir otra empresa pide su situación y sus registros", async () => {
    const usuario = userEvent.setup();
    const r = abrirComoCnrt();
    await vigente();
    await usuario.selectOptions(screen.getByRole("combobox", { name: "Empresa" }), "operador-sa");
    await waitFor(() => expect(encabezado()).toContain("PRE del anexo 1"));
    expect(encabezado()).toContain("operador-sa");
    expect(consultaDe(pedidosA(r.pedidos, SITUACION).at(-1) as Pedido).empresa).toBe("operador-sa");
    for (const ruta of [SIMULACROS, CAPACITACIONES, FALTANTES, VERSIONES]) {
      await waitFor(() => expect(consultaDe(pedidosA(r.pedidos, ruta).at(-1) as Pedido).empresa).toBe("operador-sa"));
    }
  });
});

describe("plan de respuesta: teclado y ARIA", () => {
  it("REQ-SUC-019: se recorre con el teclado: la línea, las tablas y el año", async () => {
    const usuario = userEvent.setup();
    abrir(todo(), { lineas: ["belgrano", "urquiza"], ramales: [] });
    await screen.findByRole("table", { name: "Personal sin capacitación en 2027" });
    await screen.findByRole("table", { name: "Versiones del PRE" });
    await usuario.tab();
    expect(document.activeElement).toBe(screen.getByRole("combobox", { name: "Línea" }));
    await usuario.tab();
    expect(document.activeElement).toBe(
      screen.getByRole("table", { name: "Simulacros de la línea" }).closest("section"),
    );
    await usuario.tab();
    expect(document.activeElement).toBe(screen.getByRole("combobox", { name: "Año" }));
    await usuario.tab();
    expect(document.activeElement).toBe(
      screen.getByRole("table", { name: "Capacitaciones de 2027" }).closest("section"),
    );
  });

  it("REQ-SUC-019: nombra las regiones para los lectores de pantalla", async () => {
    abrir(todo());
    await vigente();
    for (const nombre of ["PRE vigente", "Relojes anuales", "Simulacros", "Capacitación del personal", "Versiones"]) {
      expect(screen.getByRole("region", { name: nombre })).toBeTruthy();
    }
  });
});

describe("plan de respuesta: un refetch fallido no desmonta lo que se ve (T1-341)", () => {
  it("REQ-SUC-019: con el plan a la vista, si falla volver a pedir la situación, el plan sigue y no aparece el error", async () => {
    const red = conRutasQueFallan(todo());
    const { consultas } = abrir(red.responder);
    const region = await vigente();
    red.romper(SITUACION);
    await refetchFallido(consultas, ["sucesos", "plan-de-respuesta", "situacion"]);
    expect(screen.queryByText("No pudimos traer el plan de respuesta")).toBeNull();
    expect(screen.getByRole("region", { name: "PRE vigente" })).toBe(region);
  });

  it("REQ-SUC-021: con los simulacros a la vista, si falla volver a pedirlos, la tabla sigue con sus filas", async () => {
    const red = conRutasQueFallan(todo());
    const { consultas } = abrir(red.responder);
    const tabla = await screen.findByRole("table", { name: "Simulacros de la línea" });
    await within(tabla).findByText("Descarrilamiento con derrame en zona urbana");
    red.romper(SIMULACROS);
    await refetchFallido(consultas, ["sucesos", "plan-de-respuesta", "simulacros"]);
    const simulacros = screen.getByRole("region", { name: "Simulacros" });
    expect(within(simulacros).queryByRole("alert")).toBeNull();
    expect(screen.getByRole("table", { name: "Simulacros de la línea" })).toBe(tabla);
    expect(tabla.textContent).toContain("Descarrilamiento con derrame en zona urbana");
  });
});
