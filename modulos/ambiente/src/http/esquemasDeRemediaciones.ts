// Esquemas JSON de las rutas de la remediación de los pasivos a cargo del concesionario (REQ-AMB-008): validan la forma
// de la entrada (ajv de Fastify) y alimentan el OpenAPI que publica `apps/api`. Las reglas (pasivo a cargo, fechas,
// evidencia del cierre) las aplica el dominio con un 422 por campo.
import { TIPOS_DE_PASIVO } from "../dominio/catalogos.ts";
import { MAXIMO_DE_FOTOS } from "../dominio/lineaDeBase.ts";
import { CLASIFICACIONES } from "../dominio/pasivosDetectados.ts";
import {
  CLASES_DE_DOCUMENTO_DE_CIERRE,
  ESTADOS_ABIERTOS,
  ESTADOS_DE_REMEDIACION,
  LARGO_MAXIMO_DE_TEXTO,
  LARGO_MAXIMO_DEL_RESPONSABLE,
  MAXIMO_DE_DOCUMENTOS,
} from "../dominio/remediacion.ts";
import { AYUDA_RESERVADO, AYUDA_SIN_PERSONAS } from "../dominio/textosEnLaAuditoria.ts";
import { esquemaDeProblema } from "./esquemas.ts";

const problema = (description: string) => ({ description, ...esquemaDeProblema });

export const erroresDeEscrituraDeRemediaciones = {
  400: problema("Entrada mal formada"),
  401: problema("Sin token o token inválido"),
  403: problema("Ningún rol permite escribir"),
  404: problema("No existe, o el pasivo o el plan están fuera del alcance del usuario"),
  409: problema("Otra persona lo cambió (versión vieja), el pasivo ya tiene plan o ya está remediado"),
  413: problema("Evidencia demasiado grande"),
  415: problema("Tipo de archivo no permitido"),
  422: problema("No cumple con las reglas de la remediación (faltas en `errores`)"),
} as const;

const codigo = { type: "string", pattern: "^[a-z0-9][a-z0-9-]*$", maxLength: 60 } as const;
const fecha = { type: "string", pattern: "^\\d{4}-\\d{2}-\\d{2}$", description: "AAAA-MM-DD" } as const;
const base64 = { type: "string", minLength: 4, pattern: "^[A-Za-z0-9+/]+={0,2}$", description: "Base64" } as const;

const camposDelPlan = {
  responsable: {
    type: "string",
    maxLength: LARGO_MAXIMO_DEL_RESPONSABLE,
    description: `Persona o área responsable de la remediación. ${AYUDA_RESERVADO}`,
  },
  acciones: {
    type: "string",
    maxLength: LARGO_MAXIMO_DE_TEXTO,
    description: `Qué se hace para remediar. ${AYUDA_RESERVADO}`,
  },
  fechaComprometida: {
    ...fecha,
    description: "Último día comprometido para remediar: no anterior a la detección ni posterior a la reversión",
  },
  requiereInforme: {
    type: "boolean",
    description: "Si el cierre exige además un informe o análisis (de suelo, agua, etc.)",
  },
} as const;

export const nuevaRemediacion = {
  type: "object",
  required: ["pasivoDetectadoId", "responsable", "acciones", "fechaComprometida"],
  additionalProperties: false,
  properties: {
    pasivoDetectadoId: { type: "string", maxLength: 100, description: "Pasivo detectado a cargo del concesionario" },
    ...camposDelPlan,
    requiereInforme: { ...camposDelPlan.requiereInforme, default: false },
  },
} as const;

export const cambiosDeRemediacion = {
  type: "object",
  required: ["version"],
  additionalProperties: false,
  properties: {
    version: { type: "integer", minimum: 1 },
    ...camposDelPlan,
    estado: {
      type: "string",
      enum: ESTADOS_ABIERTOS,
      description: "Planificada o en curso: «remediada» solo con el cierre con evidencia",
    },
  },
} as const;

const posicion = {
  type: "object",
  required: ["lat", "lon"],
  additionalProperties: false,
  properties: { lat: { type: "number" }, lon: { type: "number" } },
} as const;

const fotoNueva = {
  type: "object",
  required: ["tipo", "contenido"],
  additionalProperties: false,
  properties: {
    tipo: { type: "string", maxLength: 100, description: "image/jpeg o image/png" },
    contenido: base64,
    dispositivo: {
      type: "object",
      additionalProperties: false,
      description: "Fecha y posición de captura del dispositivo, para lo que el EXIF del archivo no traiga",
      properties: {
        tomadaEn: { type: "string", maxLength: 40, description: "ISO 8601 con zona horaria" },
        posicion,
      },
    },
  },
} as const;

const documentoNuevo = {
  type: "object",
  required: ["clase", "tipo", "contenido"],
  additionalProperties: false,
  properties: {
    clase: { type: "string", enum: CLASES_DE_DOCUMENTO_DE_CIERRE },
    descripcion: { type: ["string", "null"], maxLength: LARGO_MAXIMO_DE_TEXTO, description: AYUDA_RESERVADO },
    tipo: { type: "string", maxLength: 100, description: "application/pdf, image/jpeg o image/png" },
    contenido: base64,
  },
} as const;

