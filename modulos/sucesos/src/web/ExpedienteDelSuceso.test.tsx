// @vitest-environment jsdom
import { cleanup, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it } from "vitest";
import { sucesoDeEjemplo } from "./detalle.test-utils.ts";
import ExpedienteDelSuceso from "./ExpedienteDelSuceso.tsx";
import { clasesDe, reglasDe } from "./estilos.test-utils.ts";
import type {
  DanoDelSuceso,
  DocumentoConVersiones,
  DocumentoDelExpediente,
  EvidenciasDelSuceso,
  ExpedienteLeido as Expediente,
  InformeDeInvestigacion,
  MedidasDelSuceso,
  PedidosDelSuceso,
  VerificacionDelExpediente,
} from "./expediente.ts";
import {
  conRutasQueFallan,
  json,
  montar,
  nunca,
  type Pedido,
  type Responder,
  refetchFallido,
} from "./pruebas.test-utils.tsx";

/** 09:00 del 28/11 en la hora oficial. */
const AHORA = new Date("2026-11-28T12:00:00Z");
const BASE = "/api/sucesos/suc_1";
const HUELLA = "9f86d081884c7d659a2feaa0c55ad015a3bf4f1b2b0b822cd15d6c15b0f00a08";

const SUCESO = sucesoDeEjemplo({
  relojes: [
    {
      clave: "expediente",
      tipo: "expediente",
      inicio: "2026-11-27T13:05:00Z",
      vence: "2026-12-04T02:59:59Z",
      cumplidoEn: null,
      descartadoEn: null,
    },
  ],
});

const firma = (id: string, firmante: string) => ({
  id,
  firmante,
  firmadoPor: "u-1",
  firmadoEn: "2026-11-27T20:00:00Z",
});

const documento = (cambios: Partial<DocumentoDelExpediente>): DocumentoDelExpediente => ({
  id: "doc_1",
  sucesoId: "suc_1",
  tipo: "informe_descarrilamiento",
  nombre: "Informe sectorial de descarrilamiento",
  formulario: "SO-PE-001/02",
  reservado: false,
  versionId: "ver_2",
  version: 1,
  contenido: { hechos: "Descarriló el vagón 4" },
  huella: HUELLA,
  motivo: null,
  firmas: [],
  registradoPor: "u-1",
  registradoEn: "2026-11-27T18:00:00Z",
  ...cambios,
});

const INFORME_02 = documento({
  version: 2,
  motivo: "Corrige el km del descarrilamiento",
  firmas: [
    firma("fir_1", "jefe_via_y_obras"),
    firma("fir_2", "jefe_transporte"),
    firma("fir_3", "jefe_mecanica"),
    firma("fir_4", "jefe_up"),
  ],
});
const ACTA = documento({
  id: "doc_2",
  tipo: "acta_conjunta",
  nombre: "Acta conjunta con el operador",
  formulario: "SO-001 IV.4.5",
  firmas: [firma("fir_5", "concesionario")],
});
const DENUNCIA = documento({
  id: "doc_3",
  tipo: "denuncia",
  nombre: "Denuncia policial",
  formulario: "Denuncia",
  reservado: true,
  contenido: null,
  huella: null,
});

const EXPEDIENTE: Expediente = {
  id: "exp_1",
  sucesoId: "suc_1",
  numero: "LB-2026-0007",
  conOperador: true,
  conDanos: true,
  pasoANivel: null,
  empresaOperadora: "sofse",
  version: 3,
  presentadoEn: null,
  presentadoPor: null,
  reloj: { inicio: "2026-11-27T13:05:00Z", vence: "2026-12-04T02:59:59Z", cumplidoEn: null },
  completo: false,
  requisitos: [
    {
      tipo: "informe_descarrilamiento",
      nombre: "Informe sectorial de descarrilamiento",
      formulario: "SO-PE-001/02",
      norma: "SO-PE-001 V.1.6 a V.1.10",
      motivo: "Descarrilamiento",
      firmas: ["jefe_via_y_obras", "jefe_transporte", "jefe_mecanica", "jefe_up"],
    },
    {
      tipo: "planilla_recursos",
      nombre: "Planilla de utilización de recursos",
      formulario: "SO-PE-001/04",
      norma: "SO-PE-001 V.1.10",
      motivo: "Hubo daños",
      firmas: ["jefe_up"],
    },
    {
      tipo: "acta_conjunta",
      nombre: "Acta conjunta con el operador",
      formulario: "SO-001 IV.4.5",
      norma: "SO-001 IV.4.5; SO-PE-001 V.5",
      motivo: "Tren de un operador",
      firmas: ["concesionario", "operador"],
    },
  ],
  faltantes: [
    {
      tipo: "planilla_recursos",
      nombre: "Planilla de utilización de recursos",
      formulario: "SO-PE-001/04",
      motivo: "falta",
      documentoId: null,
      firmas: [],
      campos: [],
      detalle: "Falta Planilla de utilización de recursos (SO-PE-001/04): hubo daños",
    },
    {
      tipo: "acta_conjunta",
      nombre: "Acta conjunta con el operador",
      formulario: "SO-001 IV.4.5",
      motivo: "incompleto",
      documentoId: "doc_2",
      firmas: ["operador"],
      campos: [],
      detalle: "Al acta conjunta le falta la firma del responsable del operador ferroviario",
    },
  ],
  documentos: [INFORME_02, ACTA, DENUNCIA],
  conservarHasta: "2056-06-30",
  registradoPor: "u-1",
  registradoEn: "2026-11-27T17:00:00Z",
  actualizadoEn: "2026-11-27T20:00:00Z",
};

