// Esquemas JSON de las rutas de las inspecciones (REQ-AMB-009), los desvíos y las acciones correctivas (REQ-AMB-013):
// validan la forma de la entrada (ajv de Fastify) y alimentan el OpenAPI que publica `apps/api`. Las reglas (catálogo,
// evidencias, transiciones de la acción) las aplica el dominio con un 422 por campo o un 409.
import {
  ESTADOS_DE_ACCION,
  ESTADOS_DE_DESVIO,
  LARGO_MAXIMO_DE_TEXTO,
  RESULTADOS_DE_VERIFICACION,
} from "../dominio/accionesCorrectivas.ts";
import { TIPOS_DE_TERCERO } from "../dominio/documentos.ts";
import {
  AMBITOS_DE_INSPECCION,
  LARGO_MAXIMO_DEL_RESPONSABLE,
  LARGO_MAXIMO_DEL_SITIO,
  MAXIMO_DE_EVIDENCIAS,
  RESULTADOS_DE_INSPECCION,
  SITIOS_DE_INSPECCION,
} from "../dominio/inspecciones.ts";
import { AYUDA_RESERVADO, AYUDA_SIN_PERSONAS } from "../dominio/textosEnLaAuditoria.ts";
import { esquemaDeProblema } from "./esquemas.ts";

const problema = (description: string) => ({ description, ...esquemaDeProblema });

export const erroresDeEscrituraDeInspecciones = {
  400: problema("Entrada mal formada"),
  401: problema("Sin token o token inválido"),
  403: problema("Ningún rol permite escribir"),
  404: problema("No existe, o el registro o la ubicación están fuera del alcance del usuario"),
  409: problema("Otra persona lo cambió (versión vieja) o la acción no está en el estado que el pedido requiere"),
  413: problema("Evidencias demasiado grandes"),
  415: problema("Tipo de archivo no permitido"),
  422: problema("No cumple con las reglas (faltas en `errores`)"),
} as const;

const codigo = { type: "string", pattern: "^[a-z0-9][a-z0-9-]*$", maxLength: 60 } as const;
const fecha = { type: "string", pattern: "^\\d{4}-\\d{2}-\\d{2}$", description: "AAAA-MM-DD" } as const;
const base64 = { type: "string", minLength: 4, pattern: "^[A-Za-z0-9+/]+={0,2}$", description: "Base64" } as const;
const texto = { type: ["string", "null"], maxLength: LARGO_MAXIMO_DE_TEXTO } as const;
const id = { type: "string", maxLength: 100 } as const;

const evidenciaNueva = {
  type: "object",
  required: ["tipo", "contenido"],
  additionalProperties: false,
  properties: {
    tipo: { type: "string", maxLength: 100, description: "application/pdf, image/jpeg o image/png" },
    descripcion: { ...texto, description: AYUDA_RESERVADO },
    contenido: base64,
  },
} as const;

const evidencias = {
  type: "array",
  items: evidenciaNueva,
  maxItems: MAXIMO_DE_EVIDENCIAS,
  description: "Al menos una: fotos o documentos, que quedan en el almacén con su huella",
} as const;

const camposEditables = {
  responsable: {
    type: "string",
    maxLength: LARGO_MAXIMO_DEL_RESPONSABLE,
    description: `Quién hizo la inspección. ${AYUDA_RESERVADO}`,
  },
  linea: codigo,
  ramal: codigo,
  km: { type: "number", minimum: 0 },
  sitio: { type: "string", enum: SITIOS_DE_INSPECCION, description: "Traza, obra u obrador" },
  sitioNombre: {
    type: ["string", "null"],
    maxLength: LARGO_MAXIMO_DEL_SITIO,
    description: `La obra o el obrador. ${AYUDA_RESERVADO}, y el evento de la inspección lo lleva para el libro de obra, reservado`,
  },
  ambito: { type: "string", enum: AMBITOS_DE_INSPECCION },
  legajoId: { type: ["string", "null"], maxLength: 100, description: "Legajo ambiental del contratista (REQ-AMB-014)" },
} as const;

export const nuevaInspeccion = {
  type: "object",
  required: [
    "linea",
    "ramal",
    "km",
    "sitio",
    "realizadaEl",
    "responsable",
    "ambito",
    "aspecto",
    "resultado",
    "evidencias",
  ],
  additionalProperties: false,
  properties: {
    ...camposEditables,
    realizadaEl: { ...fecha, description: "Fecha de la inspección: no futura" },
    aspecto: { type: "string", maxLength: 60, description: "Código del catálogo vigente a la fecha" },
    resultado: { type: "string", enum: RESULTADOS_DE_INSPECCION, description: "«no_conforme» abre un desvío" },
    observaciones: { ...texto, description: `Lo encontrado; obligatorio en un «no conforme». ${AYUDA_SIN_PERSONAS}` },
    evidencias,
  },
} as const;

