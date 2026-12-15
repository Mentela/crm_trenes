// Modelo de la pantalla del expediente del suceso (T1-39): los tipos de lo que devuelven las rutas que lee (T1-24,
// T1-25, T1-29, T1-30, T1-31), el estado del expediente, el resultado de la verificación de huellas y los nombres de
// cargos, orígenes, áreas y bienes. Lógica pura y sin dependencias de Node: corre en el navegador. Los nombres repiten
// los del dominio (`dominio/expediente.ts`, `dominio/investigacion.ts`, `dominio/danos.ts`), que no se pueden importar
// acá porque arrastran `@crm/nucleo`; `expediente.test.ts` verifica que coincidan.
import type { TonoInsignia } from "@crm/ui";

// --- Lo que devuelven las rutas ---------------------------------------------------------------------------------

export type FirmaDelDocumento = { id: string; firmante: string; firmadoPor: string; firmadoEn: string };

/** Un documento del expediente con su versión vigente. Uno reservado (Ley 25.326) llega sin contenido ni huella. */
export type DocumentoDelExpediente = {
  id: string;
  sucesoId: string;
  tipo: string;
  nombre: string;
  formulario: string;
  reservado: boolean;
  versionId: string;
  version: number;
  contenido: Record<string, string> | null;
  huella: string | null;
  motivo: string | null;
  firmas: FirmaDelDocumento[];
  registradoPor: string;
  registradoEn: string;
};

/** Una versión de un documento (`GET /api/sucesos/documentos/:id`): la anterior queda con sus firmas. */
export type VersionDeDocumento = {
  id: string;
  numero: number;
  contenido: Record<string, string> | null;
  huella: string | null;
  motivo: string | null;
  firmas: FirmaDelDocumento[];
  registradoPor: string;
  registradoEn: string;
};

export type DocumentoConVersiones = DocumentoDelExpediente & { versiones: VersionDeDocumento[] };

export type Faltante = {
  tipo: string;
  nombre: string;
  formulario: string;
  motivo: "falta" | "incompleto";
  documentoId: string | null;
  firmas: string[];
  campos: string[];
  detalle: string;
};

/** El expediente del suceso (`GET /api/sucesos/:id/expediente`, REQ-SUC-008 y REQ-SUC-011); 404 si no se abrió. */
export type ExpedienteLeido = {
  id: string;
  sucesoId: string;
  numero: string;
  conOperador: boolean;
  conDanos: boolean;
  pasoANivel: string | null;
  empresaOperadora: string | null;
  version: number;
  presentadoEn: string | null;
  presentadoPor: string | null;
  reloj: { inicio: string; vence: string; cumplidoEn: string | null } | null;
  completo: boolean;
  requisitos: { tipo: string; nombre: string; formulario: string; norma: string; motivo: string; firmas: string[] }[];
  faltantes: Faltante[];
  documentos: DocumentoDelExpediente[];
  conservarHasta: string;
  registradoPor: string;
  registradoEn: string;
  actualizadoEn: string;
};

/** Una evidencia preservada (`GET /api/sucesos/:id/evidencias`, REQ-SUC-010). */
export type Evidencia = {
  id: string;
  sucesoId: string;
  clave: string;
  version: string;
  huella: string;
  tipo: string;
  tamano: number;
  nombreDeArchivo: string | null;
  descripcion: string | null;
  autor: string;
  capturadaEn: string;
  origenDeCaptura: "archivo" | "dispositivo" | "declarada";
  cargadaPor: string;
  cargadaEn: string;
};

/** Una página de `GET /api/sucesos/:id/evidencias`; `siguiente`, solo si hay otra (el `despuesDe` para pedirla). */
export type EvidenciasDelSuceso = { sucesoId: string; evidencias: Evidencia[]; siguiente?: string };

export type EstadoDeIntegridad = "integra" | "alterada" | "faltante";

/** El resultado de `POST /api/sucesos/:id/expediente/verificacion` (REQ-SUC-010). */
export type VerificacionDelExpediente = {
  sucesoId: string;
  verificadaEn: string;
  integro: boolean;
  evidencias: { id: string; huella: string; estado: EstadoDeIntegridad }[];
  documentos: { documentoId: string; tipo: string; version: number; estado: EstadoDeIntegridad }[];
};