const VERSIONES: DocumentoConVersiones = {
  ...INFORME_02,
  versiones: [
    {
      id: "ver_1",
      numero: 1,
      contenido: { hechos: "Descarriló" },
      huella: "1111111111111111aaaa",
      motivo: null,
      firmas: [firma("fir_0", "jefe_up")],
      registradoPor: "u-1",
      registradoEn: "2026-11-27T18:00:00Z",
    },
    {
      id: "ver_2",
      numero: 2,
      contenido: INFORME_02.contenido,
      huella: HUELLA,
      motivo: "Corrige el km del descarrilamiento",
      firmas: INFORME_02.firmas,
      registradoPor: "u-1",
      registradoEn: "2026-11-27T19:00:00Z",
    },
  ],
};

const EVIDENCIAS: EvidenciasDelSuceso = {
  sucesoId: "suc_1",
  evidencias: [
    {
      id: "evi_1",
      sucesoId: "suc_1",
      clave: "sucesos/suc_1/evi_1.jpg",
      version: "v1",
      huella: HUELLA,
      tipo: "image/jpeg",
      tamano: 340 * 1024,
      nombreDeArchivo: "vagon-4.jpg",
      descripcion: "El vagón 4 fuera de la vía",
      autor: "dispositivo:camara-12",
      capturadaEn: "2026-11-27T14:00:00Z",
      origenDeCaptura: "dispositivo",
      cargadaPor: "u-1",
      cargadaEn: "2026-11-27T15:00:00Z",
    },
  ],
};

const verificacion = (cambios: Partial<VerificacionDelExpediente> = {}): VerificacionDelExpediente => ({
  sucesoId: "suc_1",
  verificadaEn: "2026-11-28T12:00:00Z",
  integro: true,
  evidencias: [{ id: "evi_1", huella: HUELLA, estado: "integra" }],
  documentos: [
    { documentoId: "doc_1", tipo: "informe_descarrilamiento", version: 1, estado: "integra" },
    { documentoId: "doc_1", tipo: "informe_descarrilamiento", version: 2, estado: "integra" },
    { documentoId: "doc_2", tipo: "acta_conjunta", version: 1, estado: "integra" },
    { documentoId: "doc_3", tipo: "denuncia", version: 1, estado: "integra" },
  ],
  ...cambios,
});

const PEDIDOS: PedidosDelSuceso = {
  sucesoId: "suc_1",
  pedidos: [
    {
      id: "pin_1",
      notificadoEn: "2026-11-27T16:00:00Z",
      vence: "2026-11-29T16:00:00Z",
      descargo: null,
      estado: "en_curso",
    },
    {
      id: "pin_2",
      notificadoEn: "2026-11-27T16:00:00Z",
      vence: "2026-11-29T16:00:00Z",
      descargo: { id: "des_1", recibidoEn: "2026-11-28T10:00:00Z" },
      estado: "cumplido",
    },
  ],
};

const INFORME: InformeDeInvestigacion = {
  id: "inv_1",
  causas: ["Riel fisurado en el km 12,400", "Exceso de velocidad"],
  conclusiones: "Falla de mantenimiento de vía",
  fundamentoSinMedidas: null,
  cronograma: [{ id: "med_1", descripcion: "Reemplazar el riel", responsable: "Vía y Obras", vence: "2026-12-15" }],
  firmado: false,
  firmadoPor: null,
  firmadoEn: null,
  huella: null,
  version: 2,
};

const MEDIDAS: MedidasDelSuceso = {
  sucesoId: "suc_1",
  medidas: [
    {
      id: "med_1",
      origen: "investigacion",
      autoridad: null,
      descripcion: "Reemplazar el riel",
      responsable: "Vía y Obras",
      vence: "2026-11-20",
      estado: "pendiente",
      vencida: true,
      cumplidaEn: null,
      verificadaEn: null,
      evaluacionDeEficacia: null,
      evidencias: [],
    },
    {
      id: "med_2",
      origen: "cnrt",
      autoridad: "Nota CNRT 123/26",
      descripcion: "Capacitar a los conductores",
      responsable: "Transporte",
      vence: "2027-01-10",
      estado: "verificada",
      vencida: false,
      cumplidaEn: "2026-11-28T10:00:00Z",
      verificadaEn: "2026-11-28T11:00:00Z",
      evaluacionDeEficacia: "Eficaz",
      evidencias: [],
    },
  ],
};

const DANO: DanoDelSuceso = {
  id: "dan_1",
  descripcion: "Un camión rompió la barrera del paso a nivel",
  bienes: [{ id: "bie_1", tipo: "paso_a_nivel", descripcion: "Barrera", ramal: "c3", km: 12.4 }],
  costos: [],
  totales: {
    porArea: [
      { area: "infraestructura", total: "1234567.50" },
      { area: "personal", total: "80000.00" },
    ],
    total: "1314567.50",
  },
  planilla: { firmada: false, inicio: null, fin: null, firmadoPor: null, firmadoEn: null, huella: null },
  reconstruccion: { estado: "en_curso", iniciadaEn: "2026-11-28T10:00:00Z", cerradaEn: null },
};

type Respuestas = Partial<Record<string, () => Response | Promise<Response>>>;
const VERIFICACION = `${BASE}/expediente/verificacion`;

