// @vitest-environment jsdom
import { cleanup, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it } from "vitest";
import DetalleDelSuceso from "./DetalleDelSuceso.tsx";
import { sucesoDeEjemplo } from "./detalle.test-utils.ts";
import type {
  CantidadDePedidos,
  CantidadDePersonas,
  ConvenioDelSuceso,
  DerivacionDelSuceso,
  NormalizacionDelSuceso,
  SucesoDelDetalle,
} from "./detalle.ts";
import { json, montar, nunca, type Pedido, type Responder } from "./pruebas.test-utils.tsx";

/** 09:00 del 28/11 en la hora oficial. */
const AHORA = new Date("2026-11-28T12:00:00Z");
const BASE = "/api/sucesos/suc_1";

const reloj = (clave: string, inicio: string, vence: string, extra: Record<string, unknown> = {}) => ({
  clave,
  tipo: clave,
  inicio,
  vence,
  cumplidoEn: null,
  descartadoEn: null,
  ...extra,
});

const SUCESO: SucesoDelDetalle = sucesoDeEjemplo({
  datosFaltantes: ["clima"],
  clima: null,
  inicioTrabajos: "2026-11-27T16:00:00.000Z",
  relojes: [
    reloj("restitucion", "2026-11-27T13:30:00Z", "2026-11-28T13:30:00Z", { cumplidoEn: "2026-11-27T16:00:00Z" }),
    reloj("restablecimiento", "2026-11-27T13:30:00Z", "2026-11-28T13:30:00Z"),
    reloj("expediente", "2026-11-27T13:05:00Z", "2026-12-04T13:05:00Z"),
    reloj("hecho_relevante", "2026-11-27T13:30:00Z", "2026-11-28T13:30:00Z", {
      descartadoEn: "2026-11-27T15:00:00Z",
    }),
  ],
});

const DERIVACION: DerivacionDelSuceso = {
  sucesoId: "suc_1",
  avisos: [
    {
      tipo: "derivacion",
      destino: "emergencias_medicas",
      nombre: "Emergencias médicas",
      ambito: "emergencias",
      motivo: "Hay heridos",
      norma: "SO-001 IV.3.1",
      obligatorio: true,
      exigeValidacion: false,
      registrable: true,
      enviados: ["avi_1"],
      contactos: [],
    },
    {
      tipo: "derivacion",
      destino: "policia",
      nombre: "Policía",
      ambito: "emergencias",
      motivo: "Accidente con heridos",
      norma: "SO-001 IV.3.2",
      obligatorio: true,
      exigeValidacion: false,
      registrable: true,
      enviados: [],
      contactos: [
        {
          id: "cem_1",
          tipo: "policia",
          nombre: "Comisaría 3.ª de Rosario",
          telefono: "0341 472-0000",
          canalAlternativo: null,
        },
        {
          id: "cem_2",
          tipo: "policia",
          nombre: "Policía de la Provincia",
          telefono: "911",
          canalAlternativo: "Radio canal 4",
        },
      ],
    },
    {
      tipo: "hecho_relevante",
      destino: "cnrt",
      nombre: "CNRT y Concedente",
      ambito: "autoridad",
      motivo: "Víctimas",
      norma: "Contrato 24.3.1",
      obligatorio: true,
      exigeValidacion: false,
      registrable: false,
      enviados: [],
      contactos: [],
    },
  ],
  enviados: [
    {
      id: "avi_1",
      destino: "emergencias_medicas",
      destinatario: "SAME 107",
      canal: "telefono",
      enviadoEn: "2026-11-27T13:40:00.000Z",
    },
  ],
};

const NORMALIZACION: NormalizacionDelSuceso = {
  normalizadoEn: "2026-11-27T20:10:00.000Z",
  interrupcion: { desde: "2026-11-27T13:05:00.000Z", hasta: "2026-11-27T20:10:00.000Z", minutos: 425 },
  danosEnLaVia: true,
  boletinDePrecaucion: "BP-2026-114",
  fundamentoSinPrecaucion: null,
};

const CONVENIO: ConvenioDelSuceso = {
  convenio: {
    id: "retiro-rufino",
    nombre: "Convenio Retiro–Rufino",
    operador: "SOFSE",
    norma: "Convenio con SOFSE, cl. 7",
  },
  tren: "Servicio 101",
  demandas: [
    {
      id: "dem_1",
      tipo: "reclamo",
      referencia: "REC-2026-0042",
      recibidaEn: "2026-11-27T15:00:00.000Z",
      vence: "2026-11-29T15:00:00.000Z",
      estado: "en_curso",
      aviso: null,
    },
  ],
};