export const pedidoDeCierre = {
  type: "object",
  required: ["version", "remediadoEl", "fotos"],
  additionalProperties: false,
  properties: {
    version: { type: "integer", minimum: 1 },
    remediadoEl: { ...fecha, description: "Cuándo quedó remediado: no anterior a la detección ni futuro" },
    observaciones: { type: ["string", "null"], maxLength: LARGO_MAXIMO_DE_TEXTO, description: AYUDA_SIN_PERSONAS },
    fotos: {
      type: "array",
      items: fotoNueva,
      maxItems: MAXIMO_DE_FOTOS,
      description: "Al menos una, con fecha y posición de captura posterior a la detección",
    },
    documentos: {
      type: "array",
      items: documentoNuevo,
      maxItems: MAXIMO_DE_DOCUMENTOS,
      description: "Informes o análisis; obligatorio uno si el plan lo pide",
    },
  },
} as const;

export const filtroDeRemediaciones = {
  type: "object",
  additionalProperties: false,
  properties: {
    linea: codigo,
    ramal: codigo,
    estado: { type: "string", enum: ESTADOS_DE_REMEDIACION },
    vencida: { type: "boolean", description: "Solo las de fecha comprometida vencida sin remediar (o las demás)" },
    despuesDe: { type: "string", maxLength: 100, description: "Id del último de la página anterior" },
    limite: { type: "integer", minimum: 1, maximum: 200, default: 50 },
  },
} as const;

export const filtroDePasivosAbiertos = {
  type: "object",
  required: ["linea"],
  additionalProperties: false,
  properties: {
    linea: codigo,
    corte: { ...fecha, description: "Fecha de corte (hoy si no se pasa); no puede ser futura" },
    formato: { type: "string", enum: ["json", "csv"], default: "json" },
  },
} as const;

// Respuestas.

const textoONulo = { type: ["string", "null"] } as const;

const resumen = {
  id: { type: "string" },
  empresaId: { type: "string" },
  linea: { type: "string" },
  ramal: { type: "string" },
  pasivoDetectadoId: { type: "string" },
  pasivo: {
    type: "object",
    properties: {
      kmInicio: { type: "number" },
      kmFin: { type: "number" },
      tipo: { type: "string", enum: TIPOS_DE_PASIVO },
      descripcion: { type: "string" },
      detectadoEn: { type: "string", format: "date-time" },
      clasificacion: { type: ["string", "null"], enum: [...CLASIFICACIONES, null] },
    },
  },
  responsable: { type: "string" },
  acciones: { type: "string" },
  fechaComprometida: { type: "string", format: "date" },
  requiereInforme: { type: "boolean" },
  estado: { type: "string", enum: ESTADOS_DE_REMEDIACION },
  vencida: { type: "boolean", description: "La fecha comprometida pasó sin remediar" },
  remediadoEl: { type: ["string", "null"], format: "date" },
  observacionesDelCierre: textoONulo,
  cerradoPor: textoONulo,
  cerradoEn: { type: ["string", "null"], format: "date-time" },
  registradoPor: { type: "string" },
  registradoEn: { type: "string", format: "date-time" },
  actualizadoEn: { type: "string", format: "date-time" },
  conservarHasta: { type: "string", format: "date", description: "Fin de la concesión más 10 años" },
  version: { type: "integer" },
} as const;

const evidencia = {
  type: "object",
  properties: {
    id: { type: "string" },
    clase: { type: "string", enum: ["foto", ...CLASES_DE_DOCUMENTO_DE_CIERRE] },
    descripcion: textoONulo,
    clave: { type: "string" },
    version: { type: "string" },
    huella: { type: "string", description: "SHA-256 del contenido" },
    tipo: { type: "string" },
    tamano: { type: "integer" },
    tomadaEn: { type: ["string", "null"], format: "date-time", description: "Solo de una foto: hora de captura" },
    posicion: {
      type: ["object", "null"],
      properties: { lat: { type: "number" }, lon: { type: "number" } },
    },
    origenFecha: { type: ["string", "null"], enum: ["archivo", "dispositivo", null] },
    origenPosicion: { type: ["string", "null"], enum: ["archivo", "dispositivo", null] },
  },
} as const;

export const remediacion = {
  type: "object",
  properties: { ...resumen, evidencias: { type: "array", items: evidencia } },
} as const;

export const paginaDeRemediaciones = {
  type: "object",
  properties: {
    remediaciones: { type: "array", items: { type: "object", properties: resumen } },
    siguiente: { type: ["string", "null"] },
  },
} as const;

export const listadoDePasivosAbiertos = {
  type: "object",
  properties: {
    linea: { type: "string" },
    corte: { type: "string", format: "date" },
    generadoEn: { type: "string", format: "date-time" },
    cantidad: { type: "integer" },
    pasivos: {
      type: "array",
      items: {
        type: "object",
        properties: {
          pasivoDetectadoId: { type: "string" },
          linea: { type: "string" },
          ramal: { type: "string" },
          kmInicio: { type: "number" },
          kmFin: { type: "number" },
          tipo: { type: "string", enum: TIPOS_DE_PASIVO },
          descripcion: { type: "string" },
          detectadoEn: { type: "string", format: "date-time" },
          clasificacion: { type: "string", enum: CLASIFICACIONES },
          remediacion: {
            type: ["object", "null"],
            description: "El plan, si ya existía al corte; null si el pasivo no tenía plan",
            properties: {
              id: { type: "string" },
              responsable: { type: "string" },
              fechaComprometida: { type: "string", format: "date" },
              vencidaAlCorte: { type: "boolean" },
              estadoActual: { type: "string", enum: ESTADOS_DE_REMEDIACION },
            },
          },
        },
      },
    },
  },
} as const;