/** Responde cada ruta del expediente con lo de arriba, salvo lo que cambie el test. */
const responder =
  (cambios: Respuestas = {}): Responder =>
  (pedido: Pedido) => {
    const rutas: Respuestas = {
      [BASE]: () => json(SUCESO),
      [`${BASE}/expediente`]: () => json(EXPEDIENTE),
      [`${BASE}/evidencias`]: () => json(EVIDENCIAS),
      [`${BASE}/pedidos-de-informe`]: () => json(PEDIDOS),
      [`${BASE}/investigacion`]: () => json(INFORME),
      [`${BASE}/medidas`]: () => json(MEDIDAS),
      [`${BASE}/dano`]: () => json(DANO),
      "/api/sucesos/documentos/doc_1": () => json(VERSIONES),
      [VERIFICACION]: () => json(verificacion()),
      ...cambios,
    };
    const respuesta = rutas[pedido.ruta];
    return respuesta ? respuesta() : json({ title: "Ruta no esperada" }, 500);
  };

const abrir = (r: Responder = responder()) =>
  montar((cliente) => <ExpedienteDelSuceso params={{ id: "suc_1" }} ahora={AHORA} cliente={cliente} />, r);

const titulo = () => screen.findByRole("heading", { level: 1, name: "Expediente LB-2026-0007" });
const region = (nombre: string) => screen.getByRole("region", { name: nombre });
const noEncontrado = () => json({ title: "No encontrado" }, 404);

afterEach(cleanup);

describe("expediente del suceso: estados de la página", () => {
  it("mientras llega el suceso, lo dice sin mostrar secciones a medias", () => {
    abrir(() => nunca());
    expect(screen.getByRole("heading", { level: 1, name: "Expediente del suceso" })).toBeTruthy();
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
    abrir(responder({ [BASE]: noEncontrado }));
    const alerta = await screen.findByRole("alert");
    expect(within(alerta).getByText("No encontramos el suceso")).toBeTruthy();
    expect(alerta.textContent).toContain("tu alcance");
    expect(within(alerta).queryByRole("button")).toBeNull();
  });
});

describe("expediente del suceso: presentación y documentos", () => {
  it("REQ-SUC-008: dice que no se puede presentar, con el reloj de 5 días hábiles y cada faltante que lo bloquea", async () => {
    abrir();
    const h1 = await titulo();
    expect(document.title).toBe("Expediente LB-2026-0007 · CRM ferroviario");
    const encabezado = h1.closest("header") as HTMLElement;
    expect(encabezado.textContent).toContain("Belgrano · ramal c3 · km 12,400");
    expect(within(encabezado).getByRole("link", { name: "Volver al suceso" }).getAttribute("href")).toBe(
      "/modulos/sucesos/suc_1",
    );

    const presentacion = region("Presentación");
    expect(await within(presentacion).findByText("Faltan 2 documentos o firmas")).toBeTruthy();
    expect(presentacion.textContent).toContain("No se puede presentar");
    const reloj = within(presentacion).getByRole("group", { name: "Presentar el expediente" });
    expect(reloj.textContent).toContain("Técnico 8.3.2 y 8.3.3");
    expect(reloj.textContent).toContain("Vence el 03/12/2026 23:59");
    const faltantes = within(presentacion).getByRole("list", { name: "Faltantes que bloquean la presentación" });
    const items = within(faltantes).getAllByRole("listitem");
    expect(items).toHaveLength(2);
    expect(items[0]?.textContent).toContain("Planilla de utilización de recursos");
    expect(items[0]?.textContent).toContain("no se cargó");
    expect(items[1]?.textContent).toContain("Al acta conjunta le falta la firma del responsable del operador");
  });

  it("REQ-SUC-011: cada documento muestra sus firmas y las que le faltan; el acta conjunta espera al operador", async () => {
    abrir();
    await titulo();
    const lista = await within(region("Documentos")).findByRole("list", { name: "Documentos del expediente" });
    const [informe, acta, denuncia] = within(lista).getAllByRole("listitem") as [HTMLElement, HTMLElement, HTMLElement];
    expect(informe.textContent).toContain("SO-PE-001/02");
    expect(informe.textContent).toContain("Versión 2");
    expect(informe.textContent).toContain("Jefe de Vía y Obras (27/11/2026 17:00)");
    expect(informe.textContent).toContain("Corregido: Corrige el km del descarrilamiento");
    expect(informe.textContent).toContain("9f86d081884c…");
    expect(informe.textContent).not.toContain("Falta la firma");
    expect(acta.textContent).toContain("Responsable del concesionario");
    expect(acta.textContent).toContain("Falta la firma de Responsable del operador ferroviario.");
    expect(denuncia.textContent).toContain("Reservado (Ley 25.326)");
    expect(denuncia.textContent).not.toContain("Huella");
  });

  it("REQ-SUC-010: las versiones de un documento corregido se abren con el teclado y conservan la anterior", async () => {
    const usuario = userEvent.setup();
    const { pedidos } = abrir();
    await titulo();
    const boton = await within(region("Documentos")).findByRole("button", {
      name: "Ver las 2 versiones de Informe sectorial de descarrilamiento",
    });
    expect(boton.getAttribute("aria-expanded")).toBe("false");
    expect(pedidos.some((p) => p.ruta === "/api/sucesos/documentos/doc_1")).toBe(false);
    boton.focus();
    await usuario.keyboard("{Enter}");
    expect(boton.getAttribute("aria-expanded")).toBe("true");
    const versiones = await screen.findByRole("list", { name: "Versiones de Informe sectorial de descarrilamiento" });
    const [segunda, primera] = within(versiones).getAllByRole("listitem") as [HTMLElement, HTMLElement];
    expect(segunda.textContent).toContain("Versión 2");
    expect(segunda.textContent).toContain("Motivo: Corrige el km del descarrilamiento");
    expect(primera.textContent).toContain("Versión 1");
    expect(primera.textContent).toContain("Firmas: Jefe de UP");
    expect(primera.textContent).toContain("111111111111…");
    expect(boton.getAttribute("aria-label")).toBe("Ocultar las versiones de Informe sectorial de descarrilamiento");
    await usuario.keyboard("{Enter}");
    expect(boton.getAttribute("aria-expanded")).toBe("false");
  });

  it("REQ-SUC-008: completo, queda listo para presentar; presentado, dice cuándo y no muestra faltantes", async () => {
    abrir(responder({ [`${BASE}/expediente`]: () => json({ ...EXPEDIENTE, completo: true, faltantes: [] }) }));
    await titulo();
    const presentacion = region("Presentación");
    expect(await within(presentacion).findByText("Listo para presentar")).toBeTruthy();
    expect(presentacion.textContent).toContain("se puede presentar");
    cleanup();

    abrir(
      responder({
        [`${BASE}/expediente`]: () =>
          json({
            ...EXPEDIENTE,
            completo: true,
            faltantes: [],
            presentadoEn: "2026-12-01T15:00:00Z",
            reloj: { ...EXPEDIENTE.reloj, cumplidoEn: "2026-12-01T15:00:00Z" },
          }),
      }),
    );
    await titulo();
    const presentado = region("Presentación");
    expect(await within(presentado).findByText("Presentado")).toBeTruthy();
    expect(presentado.textContent).toContain("Presentado a Seguridad Operacional el 01/12/2026 12:00");
    expect(within(presentado).queryByRole("list", { name: "Faltantes que bloquean la presentación" })).toBeNull();
  });
});