const PERSONAS: CantidadDePersonas = { testigos: 2, victimas: 3, lesiones: 1 };
const PEDIDOS: CantidadDePedidos = { pedidos: 2, descargos: 1 };

type Respuestas = Partial<Record<string, () => Response | Promise<Response>>>;

/** Responde cada ruta del detalle con lo de arriba, salvo lo que cambie el test. */
const responder =
  (cambios: Respuestas = {}): Responder =>
  (pedido: Pedido) => {
    const rutas: Respuestas = {
      [BASE]: () => json(SUCESO),
      [`${BASE}/avisos`]: () => json(DERIVACION),
      [`${BASE}/normalizacion`]: () => json(NORMALIZACION),
      [`${BASE}/convenio-de-pasajeros`]: () => json(CONVENIO),
      [`${BASE}/personas/cantidad`]: () => json({ sucesoId: "suc_1", ...PERSONAS }),
      [`${BASE}/pedidos-de-informe/cantidad`]: () => json({ sucesoId: "suc_1", ...PEDIDOS }),
      ...cambios,
    };
    const respuesta = rutas[pedido.ruta];
    return respuesta ? respuesta() : json({ title: "Ruta no esperada" }, 500);
  };

const abrir = (r: Responder = responder()) =>
  montar((cliente) => <DetalleDelSuceso params={{ id: "suc_1" }} ahora={AHORA} cliente={cliente} />, r);

const titulo = () => screen.findByRole("heading", { level: 1, name: "Suceso LB-2026-0007" });
const region = (nombre: string) => screen.getByRole("region", { name: nombre });

afterEach(cleanup);

describe("detalle del suceso: estados de la página", () => {
  it("mientras llega el suceso, lo dice sin mostrar secciones a medias", () => {
    abrir(() => nunca());
    expect(screen.getByRole("heading", { level: 1, name: "Detalle del suceso" })).toBeTruthy();
    expect(screen.getByRole("status").textContent).toBe("Cargando el suceso…");
    expect(screen.queryByRole("region")).toBeNull();
  });

  it("si la API no responde, lo dice y deja reintentar con el teclado", async () => {
    const usuario = userEvent.setup();
    let intentos = 0;
    abrir(
      responder({
        [BASE]: () => {
          intentos++;
          return intentos === 1 ? json({ title: "Error interno" }, 503) : json(SUCESO);
        },
      }),
    );
    const alerta = await screen.findByRole("alert");
    expect(within(alerta).getByText("No pudimos traer el suceso")).toBeTruthy();
    expect(alerta.textContent).toContain("El servidor no respondió. Probá de nuevo en un momento.");
    await usuario.tab();
    expect(document.activeElement).toBe(within(alerta).getByRole("button", { name: "Reintentar" }));
    await usuario.keyboard("{Enter}");
    expect(await titulo()).toBeTruthy();
  });

  it("un suceso que no existe o está fuera del alcance no se reintenta: se explica", async () => {
    abrir(responder({ [BASE]: () => json({ title: "No encontrado" }, 404) }));
    const alerta = await screen.findByRole("alert");
    expect(within(alerta).getByText("No encontramos el suceso")).toBeTruthy();
    expect(alerta.textContent).toContain("tu alcance");
    expect(within(alerta).queryByRole("button")).toBeNull();
  });
});