/** Los pedidos de informe del suceso (`GET /api/sucesos/:id/pedidos-de-informe`): solo el reloj de cada agente. */
export type PedidosDelSuceso = {
  sucesoId: string;
  pedidos: {
    id: string;
    notificadoEn: string;
    vence: string;
    descargo: { id: string; recibidoEn: string } | null;
    estado: string;
  }[];
};

/** El informe de investigación (`GET /api/sucesos/:id/investigacion`, REQ-SUC-009); 404 si no hay. */
export type InformeDeInvestigacion = {
  id: string;
  causas: string[];
  conclusiones: string | null;
  fundamentoSinMedidas: string | null;
  cronograma: { id: string; descripcion: string; responsable: string; vence: string }[];
  firmado: boolean;
  firmadoPor: string | null;
  firmadoEn: string | null;
  huella: string | null;
  version: number;
};

export type Medida = {
  id: string;
  origen: string;
  autoridad: string | null;
  descripcion: string;
  responsable: string;
  vence: string;
  estado: string;
  vencida: boolean;
  cumplidaEn: string | null;
  verificadaEn: string | null;
  evaluacionDeEficacia: string | null;
  evidencias: string[];
};

/** Las medidas del suceso (`GET /api/sucesos/:id/medidas`), por vencimiento. */
export type MedidasDelSuceso = { sucesoId: string; medidas: Medida[] };

/** El daño por terceros del suceso (`GET /api/sucesos/:id/dano`, contrato 9.3.3); 404 si no hay. */
export type DanoDelSuceso = {
  id: string;
  descripcion: string;
  bienes: { id: string; tipo: string; descripcion: string; ramal: string; km: number }[];
  costos: {
    id: string;
    area: string;
    rubro: string;
    cantidad: number;
    unidad: string;
    precioUnitario: string;
    total: string;
  }[];
  totales: { porArea: { area: string; total: string }[]; total: string };
  planilla: {
    firmada: boolean;
    inicio: string | null;
    fin: string | null;
    firmadoPor: string | null;
    firmadoEn: string | null;
    huella: string | null;
  };
  reconstruccion: { estado: string; iniciadaEn: string | null; cerradaEn: string | null };
};

// --- Catálogos ----------------------------------------------------------------------------------------------------

/** Quién firma cada documento (`FIRMANTES` de `dominio/expediente.ts`). */
export const FIRMANTES = {
  jefe_via_y_obras: "Jefe de Vía y Obras",
  jefe_transporte: "Jefe de Transporte",
  jefe_mecanica: "Jefe de Mecánica",
  jefe_up: "Jefe de UP",
  referente_so: "Referente de Seguridad Operacional",
  concesionario: "Responsable del concesionario",
  operador: "Responsable del operador ferroviario",
} as const;

/** De dónde sale la medida (técnico 8.2.1 y contrato 7.6.3.1; `ORIGENES_DE_MEDIDA` de `dominio/investigacion.ts`). */
export const ORIGENES_DE_MEDIDA = {
  investigacion: "Investigación propia",
  cnrt: "CNRT",
  jst: "Junta de Seguridad en el Transporte",
  otra_autoridad: "Otra autoridad",
} as const;

/** Las áreas de la planilla SO-PE-001/04 (`AREAS_DE_LA_PLANILLA` de `dominio/danos.ts`). */
export const AREAS_DE_LA_PLANILLA = {
  infraestructura: "Infraestructura",
  transporte_y_up: "Transporte y UP",
  material_rodante: "Material rodante",
  personal: "Personal",
  costos_indirectos: "Costos indirectos",
} as const;

/** Los bienes que el concesionario reconstruye (contrato 9.3.3; `TIPOS_DE_BIEN` de `dominio/danos.ts`). */
export const TIPOS_DE_BIEN = {
  via: "Vía",
  obra_de_arte: "Obra de arte",
  senalamiento: "Señalamiento",
  paso_a_nivel: "Paso a nivel",
  comunicaciones: "Comunicaciones",
  edificio: "Edificio",
  cerco: "Cerco",
  material_rodante: "Material rodante",
  otro: "Otro",
} as const;