describe("expediente del suceso: verificación de huellas", () => {
  it("REQ-SUC-010: verificar recalcula las huellas y dice que todas coinciden, en cada evidencia y documento", async () => {
    const usuario = userEvent.setup();
    const { escrituras } = abrir();
    await titulo();
    const panel = region("Verificación de huellas");
    expect(panel.textContent).toContain("No cambia nada y queda en la auditoría.");
    await within(region("Evidencias")).findByRole("table", { name: "Evidencias preservadas" });
    expect(within(region("Evidencias")).queryByRole("columnheader", { name: "Integridad" })).toBeNull();

    await usuario.click(within(panel).getByRole("button", { name: "Verificar huellas" }));
    const estado = await within(panel).findByText("Todas las huellas coinciden");
    expect(estado.closest("[role=status]")).toBeTruthy();
    expect(panel.textContent).toContain("1 evidencia y 4 versiones de documentos");
    expect(escrituras()).toEqual([{ metodo: "POST", ruta: VERIFICACION, cuerpo: undefined }]);

    const evidencias = region("Evidencias");
    expect(within(evidencias).getByRole("columnheader", { name: "Integridad" })).toBeTruthy();
    expect(within(evidencias).getByText("Íntegra")).toBeTruthy();
    expect(within(region("Documentos")).getAllByText("Íntegra")).toHaveLength(3);
    expect(within(panel).getByRole("button", { name: "Verificar de nuevo" })).toBeTruthy();
  });

  it("REQ-SUC-010: una huella alterada y un archivo que falta se anuncian como alerta y se ubican", async () => {
    const usuario = userEvent.setup();
    abrir(
      responder({
        [VERIFICACION]: () =>
          json(
            verificacion({
              integro: false,
              evidencias: [{ id: "evi_1", huella: HUELLA, estado: "faltante" }],
              documentos: [
                { documentoId: "doc_1", tipo: "informe_descarrilamiento", version: 1, estado: "alterada" },
                { documentoId: "doc_1", tipo: "informe_descarrilamiento", version: 2, estado: "integra" },
              ],
            }),
          ),
      }),
    );
    await titulo();
    const panel = region("Verificación de huellas");
    await usuario.click(within(panel).getByRole("button", { name: "Verificar huellas" }));
    const alerta = await within(panel).findByRole("alert");
    expect(alerta.textContent).toContain("2 huellas no coinciden");
    expect(alerta.textContent).toContain("1 alterada y 1 sin su archivo");
    expect(within(region("Evidencias")).getByText("Falta el archivo")).toBeTruthy();
    expect(within(region("Documentos")).getByText("Alterada")).toBeTruthy();

    await usuario.click(
      within(region("Documentos")).getByRole("button", {
        name: "Ver las 2 versiones de Informe sectorial de descarrilamiento",
      }),
    );
    const versiones = await screen.findByRole("list", { name: "Versiones de Informe sectorial de descarrilamiento" });
    const [segunda, primera] = within(versiones).getAllByRole("listitem") as [HTMLElement, HTMLElement];
    expect(within(primera).getByText("Alterada")).toBeTruthy();
    expect(within(segunda).getByText("Íntegra")).toBeTruthy();
  });

  it("si el almacén no responde, la verificación lo dice y deja reintentar", async () => {
    const usuario = userEvent.setup();
    let intentos = 0;
    abrir(
      responder({
        [VERIFICACION]: () => {
          intentos++;
          return intentos === 1
            ? json({ title: "Sin almacén", detail: "El almacén de evidencias no está configurado" }, 503)
            : json(verificacion());
        },
      }),
    );
    await titulo();
    const panel = region("Verificación de huellas");
    await usuario.click(within(panel).getByRole("button", { name: "Verificar huellas" }));
    const alerta = await within(panel).findByRole("alert");
    expect(within(alerta).getByText("No pudimos verificar las huellas")).toBeTruthy();
    expect(alerta.textContent).toContain("El almacén de evidencias no está disponible");
    await usuario.click(within(alerta).getByRole("button", { name: "Reintentar" }));
    expect(await within(panel).findByText("Todas las huellas coinciden")).toBeTruthy();
    expect(within(panel).queryByRole("alert")).toBeNull();
  });
});