describe("detalle del suceso: éxito", () => {
  it("REQ-SUC-002: el encabezado dice el estado, la clasificación y el lugar por ramal y km", async () => {
    abrir();
    const h1 = await titulo();
    const encabezado = h1.closest("header") as HTMLElement;
    expect(within(encabezado).getByText("Informado")).toBeTruthy();
    expect(encabezado.textContent).toContain("Accidente · Descarrilamientos · Accidente leve o importante");
    expect(encabezado.textContent).toContain("Belgrano · ramal c3 · km 12,400");
    expect(encabezado.textContent).toContain("27/11/2026 10:05");
    expect(document.title).toBe("Suceso LB-2026-0007 · CRM ferroviario");
  });

  it("REQ-SUC-004: los relojes van con su norma, el más comprometido primero, y el descartado aparte", async () => {
    abrir();
    await titulo();
    const relojes = region("Relojes");
    const grupos = within(relojes).getAllByRole("group");
    expect(grupos.map((g) => g.getAttribute("aria-label"))).toEqual([
      "Restablecer la circulación",
      "Presentar el expediente",
      "Iniciar la restitución",
    ]);
    const [restablecer, , restitucion] = grupos as [HTMLElement, HTMLElement, HTMLElement];
    expect(restablecer.textContent).toContain("Contrato 7.6.4.1; técnico 24.3.3");
    expect(restablecer.textContent).toContain("1 h 30 min");
    expect(restablecer.textContent).toContain("restan");
    expect(restablecer.textContent).toContain("Vence el 28/11/2026 10:30");
    expect(restitucion.textContent).toContain("cumplido");
    expect(within(relojes).getByText("1 por vencer")).toBeTruthy();
    const descartados = within(relojes).getByRole("list", { name: "Relojes descartados" });
    expect(descartados.textContent).toContain("Informar el hecho relevante");
    expect(descartados.textContent).toContain("Descartado el 27/11/2026 12:00");
  });

  it("REQ-SUC-001: los datos del suceso con lo que falta de los once", async () => {
    abrir();
    await titulo();
    const datos = region("Datos del suceso");
    const termino = (t: string) => within(datos).getByText(t).nextElementSibling?.textContent;
    expect(termino("Tren y locomotora")).toBe("2410 · A-912");
    expect(termino("Víctimas")).toBe("0 fatales · 1 herido grave · 2 heridos leves");
    expect(termino("Estado del tiempo")).toBe("Sin dato");
    expect(within(datos).getByRole("list", { name: "Datos que faltan" }).textContent).toBe("9 Estado del tiempo");
  });

  it("REQ-SUC-003: los avisos derivados, con lo enviado, lo pendiente y los teléfonos de la jurisdicción", async () => {
    abrir();
    await titulo();
    const avisos = region("Avisos");
    const lista = await within(avisos).findByRole("list", { name: "Avisos que deriva el suceso" });
    const items = within(lista)
      .getAllByRole("listitem")
      .filter((li) => li.parentElement === lista);
    expect(items[0]?.textContent).toContain("Emergencias médicas");
    expect(items[0]?.textContent).toContain("Enviado");
    expect(items[1]?.textContent).toContain("Pendiente");
    expect(items[1]?.textContent).toContain("SO-001 IV.3.2");
    expect(items[2]?.textContent).toContain("Se comunica aparte");
    const telefono = within(items[1] as HTMLElement).getByRole("link", {
      name: "Llamar a Comisaría 3.ª de Rosario (Policía): 0341 472-0000",
    });
    expect(telefono.getAttribute("href")).toBe("tel:03414720000");
    const enviados = within(avisos).getByRole("table", { name: "Avisos enviados" });
    expect(within(enviados).getByText("SAME 107")).toBeTruthy();
    expect(within(enviados).getByText("Teléfono")).toBeTruthy();
    expect(within(enviados).getByText("27/11/2026 10:40")).toBeTruthy();
  });

  it("REQ-SUC-033: la normalización con la interrupción y el boletín de precaución", async () => {
    abrir();
    await titulo();
    const normalizacion = region("Normalización");
    expect(await within(normalizacion).findByText("27/11/2026 17:10")).toBeTruthy();
    expect(normalizacion.textContent).toContain("7 h 5 min");
    expect(normalizacion.textContent).toContain("BP-2026-114");
    expect(normalizacion.textContent).toContain("27/11/2026 13:00");
  });

  it("REQ-SUC-029: el convenio de pasajeros con cada demanda y su reloj", async () => {
    abrir();
    await titulo();
    const convenio = region("Convenio de pasajeros");
    expect(await within(convenio).findByText("Convenio Retiro–Rufino")).toBeTruthy();
    expect(convenio.textContent).toContain("SOFSE");
    const demandas = within(convenio).getByRole("table", { name: "Demandas y reclamos" });
    expect(within(demandas).getByText("REC-2026-0042")).toBeTruthy();
    expect(within(demandas).getByText("En curso")).toBeTruthy();
    expect(within(demandas).getByText("29/11/2026 12:00")).toBeTruthy();
  });

  it("REQ-SUC-024: de los datos reservados muestra solo cuántos hay y nunca pide su contenido", async () => {
    const { pedidos } = abrir();
    await titulo();
    const reservados = region("Datos reservados");
    await waitFor(() => expect(within(reservados).queryByRole("status")).toBeNull());
    const cuenta = (t: string) => within(reservados).getByText(t).nextElementSibling?.textContent;
    expect(cuenta("Testigos")).toBe("2");
    expect(cuenta("Víctimas")).toBe("3");
    expect(cuenta("Personas con lesiones")).toBe("1");
    expect(cuenta("Pedidos de informe")).toBe("2");
    expect(cuenta("Descargos")).toBe("1");
    expect(reservados.textContent).toContain("Ley 25.326");
    expect(pedidos.every((p) => p.metodo === "GET")).toBe(true);
    expect(pedidos.map((p) => p.ruta).sort()).toEqual(
      [
        BASE,
        `${BASE}/avisos`,
        `${BASE}/convenio-de-pasajeros`,
        `${BASE}/normalizacion`,
        `${BASE}/pedidos-de-informe/cantidad`,
        `${BASE}/personas/cantidad`,
      ].sort(),
    );
  });

  it("se recorre con el teclado: los teléfonos y las tablas en el orden de la página", async () => {
    const usuario = userEvent.setup();
    abrir();
    await titulo();
    await screen.findByRole("table", { name: "Demandas y reclamos" });
    const orden: string[] = [];
    for (let i = 0; i < 4; i++) {
      await usuario.tab();
      const activo = document.activeElement as HTMLElement;
      orden.push(activo.getAttribute("aria-label") ?? activo.textContent ?? "");
    }
    expect(orden).toEqual([
      "Llamar a Comisaría 3.ª de Rosario (Policía): 0341 472-0000",
      "Llamar a Policía de la Provincia (Policía): 911",
      "Avisos enviados",
      "Demandas y reclamos",
    ]);
  });
});