export const cambiosDeInspeccion = {
  type: "object",
  required: ["version"],
  additionalProperties: false,
  properties: { version: { type: "integer", minimum: 1 }, ...camposEditables },
} as const;

export const filtroDeInspecciones = {
  type: "object",
  additionalProperties: false,
  properties: {
    linea: codigo,
    ramal: codigo,
    legajoId: { ...id, description: "El contratista: su legajo ambiental" },
    ambito: { type: "string", enum: AMBITOS_DE_INSPECCION },
    aspecto: { type: "string", maxLength: 60 },
    resultado: { type: "string", enum: RESULTADOS_DE_INSPECCION },
    sitio: { type: "string", enum: SITIOS_DE_INSPECCION },
    desde: { ...fecha, description: "Realizadas desde (inclusive)" },
    hasta: { ...fecha, description: "Realizadas hasta (inclusive)" },
    despuesDe: { ...id, description: "Id del último de la página anterior" },
    limite: { type: "integer", minimum: 1, maximum: 200, default: 50 },
  },
} as const;

export const filtroDelCatalogo = {
  type: "object",
  additionalProperties: false,
  properties: { fecha: { ...fecha, description: "La versión vigente a esa fecha (hoy si no se pasa)" } },
} as const;

export const filtroDeDesvios = {
  type: "object",
  additionalProperties: false,
  properties: {
    linea: codigo,
    ramal: codigo,
    estado: { type: "string", enum: ESTADOS_DE_DESVIO },
    despuesDe: id,
    limite: { type: "integer", minimum: 1, maximum: 200, default: 50 },
  },
} as const;

const camposDeLaAccion = {
  analisisDeCausa: {
    type: "string",
    maxLength: LARGO_MAXIMO_DE_TEXTO,
    description: `Por qué ocurrió el desvío. ${AYUDA_RESERVADO}`,
  },
  descripcion: {
    type: "string",
    maxLength: LARGO_MAXIMO_DE_TEXTO,
    description: `Qué se hace para corregirlo. ${AYUDA_RESERVADO}`,
  },
  responsable: {
    type: "string",
    maxLength: LARGO_MAXIMO_DEL_RESPONSABLE,
    description: `Persona o área. ${AYUDA_RESERVADO}`,
  },
  fechaImplementacion: { ...fecha, description: "Plazo de implementación: no anterior al desvío" },
} as const;

export const nuevaAccionCorrectiva = {
  type: "object",
  required: ["desvioId", "analisisDeCausa", "descripcion", "responsable", "fechaImplementacion"],
  additionalProperties: false,
  properties: { desvioId: { ...id, description: "El desvío de origen" }, ...camposDeLaAccion },
} as const;

export const cambiosDeAccionCorrectiva = {
  type: "object",
  required: ["version"],
  additionalProperties: false,
  properties: { version: { type: "integer", minimum: 1 }, ...camposDeLaAccion },
} as const;

export const pedidoDeImplementacion = {
  type: "object",
  required: ["version", "implementadaEl", "evidencias"],
  additionalProperties: false,
  properties: {
    version: { type: "integer", minimum: 1 },
    implementadaEl: { ...fecha, description: "Cuándo se implementó: no anterior al desvío ni futura" },
    evidencias,
  },
} as const;

export const pedidoDeVerificacion = {
  type: "object",
  required: ["version", "verificadaEl", "resultado"],
  additionalProperties: false,
  properties: {
    version: { type: "integer", minimum: 1 },
    verificadaEl: { ...fecha, description: "No anterior a la implementación ni futura" },
    resultado: { type: "string", enum: RESULTADOS_DE_VERIFICACION, description: "«no_eficaz» la reabre" },
    observaciones: { ...texto, description: `Obligatorias si no fue eficaz. ${AYUDA_RESERVADO}` },
  },
} as const;

export const filtroDeAccionesCorrectivas = {
  type: "object",
  additionalProperties: false,
  properties: {
    desvioId: id,
    linea: codigo,
    ramal: codigo,
    estado: { type: "string", enum: ESTADOS_DE_ACCION },
    vencida: { type: "boolean", description: "Solo las vencidas sin implementar (o las demás)" },
    despuesDe: id,
    limite: { type: "integer", minimum: 1, maximum: 200, default: 50 },
  },
} as const;

// Respuestas.

const textoONulo = { type: ["string", "null"] } as const;
const instante = { type: "string", format: "date-time" } as const;

const evidencia = {
  type: "object",
  properties: {
    id: { type: "string" },
    descripcion: textoONulo,
    clave: { type: "string" },
    version: { type: "string" },
    huella: { type: "string", description: "SHA-256 del contenido" },
    tipo: { type: "string" },
    tamano: { type: "integer" },
  },
} as const;