describe("expediente del suceso: evidencias, investigación, medidas, daños y pedidos", () => {
  it("REQ-SUC-010: cada evidencia con su autor, su hora de captura y de carga y su huella", async () => {
    abrir();
    await titulo();
    const tabla = await within(region("Evidencias")).findByRole("table", { name: "Evidencias preservadas" });
    const fila = within(tabla).getAllByRole("row")[1] as HTMLElement;
    expect(fila.textContent).toContain("vagon-4.jpg");
    expect(fila.textContent).toContain("El vagón 4 fuera de la vía");
    expect(fila.textContent).toContain("340 kB");
    expect(fila.textContent).toContain("dispositivo:camara-12");
    expect(fila.textContent).toContain("27/11/2026 11:00");
    expect(fila.textContent).toContain("27/11/2026 12:00");
    expect(within(fila).getByTitle(HUELLA).textContent).toBe("9f86d081884c…");
  });

  it("REQ-SUC-009: el informe de investigación con sus causas y su cronograma, y las medidas con su estado", async () => {
    abrir();
    await titulo();
    const investigacion = region("Investigación");
    expect(await within(investigacion).findByText("Sin firmar")).toBeTruthy();
    expect(investigacion.textContent).toContain("Sin el informe firmado, el suceso no se cierra.");
    expect(within(investigacion).getByText("Riel fisurado en el km 12,400")).toBeTruthy();
    const cronograma = within(investigacion).getByRole("table", { name: "Cronograma de medidas" });
    expect(cronograma.textContent).toContain("15/12/2026");

    const medidas = await within(region("Medidas correctivas")).findByRole("table", {
      name: "Medidas correctivas del suceso",
    });
    const [, vencida, verificada] = within(medidas).getAllByRole("row") as [HTMLElement, HTMLElement, HTMLElement];
    expect(vencida.textContent).toContain("Investigación propia");
    expect(vencida.textContent).toContain("20/11/2026");
    expect(within(vencida).getByText("Vencida")).toBeTruthy();
    expect(verificada.textContent).toContain("CNRT · Nota CNRT 123/26");
    expect(within(verificada).getByText("Verificada")).toBeTruthy();
  });

  it("los daños por terceros con los bienes, la planilla /04 y los costos en pesos", async () => {
    abrir();
    await titulo();
    const danos = region("Daños por terceros");
    expect(await within(danos).findByText("Un camión rompió la barrera del paso a nivel")).toBeTruthy();
    expect(danos.textContent).toContain("Paso a nivel: Barrera");
    expect(danos.textContent).toContain("ramal c3 · km 12,400");
    expect(danos.textContent).toContain("$ 1.314.567,50");
    expect(within(danos).getByText("En curso")).toBeTruthy();
    const costos = within(danos).getByRole("table", { name: "Costos por área" });
    expect(costos.textContent).toContain("Infraestructura");
    expect(costos.textContent).toContain("$ 1.234.567,50");
  });

  it("REQ-SUC-024: los pedidos de informe muestran solo el reloj del descargo, nunca a quién ni qué declaró", async () => {
    const { pedidos } = abrir();
    await titulo();
    const panel = region("Pedidos de informe");
    const tabla = await within(panel).findByRole("table", { name: "Pedidos de informe del suceso" });
    expect(within(tabla).getByText("En curso")).toBeTruthy();
    expect(within(tabla).getByText("Descargo recibido")).toBeTruthy();
    expect(panel.textContent).toContain("Ley 25.326");
    await waitFor(() => expect(within(region("Datos del expediente")).getByText("Operador ferroviario")).toBeTruthy());
    expect(region("Datos del expediente").textContent).toContain("Sí: sofse");
    expect(region("Datos del expediente").textContent).toContain("30/06/2056");
    expect(pedidos.some((p) => p.ruta.includes("/descargos/") || p.ruta.includes("/personas"))).toBe(false);
  });

  it("se recorre con el teclado en el orden de la página: volver, verificar, versiones y tablas", async () => {
    const usuario = userEvent.setup();
    abrir();
    await titulo();
    await within(region("Pedidos de informe")).findByRole("table", { name: "Pedidos de informe del suceso" });
    await within(region("Daños por terceros")).findByRole("table", { name: "Costos por área" });
    const orden: string[] = [];
    for (let i = 0; i < 8; i++) {
      await usuario.tab();
      const activo = document.activeElement as HTMLElement;
      orden.push(activo.getAttribute("aria-label") ?? activo.textContent ?? "");
    }
    expect(orden).toEqual([
      "Volver al suceso",
      "Verificar huellas",
      "Ver las 2 versiones de Informe sectorial de descarrilamiento",
      "Evidencias preservadas",
      "Pedidos de informe del suceso",
      "Cronograma de medidas",
      "Medidas correctivas del suceso",
      "Costos por área",
    ]);
  });
});