describe("detalle del suceso: secciones vacías y con error", () => {
  it("REQ-SUC-005: sin normalización ni convenio, dice qué va a aparecer en cada una", async () => {
    abrir(
      responder({
        [`${BASE}/normalizacion`]: () => json({ title: "No encontrado" }, 404),
        [`${BASE}/convenio-de-pasajeros`]: () => json({ title: "No encontrado" }, 404),
        [`${BASE}/avisos`]: () => json({ sucesoId: "suc_1", avisos: [], enviados: [] }),
        [`${BASE}/personas/cantidad`]: () => json({ sucesoId: "suc_1", testigos: 0, victimas: 0, lesiones: 0 }),
      }),
    );
    await titulo();
    expect(
      await within(region("Normalización")).findByRole("heading", { level: 3, name: "Todavía no se normalizó" }),
    ).toBeTruthy();
    expect(region("Normalización").textContent).toContain("Inicio de los trabajos: 27/11/2026 13:00");
    expect(
      await within(region("Convenio de pasajeros")).findByRole("heading", { name: "Sin convenio de pasajeros" }),
    ).toBeTruthy();
    expect(await within(region("Avisos")).findByRole("heading", { name: "No hay avisos que derivar" })).toBeTruthy();
    await waitFor(() => expect(within(region("Datos reservados")).getByText("Testigos")).toBeTruthy());
    expect(within(region("Datos reservados")).getByText("Testigos").nextElementSibling?.textContent).toBe("0");
  });

  it("un suceso sin relojes ni datos faltantes lo dice", async () => {
    abrir(responder({ [BASE]: () => json(sucesoDeEjemplo()) }));
    await titulo();
    expect(within(region("Relojes")).getByRole("heading", { name: "Sin plazos para este suceso" })).toBeTruthy();
    expect(within(region("Datos del suceso")).queryByRole("list", { name: "Datos que faltan" })).toBeNull();
  });

  it("si una sección falla, las demás se ven y esa deja reintentar", async () => {
    const usuario = userEvent.setup();
    let intentos = 0;
    abrir(
      responder({
        [`${BASE}/avisos`]: () => {
          intentos++;
          return intentos === 1 ? json({ title: "Error" }, 500) : json(DERIVACION);
        },
        [`${BASE}/personas/cantidad`]: () => json({ title: "Prohibido" }, 403),
      }),
    );
    await titulo();
    const avisos = region("Avisos");
    const alerta = await within(avisos).findByRole("alert");
    expect(within(alerta).getByText("No pudimos traer los avisos")).toBeTruthy();
    const reservados = region("Datos reservados");
    const sinPermiso = await within(reservados).findByRole("alert");
    expect(sinPermiso.textContent).toContain("Tu rol no permite ver esta información.");
    expect(within(sinPermiso).queryByRole("button", { name: "Reintentar" })).toBeNull();
    expect(within(region("Relojes")).getAllByRole("group")).toHaveLength(3);
    await usuario.click(within(alerta).getByRole("button", { name: "Reintentar" }));
    expect(await within(avisos).findByRole("list", { name: "Avisos que deriva el suceso" })).toBeTruthy();
  });

  it("mientras carga una sección, la anuncia una sola vez", async () => {
    abrir(responder({ [`${BASE}/convenio-de-pasajeros`]: () => nunca() }));
    await titulo();
    expect(within(region("Convenio de pasajeros")).getByRole("status").textContent).toBe(
      "Cargando el convenio de pasajeros…",
    );
  });
});