const resumenDeInspeccion = {
  id: { type: "string" },
  empresaId: { type: "string" },
  linea: { type: "string" },
  ramal: { type: "string" },
  km: { type: "number" },
  sitio: { type: "string", enum: SITIOS_DE_INSPECCION },
  sitioNombre: textoONulo,
  realizadaEl: { type: "string", format: "date" },
  responsable: { type: "string" },
  ambito: { type: "string", enum: AMBITOS_DE_INSPECCION },
  catalogoVersion: { type: "integer" },
  aspecto: { type: "string" },
  aspectoNombre: { type: "string" },
  resultado: { type: "string", enum: RESULTADOS_DE_INSPECCION },
  observaciones: textoONulo,
  legajoId: textoONulo,
  contratista: {
    type: ["object", "null"],
    properties: {
      razonSocial: { type: "string" },
      cuit: { type: "string" },
      tipo: { type: "string", enum: TIPOS_DE_TERCERO },
    },
  },
  desvioId: { ...textoONulo, description: "El desvío que abrió un «no conforme»" },
  registradoPor: { type: "string" },
  registradoEn: instante,
  actualizadoEn: instante,
  conservarHasta: { type: "string", format: "date", description: "Fin de la concesión más 10 años" },
  version: { type: "integer" },
} as const;

export const inspeccion = {
  type: "object",
  properties: { ...resumenDeInspeccion, evidencias: { type: "array", items: evidencia } },
} as const;

export const paginaDeInspecciones = {
  type: "object",
  properties: {
    inspecciones: { type: "array", items: { type: "object", properties: resumenDeInspeccion } },
    siguiente: textoONulo,
  },
} as const;

export const catalogoDeAspectos = {
  type: "object",
  properties: {
    catalogoVersion: { type: "integer" },
    vigenteDesde: { type: "string", format: "date" },
    aspectos: {
      type: "array",
      items: { type: "object", properties: { codigo: { type: "string" }, nombre: { type: "string" } } },
    },
  },
} as const;

const resumenDeAccion = {
  id: { type: "string" },
  empresaId: { type: "string" },
  linea: { type: "string" },
  ramal: { type: "string" },
  desvioId: { type: "string" },
  analisisDeCausa: { type: "string" },
  descripcion: { type: "string" },
  responsable: { type: "string" },
  fechaImplementacion: { type: "string", format: "date" },
  estado: { type: "string", enum: ESTADOS_DE_ACCION },
  ronda: { type: "integer", description: "La implementación en curso: sube con cada verificación no eficaz" },
  vencida: { type: "boolean", description: "La fecha de implementación pasó sin implementar" },
  implementadaEl: { type: ["string", "null"], format: "date" },
  implementadaPor: textoONulo,
  implementadaEn: { type: ["string", "null"], format: "date-time" },
  cerradaEn: { type: ["string", "null"], format: "date-time" },
  registradoPor: { type: "string" },
  registradoEn: instante,
  actualizadoEn: instante,
  conservarHasta: { type: "string", format: "date" },
  version: { type: "integer" },
} as const;

export const accionCorrectiva = {
  type: "object",
  properties: {
    ...resumenDeAccion,
    evidencias: {
      type: "array",
      items: { type: "object", properties: { ...evidencia.properties, ronda: { type: "integer" } } },
    },
    verificaciones: {
      type: "array",
      items: {
        type: "object",
        properties: {
          id: { type: "string" },
          ronda: { type: "integer" },
          verificadaEl: { type: "string", format: "date" },
          verificadaPor: { type: "string", description: "El autor" },
          resultado: { type: "string", enum: RESULTADOS_DE_VERIFICACION },
          observaciones: textoONulo,
          registradaEn: instante,
        },
      },
    },
  },
} as const;

export const paginaDeAccionesCorrectivas = {
  type: "object",
  properties: {
    acciones: { type: "array", items: { type: "object", properties: resumenDeAccion } },
    siguiente: textoONulo,
  },
} as const;

const resumenDeDesvio = {
  id: { type: "string" },
  empresaId: { type: "string" },
  linea: { type: "string" },
  ramal: { type: "string" },
  inspeccionId: { type: "string" },
  aspecto: { type: "string" },
  descripcion: { type: "string" },
  detectadoEl: { type: "string", format: "date" },
  estado: { type: "string", enum: ESTADOS_DE_DESVIO },
  registradoEn: instante,
  actualizadoEn: instante,
  conservarHasta: { type: "string", format: "date" },
  version: { type: "integer" },
} as const;

export const desvio = {
  type: "object",
  properties: {
    ...resumenDeDesvio,
    acciones: { type: "array", items: { type: "object", properties: resumenDeAccion } },
  },
} as const;

export const paginaDeDesvios = {
  type: "object",
  properties: {
    desvios: { type: "array", items: { type: "object", properties: resumenDeDesvio } },
    siguiente: textoONulo,
  },
} as const;