describe("expediente del suceso: secciones vacías y con error", () => {
  it("REQ-SUC-008: sin expediente abierto muestra el reloj del suceso y dice qué va a aparecer en cada sección", async () => {
    abrir(
      responder({
        [`${BASE}/expediente`]: noEncontrado,
        [`${BASE}/investigacion`]: noEncontrado,
        [`${BASE}/dano`]: noEncontrado,
        [`${BASE}/evidencias`]: () => json({ sucesoId: "suc_1", evidencias: [] }),
        [`${BASE}/medidas`]: () => json({ sucesoId: "suc_1", medidas: [] }),
        [`${BASE}/pedidos-de-informe`]: () => json({ sucesoId: "suc_1", pedidos: [] }),
      }),
    );
    await titulo();
    const presentacion = region("Presentación");
    expect(
      await within(presentacion).findByRole("heading", { level: 3, name: "Todavía no se abrió el expediente" }),
    ).toBeTruthy();
    expect(within(presentacion).getByRole("group", { name: "Presentar el expediente" })).toBeTruthy();
    expect(within(region("Documentos")).getByRole("heading", { name: "Sin documentos todavía" })).toBeTruthy();
    expect(
      await within(region("Evidencias")).findByRole("heading", { name: "Todavía no hay evidencias" }),
    ).toBeTruthy();
    expect(
      await within(region("Investigación")).findByRole("heading", { name: "Todavía no hay informe de investigación" }),
    ).toBeTruthy();
    expect(
      await within(region("Medidas correctivas")).findByRole("heading", { name: "Sin medidas correctivas" }),
    ).toBeTruthy();
    expect(
      await within(region("Daños por terceros")).findByRole("heading", { name: "Sin daños por terceros" }),
    ).toBeTruthy();
    expect(
      await within(region("Pedidos de informe")).findByRole("heading", { name: "Sin pedidos de informe" }),
    ).toBeTruthy();
    expect(region("Datos del expediente").textContent).toContain("todavía no se abrió");
  });

  it("REQ-SUC-008: abierto sin documentos, dice cuáles exige el suceso", async () => {
    abrir(responder({ [`${BASE}/expediente`]: () => json({ ...EXPEDIENTE, documentos: [] }) }));
    await titulo();
    const documentos = region("Documentos");
    expect(
      await within(documentos).findByRole("heading", { name: "Todavía no se cargó ningún documento" }),
    ).toBeTruthy();
    expect(documentos.textContent).toContain("Planilla de utilización de recursos (SO-PE-001/04)");
  });

  it("si una sección falla, las demás se ven y esa deja reintentar; sin permiso no ofrece reintentar", async () => {
    const usuario = userEvent.setup();
    let intentos = 0;
    abrir(
      responder({
        [`${BASE}/evidencias`]: () => {
          intentos++;
          return intentos === 1 ? json({ title: "Error" }, 500) : json(EVIDENCIAS);
        },
        [`${BASE}/medidas`]: () => json({ title: "Prohibido" }, 403),
      }),
    );
    await titulo();
    const evidencias = region("Evidencias");
    const alerta = await within(evidencias).findByRole("alert");
    expect(within(alerta).getByText("No pudimos traer las evidencias")).toBeTruthy();
    const sinPermiso = await within(region("Medidas correctivas")).findByRole("alert");
    expect(sinPermiso.textContent).toContain("Tu rol no permite ver esta información.");
    expect(within(sinPermiso).queryByRole("button", { name: "Reintentar" })).toBeNull();
    expect(await within(region("Documentos")).findByRole("list", { name: "Documentos del expediente" })).toBeTruthy();
    await usuario.click(within(alerta).getByRole("button", { name: "Reintentar" }));
    expect(await within(evidencias).findByRole("table", { name: "Evidencias preservadas" })).toBeTruthy();
  });

  it("mientras carga una sección, la anuncia una sola vez", async () => {
    abrir(responder({ [`${BASE}/dano`]: () => nunca() }));
    await titulo();
    expect(within(region("Daños por terceros")).getByRole("status").textContent).toBe("Cargando los daños…");
  });
});

/** Una respuesta que llega cuando el test la suelta: deja ver la pantalla mientras la verificación corre. */
function demorada() {
  let soltar: (respuesta: Response) => void = () => {};
  const promesa = new Promise<Response>((resolver) => {
    soltar = resolver;
  });
  return { promesa, soltar };
}

/** Responde la verificación con la cola: cada pedido toma la siguiente respuesta. */
const verificaciones = (cola: (() => Response | Promise<Response>)[]) =>
  responder({ [VERIFICACION]: () => (cola.shift() ?? (() => json(verificacion())))() });

const sinAlmacen = () => json({ title: "Sin almacén", detail: "El almacén de evidencias no está configurado" }, 503);