/** El avance de la reconstrucción (contrato 9.3.3; `ESTADOS_DE_RECONSTRUCCION` de `dominio/danos.ts`). */
export const ESTADOS_DE_RECONSTRUCCION: Record<string, { texto: string; tono: TonoInsignia }> = {
  pendiente: { texto: "Pendiente", tono: "atencion" },
  en_curso: { texto: "En curso", tono: "info" },
  cerrada: { texto: "Cerrada", tono: "exito" },
};

const etiqueta = (catalogo: Record<string, string>, clave: string) => catalogo[clave] ?? clave;
export const firmanteDe = (cargo: string) => etiqueta(FIRMANTES, cargo);
export const origenDe = (origen: string) => etiqueta(ORIGENES_DE_MEDIDA, origen);
export const areaDe = (area: string) => etiqueta(AREAS_DE_LA_PLANILLA, area);
export const bienDe = (tipo: string) => etiqueta(TIPOS_DE_BIEN, tipo);
export const reconstruccionDe = (estado: string) =>
  ESTADOS_DE_RECONSTRUCCION[estado] ?? { texto: estado, tono: "neutro" };

// --- Estado del expediente ----------------------------------------------------------------------------------------

export type EstadoDelExpediente = { texto: string; tono: TonoInsignia };

/**
 * El estado del expediente dicho en palabras (técnico 8.3.2 y 8.3.3; contrato 7.6.4.2): presentado (o presentado
 * después del quinto día hábil), listo para presentar o con faltantes que bloquean la presentación.
 */
export function estadoDelExpediente(
  e: Pick<ExpedienteLeido, "presentadoEn" | "completo" | "faltantes" | "reloj">,
): EstadoDelExpediente {
  if (e.presentadoEn) {
    const tarde = e.reloj !== null && Date.parse(e.presentadoEn) > Date.parse(e.reloj.vence);
    return tarde ? { texto: "Presentado tarde", tono: "alerta" } : { texto: "Presentado", tono: "exito" };
  }
  if (e.completo) return { texto: "Listo para presentar", tono: "info" };
  const n = e.faltantes.length;
  return { texto: n === 1 ? "Falta un documento o firma" : `Faltan ${n} documentos o firmas`, tono: "atencion" };
}

/** Las firmas que pide un requisito y todavía no tiene la versión vigente del documento, con el nombre del cargo. */
export function firmasPendientes(requeridas: readonly string[], documento: Pick<DocumentoDelExpediente, "firmas">) {
  const hechas = new Set(documento.firmas.map((f) => f.firmante));
  return requeridas.filter((f) => !hechas.has(f)).map(firmanteDe);
}

// --- Verificación de huellas --------------------------------------------------------------------------------------

export const INTEGRIDAD: Record<EstadoDeIntegridad, { texto: string; tono: TonoInsignia }> = {
  integra: { texto: "Íntegra", tono: "exito" },
  alterada: { texto: "Alterada", tono: "alerta" },
  faltante: { texto: "Falta el archivo", tono: "alerta" },
};

export type ResumenDeVerificacion = { integro: boolean; titulo: string; detalle: string };

const contar = (n: number, uno: string, varios: string) => `${n} ${n === 1 ? uno : varios}`;

/** Qué dice la verificación (REQ-SUC-010): todo íntegro, o cuántas evidencias y versiones no coinciden. */
export function resumenDeVerificacion(v: VerificacionDelExpediente): ResumenDeVerificacion {
  const evidencias = contar(v.evidencias.length, "evidencia", "evidencias");
  const versiones = contar(v.documentos.length, "versión de documento", "versiones de documentos");
  const revisadas = `Se recalcularon las huellas de ${evidencias} y ${versiones}.`;
  if (v.integro) return { integro: true, titulo: "Todas las huellas coinciden", detalle: revisadas };
  const malas = [...v.evidencias, ...v.documentos].filter((r) => r.estado !== "integra");
  const alteradas = malas.filter((r) => r.estado === "alterada").length;
  const faltantes = malas.filter((r) => r.estado === "faltante").length;
  const partes = [
    alteradas > 0 && contar(alteradas, "alterada", "alteradas"),
    faltantes > 0 && `${faltantes} sin su archivo`,
  ].filter(Boolean);
  return {
    integro: false,
    titulo: malas.length === 1 ? "Una huella no coincide" : `${malas.length} huellas no coinciden`,
    detalle: `${revisadas} ${partes.join(" y ")}: revisalas abajo y avisá a Seguridad Operacional.`,
  };
}

