// @vitest-environment jsdom

import type { UsuarioWeb } from "@crm/ui";
import { cleanup, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { afterEach, describe, expect, it } from "vitest";
import DetalleDelSuceso from "./DetalleDelSuceso.tsx";
import type { DatosReservados } from "./datosReservados.ts";
import { sucesoDeEjemplo } from "./detalle.test-utils.ts";
import type {
  CantidadDePedidos,
  CantidadDePersonas,
  ConvenioDelSuceso,
  DerivacionDelSuceso,
  NormalizacionDelSuceso,
  SucesoDelDetalle,
} from "./detalle.ts";
import {
  conRutasQueFallan,
  json,
  montar,
  nunca,
  type Pedido,
  type Responder,
  refetchFallido,
  TODO,
} from "./pruebas.test-utils.tsx";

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

const abrir = (r: Responder = responder(), quien?: UsuarioWeb) =>
  montar((cliente) => <DetalleDelSuceso params={{ id: "suc_1" }} ahora={AHORA} cliente={cliente} />, r, TODO, quien);

const titulo = () => screen.findByRole("heading", { level: 1, name: "Suceso LB-2026-0007" });
const region = (nombre: string) => screen.getByRole("region", { name: nombre });

/** El detalle con un botón que cambia `params.id` sin desmontarlo, como hace el router al navegar entre sucesos. */
function Navegable({ cliente }: { cliente: Parameters<typeof DetalleDelSuceso>[0]["cliente"] }) {
  const [id, setId] = useState("suc_2");
  return (
    <>
      <button type="button" onClick={() => setId(id === "suc_1" ? "suc_2" : "suc_1")}>
        Cambiar de suceso
      </button>
      <DetalleDelSuceso params={{ id }} ahora={AHORA} cliente={cliente} />
    </>
  );
}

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
  it("REQ-SUC-012: el encabezado dice la investigación en palabras, al lado del estado y sin cambiarlo", async () => {
    abrir(responder({ [BASE]: () => json({ ...SUCESO, estado: "normalizado", investigacion: "en_curso" }) }));
    const encabezado = (await titulo()).closest("header") as HTMLElement;
    expect(within(encabezado).getByText("Normalizado")).toBeTruthy();
    expect(within(encabezado).getByText("Investigación en curso")).toBeTruthy();
  });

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

  it("REQ-SUC-006: el reloj del hecho relevante a validar dice «A validar» con la hora declarada, nunca cumplido ni vencido (Contrato 24.3.1)", async () => {
    // Como lo manda GET /sucesos/:id: cumplidoEn es el registro (en plazo o tarde) y aValidarEn la hora declarada.
    for (const cumplidoEn of ["2026-11-28T05:00:00.000Z", "2026-11-28T09:00:00.000Z"]) {
      const suceso = sucesoDeEjemplo({
        relojes: [
          reloj("hecho_relevante", "2026-11-27T06:00:00.000Z", "2026-11-28T06:00:00.000Z", {
            cumplidoEn,
            aValidarEn: "2026-11-27T20:00:00.000Z",
          }),
          reloj("expediente", "2026-11-27T13:05:00Z", "2026-12-04T13:05:00Z"),
        ],
      });
      abrir(responder({ [BASE]: () => json(suceso) }));
      await titulo();
      const relojes = region("Relojes");
      const grupo = within(relojes).getByRole("group", { name: "Informar el hecho relevante" });
      expect(grupo.textContent).toContain("A validar");
      expect(grupo.textContent).toContain("Contrato 24.3.1");
      expect(grupo.textContent).toContain("Envío declarado");
      expect(grupo.querySelector("time")?.getAttribute("dateTime")).toBe("2026-11-27T20:00:00.000Z");
      expect(grupo.textContent).toContain("27/11/2026 17:00");
      expect(grupo.textContent).toContain("a validar por otro usuario");
      expect(grupo.textContent).not.toMatch(/cumplido|vencid|restan/i);
      expect(grupo.querySelector(".reloj__cinta")).toBeNull();
      // El resumen del panel no lo cuenta como vencido.
      expect(within(relojes).queryByText(/vencido/)).toBeNull();
      // Ni al día: lo cuenta como a validar.
      expect(within(relojes).getByText(/1 a validar/)).toBeTruthy();
      expect(within(relojes).queryByText("Al día")).toBeNull();
      cleanup();
    }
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
      name: "Comisaría 3.ª de Rosario 0341 472-0000, llamar (Policía)",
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
      "Comisaría 3.ª de Rosario 0341 472-0000, llamar (Policía)",
      "Policía de la Provincia 911, llamar (Policía)",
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

describe("detalle del suceso: cada conteo de los datos reservados carga, falla y se reintenta solo", () => {
  const PERSONAS_RUTA = `${BASE}/personas/cantidad`;
  const PEDIDOS_RUTA = `${BASE}/pedidos-de-informe/cantidad`;
  const prohibido = () => json({ title: "Prohibido" }, 403);
  /** Falla la primera vez con un error que se puede reintentar; después responde bien. */
  const fallaUnaVez = (cuerpo: unknown) => {
    let intentos = 0;
    return () => {
      intentos++;
      return intentos === 1 ? json({ title: "Error" }, 500) : json(cuerpo);
    };
  };
  const reservados = () => region("Datos reservados");
  const cuenta = (t: string) => within(reservados()).getByText(t).nextElementSibling?.textContent;
  const alertaDe = async (titulo: string) => {
    const alertas = await within(reservados()).findAllByRole("alert");
    const alerta = alertas.find((a) => within(a).queryByText(titulo));
    if (!alerta) throw new Error(`No está la alerta «${titulo}»`);
    return alerta;
  };
  const vecesQueSePidio = (pedidos: Pedido[], ruta: string) => pedidos.filter((p) => p.ruta === ruta).length;

  it("un 403 en personas no tapa los pedidos de informe y no ofrece reintentar personas", async () => {
    abrir(responder({ [PERSONAS_RUTA]: prohibido }));
    await titulo();
    const alerta = await alertaDe("No pudimos contar las personas");
    expect(alerta.textContent).toContain("Tu rol no permite ver esta información.");
    expect(within(alerta).queryByRole("button", { name: "Reintentar" })).toBeNull();
    await waitFor(() => expect(cuenta("Pedidos de informe")).toBe("2"));
    expect(cuenta("Descargos")).toBe("1");
    expect(within(reservados()).getAllByRole("alert")).toHaveLength(1);
    expect(within(reservados()).queryByText("Testigos")).toBeNull();
  });

  it("un 403 en pedidos de informe no tapa las personas y no ofrece reintentar los pedidos", async () => {
    abrir(responder({ [PEDIDOS_RUTA]: prohibido }));
    await titulo();
    const alerta = await alertaDe("No pudimos contar los pedidos de informe");
    expect(alerta.textContent).toContain("Tu rol no permite ver esta información.");
    expect(within(alerta).queryByRole("button", { name: "Reintentar" })).toBeNull();
    await waitFor(() => expect(cuenta("Testigos")).toBe("2"));
    expect(cuenta("Víctimas")).toBe("3");
    expect(cuenta("Personas con lesiones")).toBe("1");
    expect(within(reservados()).getAllByRole("alert")).toHaveLength(1);
    expect(within(reservados()).queryByText("Descargos")).toBeNull();
  });

  it("si pedidos falla y se puede reintentar pero personas da 403, reintentar vuelve a pedir solo los pedidos", async () => {
    const usuario = userEvent.setup();
    const { pedidos } = abrir(responder({ [PERSONAS_RUTA]: prohibido, [PEDIDOS_RUTA]: fallaUnaVez(PEDIDOS) }));
    await titulo();
    const sinPermiso = await alertaDe("No pudimos contar las personas");
    expect(within(sinPermiso).queryByRole("button", { name: "Reintentar" })).toBeNull();
    const fallo = await alertaDe("No pudimos contar los pedidos de informe");
    expect(vecesQueSePidio(pedidos, PERSONAS_RUTA)).toBe(1);
    expect(vecesQueSePidio(pedidos, PEDIDOS_RUTA)).toBe(1);
    await usuario.click(within(fallo).getByRole("button", { name: "Reintentar" }));
    await waitFor(() => expect(cuenta("Pedidos de informe")).toBe("2"));
    expect(cuenta("Descargos")).toBe("1");
    expect(vecesQueSePidio(pedidos, PEDIDOS_RUTA)).toBe(2);
    expect(vecesQueSePidio(pedidos, PERSONAS_RUTA)).toBe(1);
    expect((await alertaDe("No pudimos contar las personas")).textContent).toContain(
      "Tu rol no permite ver esta información.",
    );
  });

  it("si personas falla y se puede reintentar pero pedidos da 403, reintentar vuelve a pedir solo las personas", async () => {
    const usuario = userEvent.setup();
    const { pedidos } = abrir(responder({ [PEDIDOS_RUTA]: prohibido, [PERSONAS_RUTA]: fallaUnaVez(PERSONAS) }));
    await titulo();
    const sinPermiso = await alertaDe("No pudimos contar los pedidos de informe");
    expect(within(sinPermiso).queryByRole("button", { name: "Reintentar" })).toBeNull();
    const fallo = await alertaDe("No pudimos contar las personas");
    await usuario.click(within(fallo).getByRole("button", { name: "Reintentar" }));
    await waitFor(() => expect(cuenta("Testigos")).toBe("2"));
    expect(cuenta("Víctimas")).toBe("3");
    expect(cuenta("Personas con lesiones")).toBe("1");
    expect(vecesQueSePidio(pedidos, PERSONAS_RUTA)).toBe(2);
    expect(vecesQueSePidio(pedidos, PEDIDOS_RUTA)).toBe(1);
    expect(await alertaDe("No pudimos contar los pedidos de informe")).toBeTruthy();
  });

  it("mientras una parte carga, la otra ya muestra sus conteos", async () => {
    abrir(responder({ [PEDIDOS_RUTA]: () => nunca() }));
    await titulo();
    await waitFor(() => expect(cuenta("Testigos")).toBe("2"));
    expect(within(reservados()).getByRole("status").textContent).toBe("Contando los pedidos de informe…");
  });
});

describe("detalle del suceso: teléfonos de los avisos (WCAG 2.5.3)", () => {
  it("el nombre accesible de cada enlace de teléfono empieza por su texto visible", async () => {
    abrir();
    await titulo();
    const avisos = region("Avisos");
    await within(avisos).findByRole("list", { name: "Avisos que deriva el suceso" });
    const enlaces = within(avisos).getAllByRole("link");
    expect(enlaces.length).toBeGreaterThan(0);
    for (const enlace of enlaces) {
      const visible = (enlace.textContent ?? "").replace(/\s+/g, " ").trim();
      const nombre = enlace.getAttribute("aria-label") ?? visible;
      expect(nombre.startsWith(visible)).toBe(true);
    }
    const comisaria = within(avisos).getByRole("link", { name: /Comisaría 3\.ª de Rosario 0341 472-0000/ });
    expect(comisaria.getAttribute("href")).toBe("tel:03414720000");
  });
});

describe("detalle del suceso: lectura de los datos reservados", () => {
  const LECTURA = `${BASE}/datos-reservados/lecturas`;
  const CON_ROL: UsuarioWeb = {
    id: "u-res",
    nombre: "Seguridad Operacional",
    empresa: "concesionaria",
    roles: ["concesionario", "datos_reservados"],
  };
  const CNRT: UsuarioWeb = { id: "u-cnrt", nombre: "CNRT", empresa: "cnrt", roles: ["cnrt"] };
  const MOTIVO = "Pedido de la Junta de Seguridad en el Transporte";
  const LEIDOS: DatosReservados = {
    sucesoId: "suc_1",
    personas: [
      {
        id: "per_1",
        rol: "testigo",
        nombre: "María Testigo",
        documento: "DNI 30111222",
        legajo: null,
        domicilio: "Mitre 123",
        contacto: "341 555-0101",
        lesiones: null,
        registradaEn: "2026-11-27T14:00:00.000Z",
      },
      {
        id: "per_2",
        rol: "victima",
        nombre: "Jorge Herido",
        documento: null,
        legajo: null,
        domicilio: null,
        contacto: null,
        lesiones: "Fractura de tibia",
        registradaEn: "2026-11-27T14:05:00.000Z",
      },
    ],
    documentos: [
      {
        id: "doc_1",
        tipo: "denuncia",
        nombre: "Denuncia policial o exposición civil",
        formulario: "Denuncia",
        versiones: [
          {
            numero: 1,
            contenido: { numero: "D-4455/27" },
            huella: "a".repeat(64),
            motivo: null,
            registradaEn: "2026-11-27T15:00:00.000Z",
          },
          {
            numero: 2,
            contenido: { comisaria: "Comisaría 5ta", numero: "D-4456/27" },
            huella: "b".repeat(64),
            motivo: "Número mal transcripto",
            registradaEn: "2026-11-27T16:00:00.000Z",
          },
        ],
      },
    ],
    pedidosDeInforme: [
      {
        id: "pin_1",
        notificadoEn: "2026-11-27T18:00:00.000Z",
        agente: { nombre: "Ramón Quiroga", legajo: "LEG-77123" },
        contenido: { preguntas: "Describa la maniobra previa" },
        huella: "c".repeat(64),
        descargo: {
          id: "des_1",
          firmadoEn: "2026-11-28T11:00:00.000Z",
          recibidoEn: "2026-11-28T11:30:00.000Z",
          contenido: { respuesta: "Frené al ver la señal en peligro" },
          huella: "d".repeat(64),
        },
      },
      {
        id: "pin_2",
        notificadoEn: "2026-11-27T19:00:00.000Z",
        agente: { nombre: null, legajo: "LEG-2" },
        contenido: { preguntas: "Indique la velocidad" },
        huella: "e".repeat(64),
        descargo: null,
      },
    ],
  };
  const conLectura = (respuesta: () => Response = () => json(LEIDOS)) => responder({ [LECTURA]: respuesta });
  const boton = () => within(region("Datos reservados")).queryByRole("button", { name: "Ver datos reservados" });

  async function leerConMotivo(motivo = MOTIVO) {
    const usuario = userEvent.setup();
    await titulo();
    const ver = await within(region("Datos reservados")).findByRole("button", { name: "Ver datos reservados" });
    await usuario.click(ver);
    const campo = within(region("Datos reservados")).getByRole("textbox", { name: "Motivo de la consulta" });
    expect(document.activeElement).toBe(campo);
    if (motivo) await usuario.type(campo, motivo);
    await usuario.click(within(region("Datos reservados")).getByRole("button", { name: "Ver los datos" }));
    return usuario;
  }

  it("REQ-SUC-024: sin el rol de datos reservados no ofrece verlos, ni al concesionario ni a la CNRT", async () => {
    for (const quien of [undefined, CNRT]) {
      const { pedidos } = abrir(conLectura(), quien);
      await titulo();
      await waitFor(() => expect(within(region("Datos reservados")).queryByRole("status")).toBeNull());
      expect(boton()).toBeNull();
      expect(pedidos.some((p) => p.ruta === LECTURA)).toBe(false);
      cleanup();
    }
  });

  it("REQ-SUC-024: con el rol, pide el motivo y muestra testigos, víctimas, lesiones y la denuncia sin guardarlos en la caché", async () => {
    const { pedidos, consultas } = abrir(conLectura(), CON_ROL);
    const usuario = await leerConMotivo(`  ${MOTIVO}`);
    const reservados = region("Datos reservados");
    expect(await within(reservados).findByRole("heading", { name: "Personas" })).toBeTruthy();
    expect(pedidos.filter((p) => p.ruta === LECTURA)).toEqual([
      { metodo: "POST", ruta: LECTURA, cuerpo: { motivo: MOTIVO } },
    ]);
    const personas = within(reservados).getByRole("list", { name: "Personas del suceso" });
    expect(within(personas).getByRole("heading", { name: "Testigo: María Testigo" })).toBeTruthy();
    expect(personas.textContent).toContain("DNI 30111222");
    expect(personas.textContent).toContain("Mitre 123");
    expect(within(personas).getByRole("heading", { name: "Víctima: Jorge Herido" })).toBeTruthy();
    expect(personas.textContent).toContain("Fractura de tibia");
    const documentos = within(reservados).getByRole("list", { name: "Documentos reservados" });
    // La versión vigente, con el motivo de la corrección.
    expect(documentos.textContent).toContain("D-4456/27");
    expect(documentos.textContent).not.toContain("D-4455/27");
    expect(documentos.textContent).toContain("Versión 2 de 2: Número mal transcripto");

    // Nada de lo leído queda en la caché de TanStack Query.
    const enCache = JSON.stringify([
      consultas
        .getQueryCache()
        .getAll()
        .map((q) => [q.queryKey, q.state.data]),
      consultas
        .getMutationCache()
        .getAll()
        .map((m) => m.state.data),
    ]);
    expect(enCache).not.toContain("María Testigo");
    expect(enCache).not.toContain("datos-reservados");

    await usuario.click(within(reservados).getByRole("button", { name: "Ocultar datos reservados" }));
    expect(reservados.textContent).not.toContain("María Testigo");
    expect(within(reservados).getByRole("button", { name: "Ver datos reservados" })).toBeTruthy();
  });

  it("REQ-SUC-007: con el rol, muestra cada pedido de informe con el agente y lo pedido, y su descargo", async () => {
    abrir(conLectura(), CON_ROL);
    await leerConMotivo();
    const pedidos = await within(region("Datos reservados")).findByRole("list", { name: "Pedidos de informe" });
    const [primero, segundo] = within(pedidos).getAllByRole("listitem");
    expect(
      within(primero as HTMLElement).getByRole("heading", { name: "Ramón Quiroga, legajo LEG-77123" }),
    ).toBeTruthy();
    expect(primero?.textContent).toContain("Describa la maniobra previa");
    expect(primero?.textContent).toContain("Frené al ver la señal en peligro");
    expect(primero?.textContent).toContain("28/11/2026 08:30");
    expect(within(segundo as HTMLElement).getByRole("heading", { name: "legajo LEG-2" })).toBeTruthy();
    expect(segundo?.textContent).toContain("Todavía sin descargo");
  });

  it("REQ-SUC-024: sin motivo no pide nada y dice qué falta", async () => {
    const { pedidos } = abrir(conLectura(), CON_ROL);
    await leerConMotivo("");
    const campo = within(region("Datos reservados")).getByRole("textbox", { name: "Motivo de la consulta" });
    expect(campo.getAttribute("aria-invalid")).toBe("true");
    expect(region("Datos reservados").textContent).toContain("Escribí para qué necesitás verlos");
    expect(pedidos.some((p) => p.ruta === LECTURA)).toBe(false);
  });

  it("si la API rechaza la lectura, lo dice y no muestra nada", async () => {
    abrir(
      conLectura(() => json({ title: "Prohibido", status: 403 }, 403)),
      CON_ROL,
    );
    await leerConMotivo();
    const alerta = await within(region("Datos reservados")).findByRole("alert");
    expect(alerta.textContent).toContain("Tu usuario no tiene el rol de datos reservados");
    expect(within(region("Datos reservados")).queryByRole("heading", { name: "Personas" })).toBeNull();
  });

  describe("al pasar a otro suceso sin salir de la página", () => {
    // El router no vuelve a montar la página cuando cambia `$id`: si el otro suceso ya está en la caché, el detalle
    // sigue montado y solo cambian los parámetros. Lo leído de un suceso no puede quedar bajo el encabezado de otro.
    const OTRO = "/api/sucesos/suc_2";
    const SUCESO_2 = sucesoDeEjemplo({ id: "suc_2", numero: "LB-2026-0008" });
    /** Responde los dos sucesos: el 2 con su propio encabezado y las mismas secciones que el 1. */
    const dosSucesos = (lectura: () => Response | Promise<Response> = () => json(LEIDOS)): Responder => {
      const delPrimero = responder({ [LECTURA]: lectura });
      return (pedido) => {
        if (pedido.ruta === OTRO) return json(SUCESO_2);
        if (!pedido.ruta.startsWith(`${OTRO}/`)) return delPrimero(pedido);
        return delPrimero({ ...pedido, ruta: BASE + pedido.ruta.slice(OTRO.length) });
      };
    };

    const abrirNavegable = (r: Responder) => montar((cliente) => <Navegable cliente={cliente} />, r, TODO, CON_ROL);
    const cambiar = (usuario: ReturnType<typeof userEvent.setup>) =>
      usuario.click(screen.getByRole("button", { name: "Cambiar de suceso" }));

    it("REQ-SUC-024: lo leído de un suceso se va al pasar a otro que ya estaba en la caché y vuelve el botón", async () => {
      abrirNavegable(dosSucesos());
      const usuario = userEvent.setup();
      // Primero el suceso 2, para que quede en la caché; después el 1, donde se leen los datos reservados.
      await screen.findByRole("heading", { level: 1, name: "Suceso LB-2026-0008" });
      await cambiar(usuario);
      await leerConMotivo();
      expect(await within(region("Datos reservados")).findByRole("heading", { name: "Personas" })).toBeTruthy();
      expect(region("Datos reservados").textContent).toContain("María Testigo");

      await cambiar(usuario);
      expect(screen.getByRole("heading", { level: 1, name: "Suceso LB-2026-0008" })).toBeTruthy();
      const reservados = region("Datos reservados");
      expect(reservados.textContent).not.toContain("María Testigo");
      expect(reservados.textContent).not.toContain("Datos reservados leídos");
      expect(await within(reservados).findByRole("button", { name: "Ver datos reservados" })).toBeTruthy();
    });

    it("REQ-SUC-024: si la lectura llega después de pasar a otro suceso, no se muestra bajo ese suceso", async () => {
      let entregar: (r: Response) => void = () => {};
      const tardia = new Promise<Response>((resolver) => {
        entregar = resolver;
      });
      abrirNavegable(dosSucesos(() => tardia));
      const usuario = userEvent.setup();
      await screen.findByRole("heading", { level: 1, name: "Suceso LB-2026-0008" });
      await cambiar(usuario);
      await leerConMotivo();

      await cambiar(usuario);
      expect(screen.getByRole("heading", { level: 1, name: "Suceso LB-2026-0008" })).toBeTruthy();
      entregar(json(LEIDOS));
      const reservados = region("Datos reservados");
      expect(await within(reservados).findByRole("button", { name: "Ver datos reservados" })).toBeTruthy();
      await new Promise((r) => setTimeout(r, 20));
      expect(reservados.textContent).not.toContain("María Testigo");
      expect(reservados.textContent).not.toContain("Datos reservados leídos");
    });

    // T1-244: el resto del estado de la lectura (el motivo escrito, la falta de motivo y el error de una lectura
    // rechazada) tampoco pasa al otro suceso. Cada uno falla si se saca la `key={ruta}` del detalle.
    const campoDelMotivo = () =>
      within(region("Datos reservados")).queryByRole("textbox", { name: "Motivo de la consulta" });

    /** Abre el suceso 1 (con el 2 ya en la caché) y deja abierto el campo del motivo. */
    async function abrirElMotivoDelPrimero(r: Responder) {
      abrirNavegable(r);
      const usuario = userEvent.setup();
      await screen.findByRole("heading", { level: 1, name: "Suceso LB-2026-0008" });
      await cambiar(usuario);
      await titulo();
      await usuario.click(
        await within(region("Datos reservados")).findByRole("button", { name: "Ver datos reservados" }),
      );
      return usuario;
    }

    it("REQ-SUC-024: el motivo escrito sin enviar no pasa al otro suceso: vuelve el botón y el campo se abre vacío", async () => {
      const usuario = await abrirElMotivoDelPrimero(dosSucesos());
      const campo = campoDelMotivo();
      if (!campo) throw new Error("Falta el campo del motivo");
      await usuario.type(campo, MOTIVO);
      expect((campo as HTMLTextAreaElement).value).toBe(MOTIVO);

      await cambiar(usuario);
      expect(screen.getByRole("heading", { level: 1, name: "Suceso LB-2026-0008" })).toBeTruthy();
      const reservados = region("Datos reservados");
      expect(await within(reservados).findByRole("button", { name: "Ver datos reservados" })).toBeTruthy();
      expect(campoDelMotivo()).toBeNull();
      expect(reservados.textContent).not.toContain(MOTIVO);

      await usuario.click(within(reservados).getByRole("button", { name: "Ver datos reservados" }));
      expect((campoDelMotivo() as HTMLTextAreaElement | null)?.value).toBe("");
    });

    it("REQ-SUC-024: la falta de motivo de un suceso no deja inválido el campo del otro", async () => {
      const usuario = await abrirElMotivoDelPrimero(dosSucesos());
      await usuario.click(within(region("Datos reservados")).getByRole("button", { name: "Ver los datos" }));
      expect(campoDelMotivo()?.getAttribute("aria-invalid")).toBe("true");
      expect(region("Datos reservados").textContent).toContain("Escribí para qué necesitás verlos");

      await cambiar(usuario);
      expect(screen.getByRole("heading", { level: 1, name: "Suceso LB-2026-0008" })).toBeTruthy();
      const reservados = region("Datos reservados");
      await usuario.click(await within(reservados).findByRole("button", { name: "Ver datos reservados" }));
      const campo = campoDelMotivo();
      expect(campo).not.toBeNull();
      expect(campo?.getAttribute("aria-invalid")).not.toBe("true");
      expect(reservados.textContent).not.toContain("Escribí para qué necesitás verlos");
    });

    it("REQ-SUC-024: la alerta de una lectura rechazada no aparece bajo el otro suceso", async () => {
      const usuario = await abrirElMotivoDelPrimero(dosSucesos(() => json({ title: "Prohibido", status: 403 }, 403)));
      const campo = campoDelMotivo();
      if (!campo) throw new Error("Falta el campo del motivo");
      await usuario.type(campo, MOTIVO);
      await usuario.click(within(region("Datos reservados")).getByRole("button", { name: "Ver los datos" }));
      const alerta = await within(region("Datos reservados")).findByRole("alert");
      expect(alerta.textContent).toContain("No pudimos traer los datos reservados");

      await cambiar(usuario);
      expect(screen.getByRole("heading", { level: 1, name: "Suceso LB-2026-0008" })).toBeTruthy();
      const reservados = region("Datos reservados");
      expect(await within(reservados).findByRole("button", { name: "Ver datos reservados" })).toBeTruthy();
      expect(within(reservados).queryByRole("alert")).toBeNull();
      expect(reservados.textContent).not.toContain("No pudimos traer los datos reservados");
      // Tampoco al volver a abrir el campo: la alerta vive dentro del formulario del motivo.
      await usuario.click(within(reservados).getByRole("button", { name: "Ver datos reservados" }));
      expect(campoDelMotivo()).not.toBeNull();
      expect(within(reservados).queryByRole("alert")).toBeNull();
      expect(reservados.textContent).not.toContain("No pudimos traer los datos reservados");
    });
  });
});

describe("detalle del suceso: enlace al expediente (T1-159)", () => {
  it("REQ-SUC-008: el detalle enlaza al expediente del suceso con un texto que dice a dónde lleva", async () => {
    abrir();
    await titulo();
    const enlace = within(region("Expediente")).getByRole("link", { name: "Ver el expediente" });
    expect(enlace.tagName).toBe("A");
    expect(enlace.getAttribute("href")).toBe("/modulos/sucesos/suc_1/expediente");
  });
});

describe("detalle del suceso: un refetch fallido no desmonta lo que se ve (T1-341)", () => {
  it("REQ-SUC-001: con el detalle a la vista, si falla volver a pedir el suceso, sigue el detalle y el foco", async () => {
    const red = conRutasQueFallan(responder());
    const { consultas } = abrir(red.responder);
    const encabezado = await titulo();
    const avisos = region("Avisos");
    const telefono = await within(avisos).findByRole("link", {
      name: "Comisaría 3.ª de Rosario 0341 472-0000, llamar (Policía)",
    });
    telefono.focus();
    red.romper(BASE);
    await refetchFallido(consultas, ["sucesos", "suc_1"]);
    expect(screen.queryByText("No pudimos traer el suceso")).toBeNull();
    expect(screen.getByRole("heading", { level: 1, name: "Suceso LB-2026-0007" })).toBe(encabezado);
    expect(document.activeElement).toBe(telefono);
  });

  it("REQ-SUC-003: con los avisos a la vista, si falla volver a pedirlos, la sección los sigue mostrando con el foco", async () => {
    const red = conRutasQueFallan(responder());
    const { consultas } = abrir(red.responder);
    await titulo();
    const avisos = region("Avisos");
    const lista = await within(avisos).findByRole("list", { name: "Avisos que deriva el suceso" });
    const telefono = within(lista).getByRole("link", {
      name: "Comisaría 3.ª de Rosario 0341 472-0000, llamar (Policía)",
    });
    telefono.focus();
    red.romper(`${BASE}/avisos`);
    await refetchFallido(consultas, ["sucesos", BASE, "avisos"]);
    expect(within(avisos).queryByText("No pudimos traer los avisos")).toBeNull();
    expect(within(avisos).getByRole("list", { name: "Avisos que deriva el suceso" })).toBe(lista);
    expect(document.activeElement).toBe(telefono);
  });
});