describe("expediente del suceso: la verificación se anuncia y no se pierde (T1-154)", () => {
  it("REQ-SUC-010: la región que anuncia la verificación está montada desde el principio y no se oculta con display: none", async () => {
    const usuario = userEvent.setup();
    abrir();
    await titulo();
    const panel = region("Verificación de huellas");
    const vivo = within(panel).getByRole("status");
    expect(vivo.textContent).toBe("");
    expect(vivo.hidden).toBe(false);
    expect(vivo.closest("[aria-hidden=true]")).toBeNull();
    // Ninguna regla de las hojas del módulo la saca del árbol de accesibilidad, ni vacía.
    const ocultas = reglasDe(clasesDe(vivo)).filter((r) => /display\s*:\s*none|visibility\s*:\s*hidden/.test(r.cuerpo));
    expect(ocultas).toEqual([]);

    await usuario.click(within(panel).getByRole("button", { name: "Verificar huellas" }));
    await waitFor(() => expect(vivo.textContent).toContain("Todas las huellas coinciden"));
    // Es el mismo nodo: el lector de pantalla oye el cambio porque la región ya estaba.
    expect(within(panel).getByRole("status")).toBe(vivo);
  });

  it("REQ-SUC-010: «Reintentar» conserva el error a la vista y el foco mientras corre, y el resultado lo reemplaza al llegar", async () => {
    const usuario = userEvent.setup();
    const segundo = demorada();
    const tercero = demorada();
    abrir(verificaciones([sinAlmacen, () => segundo.promesa, () => tercero.promesa]));
    await titulo();
    const panel = region("Verificación de huellas");
    await usuario.click(within(panel).getByRole("button", { name: "Verificar huellas" }));
    const alerta = await within(panel).findByRole("alert");
    const reintentar = within(alerta).getByRole("button", { name: "Reintentar" });
    reintentar.focus();
    await usuario.keyboard("{Enter}");

    // Mientras se reintenta: el error sigue, el botón conserva el foco y se dice que se está verificando.
    await waitFor(() => expect(within(panel).getByRole("status").textContent).toContain("Verificando las huellas…"));
    expect(within(panel).getByRole("alert")).toBe(alerta);
    expect(alerta.textContent).toContain("El almacén de evidencias no está disponible");
    expect(document.activeElement).toBe(reintentar);

    // Vuelve a fallar: el error queda y el foco sigue en «Reintentar».
    segundo.soltar(sinAlmacen());
    await waitFor(() => expect(within(panel).getByRole("status").textContent).toBe(""));
    expect(within(panel).getByRole("alert").textContent).toContain("No pudimos verificar las huellas");
    expect(document.activeElement).toBe(within(panel).getByRole("button", { name: "Reintentar" }));

    // Ahora sí: el resultado reemplaza al error recién cuando llega y el foco pasa a «Verificar de nuevo».
    await usuario.keyboard("{Enter}");
    await waitFor(() => expect(within(panel).getByRole("status").textContent).toContain("Verificando las huellas…"));
    expect(within(panel).getByRole("alert")).toBeTruthy();
    tercero.soltar(json(verificacion()));
    expect(await within(panel).findByText("Todas las huellas coinciden")).toBeTruthy();
    expect(within(panel).queryByRole("alert")).toBeNull();
    expect(document.activeElement).toBe(within(panel).getByRole("button", { name: "Verificar de nuevo" }));
  });

  it("REQ-SUC-010: verificar de nuevo sigue mostrando el resultado anterior, marcado «verificando…» con aria-busy, hasta que llega el nuevo", async () => {
    const usuario = userEvent.setup();
    const segunda = demorada();
    abrir(verificaciones([() => json(verificacion()), () => segunda.promesa]));
    await titulo();
    const panel = region("Verificación de huellas");
    await usuario.click(within(panel).getByRole("button", { name: "Verificar huellas" }));
    await within(panel).findByText("Todas las huellas coinciden");

    await usuario.click(within(panel).getByRole("button", { name: "Verificar de nuevo" }));
    const vivo = within(panel).getByRole("status");
    await waitFor(() => expect(vivo.getAttribute("aria-busy")).toBe("true"));
    expect(vivo.textContent).toContain("Verificando las huellas…");
    expect(vivo.textContent).toContain("Todas las huellas coinciden");
    expect(within(region("Evidencias")).getByText("Íntegra")).toBeTruthy();

    segunda.soltar(
      json(
        verificacion({
          verificadaEn: "2026-11-28T12:30:00Z",
          integro: false,
          evidencias: [{ id: "evi_1", huella: HUELLA, estado: "alterada" }],
        }),
      ),
    );
    const alerta = await within(panel).findByRole("alert");
    expect(alerta.textContent).toContain("Una huella no coincide");
    expect(vivo.textContent).not.toContain("Todas las huellas coinciden");
    expect(vivo.hasAttribute("aria-busy")).toBe(false);
    expect(within(region("Evidencias")).getByText("Alterada")).toBeTruthy();
  });

  it("REQ-SUC-010: la huella completa de cada evidencia se lee con el teclado, sin pasar el mouse", async () => {
    const usuario = userEvent.setup();
    abrir();
    await titulo();
    const tabla = await within(region("Evidencias")).findByRole("table", { name: "Evidencias preservadas" });
    const desplazable = tabla.closest("section") as HTMLElement;
    for (let i = 0; i < 10 && document.activeElement !== desplazable; i++) await usuario.tab();
    expect(document.activeElement).toBe(desplazable);
    const fila = within(tabla).getAllByRole("row")[1] as HTMLElement;
    // Entera en el texto de la celda (no solo en un title), visible y para los lectores de pantalla.
    const completa = within(fila).getByText((_, el) => el?.tagName === "CODE" && el.textContent === HUELLA);
    expect(completa.closest("[title]")).toBeNull();
    expect(completa.closest("[aria-hidden=true]")).toBeNull();
    expect(completa.closest(".oculto-visual")).toBeNull();
    expect(completa.parentElement?.textContent).toBe(`Completa: ${HUELLA}`);
  });
});