/** El estado de una evidencia en la última verificación, o `null` si no se verificó. */
export const integridadDeEvidencia = (v: VerificacionDelExpediente | null, id: string) =>
  v?.evidencias.find((e) => e.id === id)?.estado ?? null;

/** El peor estado entre las versiones de un documento en la última verificación, o `null` si no se verificó. */
export function integridadDeDocumento(v: VerificacionDelExpediente | null, documentoId: string) {
  const versiones = v?.documentos.filter((d) => d.documentoId === documentoId) ?? [];
  if (versiones.length === 0) return null;
  if (versiones.some((d) => d.estado === "faltante")) return "faltante";
  if (versiones.some((d) => d.estado === "alterada")) return "alterada";
  return "integra";
}

/** El estado de una versión puntual de un documento en la última verificación. */
export const integridadDeVersion = (v: VerificacionDelExpediente | null, documentoId: string, numero: number) =>
  v?.documentos.find((d) => d.documentoId === documentoId && d.version === numero)?.estado ?? null;

// --- Pedidos de informe y medidas ---------------------------------------------------------------------------------

/** El reloj de 48 h del descargo de cada agente (SO-PE-001 V.3.4 a V.3.7). */
export const ESTADOS_DE_PEDIDO: Record<string, { texto: string; tono: TonoInsignia }> = {
  en_curso: { texto: "En curso", tono: "info" },
  por_vencer: { texto: "Por vencer", tono: "atencion" },
  vencido: { texto: "Vencido", tono: "alerta" },
  cumplido: { texto: "Descargo recibido", tono: "exito" },
  cumplido_tarde: { texto: "Descargo tarde", tono: "alerta" },
};

export const estadoDePedido = (estado: string) => ESTADOS_DE_PEDIDO[estado] ?? { texto: estado, tono: "neutro" };

/** El estado de una medida correctiva; una pendiente con el vencimiento pasado se dice vencida (contrato 7.6.3.1). */
export function estadoDeMedida(m: Pick<Medida, "estado" | "vencida">): { texto: string; tono: TonoInsignia } {
  if (m.estado === "pendiente")
    return m.vencida ? { texto: "Vencida", tono: "alerta" } : { texto: "Pendiente", tono: "info" };
  if (m.estado === "cumplida") return { texto: "Cumplida, sin verificar", tono: "atencion" };
  if (m.estado === "verificada") return { texto: "Verificada", tono: "exito" };
  return { texto: m.estado, tono: "neutro" };
}

// --- Formatos -----------------------------------------------------------------------------------------------------

/** «2026-12-01» → «01/12/2026». */
export function fechaCivil(fecha: string): string {
  const [a, m, d] = fecha.split("-");
  return a && m && d ? `${d}/${m}/${a}` : fecha;
}

/** «1234567.5» → «$ 1.234.567,50»: pesos con separador de miles y coma decimal. */
export function importeLegible(importe: string): string {
  const negativo = importe.startsWith("-");
  const [entero = "0", decimales = ""] = importe.replace(/^-/, "").split(".");
  const miles = entero.replace(/\B(?=(\d{3})+(?!\d))/g, ".");
  return `${negativo ? "−" : ""}$ ${miles},${decimales.padEnd(2, "0").slice(0, 2)}`;
}

/** Los primeros 12 caracteres de una huella SHA-256, para compararla a ojo; la completa va en el título. */
export const huellaCorta = (huella: string) => (huella.length > 12 ? `${huella.slice(0, 12)}…` : huella);

/**
 * La huella completa en grupos de 16 caracteres, para leerla entera sin pasar el mouse (técnico 8.3.4; T1-154): la
 * pantalla corta el renglón entre grupos sin agregar caracteres, así lo que se copia es la huella tal cual.
 */
export const gruposDeHuella = (huella: string): string[] => huella.match(/.{1,16}/g) ?? [];

/** «1,2 MB», «340 kB» o «512 B». */
export function tamanoLegible(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} kB`;
  return `${(bytes / (1024 * 1024)).toFixed(1).replace(".", ",")} MB`;
}