/** Una evidencia de ejemplo numerada (para las páginas de la lista). */
const evidenciaN = (n: number) => ({
  ...EVIDENCIAS.evidencias[0],
  id: `evi_${n}`,
  clave: `sucesos/suc_1/evi_${n}.jpg`,
  nombreDeArchivo: `foto-${n}.jpg`,
  descripcion: null,
});

describe("expediente del suceso: evidencias de a páginas y progreso anunciado (T1-154)", () => {
  it("REQ-SUC-010: con más de una página de evidencias, «Cargar más evidencias» trae la siguiente y muestra la 51", async () => {
    const usuario = userEvent.setup();
    const primera = Array.from({ length: 50 }, (_, i) => evidenciaN(i + 1));
    const r = abrir(
      responder({
        [`${BASE}/evidencias`]: () => json({ sucesoId: "suc_1", evidencias: primera, siguiente: "evi_50" }),
        [`${BASE}/evidencias?despuesDe=evi_50`]: () => json({ sucesoId: "suc_1", evidencias: [evidenciaN(51)] }),
      }),
    );
    await titulo();
    const evidencias = region("Evidencias");
    const tabla = await within(evidencias).findByRole("table", { name: "Evidencias preservadas" });
    expect(within(tabla).getByText("foto-50.jpg")).toBeTruthy();
    expect(within(tabla).queryByText("foto-51.jpg")).toBeNull();

    await usuario.click(within(evidencias).getByRole("button", { name: "Cargar más evidencias" }));
    expect(await within(evidencias).findByText("foto-51.jpg")).toBeTruthy();
    expect(within(evidencias).getByText("foto-1.jpg")).toBeTruthy();
    // Sin `siguiente` en la última página no hay más que pedir.
    expect(within(evidencias).queryByRole("button", { name: "Cargar más evidencias" })).toBeNull();
    expect(r.pedidos.filter((p) => p.ruta.startsWith(`${BASE}/evidencias`)).map((p) => p.ruta)).toEqual([
      `${BASE}/evidencias`,
      `${BASE}/evidencias?despuesDe=evi_50`,
    ]);
  });

  it("REQ-SUC-010: sin `siguiente` (la API sin paginar) muestra todas y no ofrece cargar más", async () => {
    abrir();
    await titulo();
    const evidencias = region("Evidencias");
    await within(evidencias).findByRole("table", { name: "Evidencias preservadas" });
    expect(within(evidencias).getByText("vagon-4.jpg")).toBeTruthy();
    expect(within(evidencias).queryByRole("button", { name: "Cargar más evidencias" })).toBeNull();
  });

  it("REQ-SUC-010: «Verificando las huellas…» se anuncia en una región viva que no está ocupada (sin aria-busy)", async () => {
    const usuario = userEvent.setup();
    const segunda = demorada();
    abrir(verificaciones([() => json(verificacion()), () => segunda.promesa]));
    await titulo();
    const panel = region("Verificación de huellas");
    const vivas = () =>
      Array.from(panel.querySelectorAll<HTMLElement>("[aria-live], [role=status], [role=alert]")).filter(
        (el) => el.closest("[aria-busy=true]") === null && el.closest("[aria-hidden=true]") === null,
      );
    // Montada desde el principio, vacía, para que el lector oiga el cambio.
    const progreso = vivas().find((el) => el.getAttribute("aria-live") === "polite" && el.textContent === "");
    expect(progreso).toBeTruthy();

    await usuario.click(within(panel).getByRole("button", { name: "Verificar huellas" }));
    await within(panel).findByText("Todas las huellas coinciden");
    await usuario.click(within(panel).getByRole("button", { name: "Verificar de nuevo" }));
    await waitFor(() => expect(within(panel).getByRole("status").getAttribute("aria-busy")).toBe("true"));
    // El progreso lo dice una región viva fuera de cualquier aria-busy, y una sola vez para el lector de pantalla.
    expect(progreso?.textContent).toContain("Verificando las huellas…");
    expect(progreso?.closest("[aria-busy=true]")).toBeNull();
    const audibles = vivas().filter((el) => el.textContent?.includes("Verificando las huellas…"));
    expect(audibles).toEqual([progreso]);
    const visible = within(panel).getByRole("status").querySelector<HTMLElement>(".sucesos-detalle__nota");
    expect(visible?.closest("[aria-hidden=true]")).not.toBeNull();

    segunda.soltar(json(verificacion()));
    await waitFor(() => expect(progreso?.textContent).toBe(""));
  });
});

describe("expediente del suceso: un refetch fallido no desmonta lo que se ve (T1-341)", () => {
  it("REQ-SUC-010: con el expediente a la vista, si falla volver a pedir el suceso, siguen las evidencias y el foco", async () => {
    const red = conRutasQueFallan(responder());
    const { consultas } = abrir(red.responder);
    const encabezado = await titulo();
    const tabla = await within(region("Evidencias")).findByRole("table", { name: "Evidencias preservadas" });
    // La tabla se desplaza dentro de su sección, que entra en el orden del teclado.
    const desplazable = tabla.closest("section") as HTMLElement;
    desplazable.focus();
    expect(document.activeElement).toBe(desplazable);
    red.romper(BASE);
    await refetchFallido(consultas, ["sucesos", "suc_1"]);
    expect(screen.queryByText("No pudimos traer el suceso")).toBeNull();
    expect(screen.getByRole("heading", { level: 1, name: "Expediente LB-2026-0007" })).toBe(encabezado);
    expect(within(region("Evidencias")).getByRole("table", { name: "Evidencias preservadas" })).toBe(tabla);
    expect(document.activeElement).toBe(desplazable);
  });
});
