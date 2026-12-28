// Esquemas JSON de las rutas de los pasivos detectados después de la TdP (REQ-AMB-006 y REQ-AMB-007): validan la forma
// de la entrada (ajv de Fastify) y alimentan el OpenAPI que publica `apps/api`. Las reglas (detección posterior a la
// TdP, fundamento, línea de base aprobada) las aplica el dominio con un 422 por campo.
import { TIPOS_DE_PASIVO } from "../dominio/catalogos.ts";
import { CLASIFICACIONES } from "../dominio/pasivosDetectados.ts";
import { AYUDA_SIN_PERSONAS } from "../dominio/textosEnLaAuditoria.ts";
import { esquemaDeProblema } from "./esquemas.ts";
import { comunicacion } from "./esquemasDeComunicaciones.ts";

const problema = (description: string) => ({ description, ...esquemaDeProblema });

export const erroresDeEscrituraDePasivosDetectados = {
  400: problema("Entrada mal formada"),
  401: problema("Sin token o token inválido"),
  403: problema("Ningún rol permite escribir"),
  404: problema("No existe, o la línea o el ramal están fuera del alcance del usuario"),
  409: problema("Otra persona lo cambió (versión vieja), o ya se comunicó a la AC"),
  413: problema("Fotos demasiado grandes"),
  415: problema("Tipo de foto no permitido"),
  422: problema("No cumple con las reglas del pasivo detectado o de su clasificación (faltas en `errores`)"),
} as const;

const codigo = { type: "string", pattern: "^[a-z0-9][a-z0-9-]*$", maxLength: 60 } as const;
const km = { type: "number", minimum: 0 } as const;
const instante = {
  type: "string",
  maxLength: 40,
  description: "ISO 8601 con zona horaria (por ejemplo 2027-03-15T10:00:00-03:00)",
} as const;
const tipo = { type: "string", enum: TIPOS_DE_PASIVO } as const;
const clasificacion = { type: "string", enum: CLASIFICACIONES } as const;

const camposDePasivoDetectado = {
  linea: codigo,
  ramal: codigo,
  kmInicio: km,
  kmFin: km,
  tipo,
  descripcion: { type: "string", maxLength: 4000, description: `Lo que se detectó. ${AYUDA_SIN_PERSONAS}` },
  detectadoEn: instante,
} as const;

export const nuevoPasivoDetectado = {
  type: "object",
  required: ["linea", "ramal", "kmInicio", "kmFin", "tipo", "descripcion", "detectadoEn"],
  additionalProperties: false,
  properties: camposDePasivoDetectado,
} as const;

export const cambiosDePasivoDetectado = {
  type: "object",
  required: ["version"],
  additionalProperties: false,
  properties: { version: { type: "integer", minimum: 1 }, ...camposDePasivoDetectado },
} as const;

export const pedidoDeClasificacion = {
  type: "object",
  required: ["clasificacion", "fundamento", "version"],
  additionalProperties: false,
  properties: {
    clasificacion,
    fundamento: {
      type: "string",
      maxLength: 4000,
      description: `Por qué se clasifica así (obligatorio). ${AYUDA_SIN_PERSONAS}`,
    },
    pasivoLineaBaseId: {
      type: ["string", "null"],
      maxLength: 100,
      description: "Solo para «incluido en la línea de base»: el pasivo de la versión aprobada, del mismo ramal",
    },
    version: { type: "integer", minimum: 1 },
  },
} as const;

export const filtroDePasivosDetectados = {
  type: "object",
  additionalProperties: false,
  properties: {
    linea: codigo,
    ramal: codigo,
    clasificacion: { type: "string", enum: [...CLASIFICACIONES, "sin_clasificar"] },
    despuesDe: { type: "string", maxLength: 100, description: "Id del último de la página anterior" },
    limite: { type: "integer", minimum: 1, maximum: 200, default: 50 },
  },
} as const;

// Respuestas.

const textoONulo = { type: ["string", "null"] } as const;
const instanteONulo = { type: ["string", "null"], format: "date-time" } as const;

const resumen = {
  id: { type: "string" },
  empresaId: { type: "string" },
  linea: { type: "string" },
  ramal: { type: "string" },
  kmInicio: { type: "number" },
  kmFin: { type: "number" },
  tipo,
  descripcion: { type: "string" },
  detectadoEn: { type: "string", format: "date-time" },
  clasificacion: { type: ["string", "null"], enum: [...CLASIFICACIONES, null] },
  fundamento: textoONulo,
  pasivoLineaBaseId: textoONulo,
  versionLineaBaseId: textoONulo,
  clasificadoPor: textoONulo,
  clasificadoEn: instanteONulo,
  reloj: {
    type: ["object", "null"],
    description:
      "Reloj del aviso a la AC del preexistente no conocido (REQ-AMB-007): vence al final del vigésimo día hábil " +
      "desde la detección, sin feriados nacionales",
    properties: {
      venceEn: { type: "string", format: "date-time" },
      estado: {
        type: "string",
        enum: ["en_curso", "por_vencer", "vencido", "cumplido", "cumplido_tarde"],
        description: "Con el envío hecho, `cumplido` si salió hasta el vencimiento; si no, `cumplido_tarde`",
      },
    },
  },
  comunicacion,
  eximicionEnRiesgo: {
    type: "boolean",
    description:
      "Contrato 19.5.1: el aviso del preexistente no conocido salió tarde o el reloj venció sin aviso. Es una marca: " +
      "si la eximición se pierde lo decide una persona",
  },
  registradoPor: { type: "string" },
  registradoEn: { type: "string", format: "date-time" },
  actualizadoEn: { type: "string", format: "date-time" },
  conservarHasta: { type: "string", format: "date", description: "Fin de la concesión más 10 años" },
  version: { type: "integer" },
} as const;

const coincidencia = {
  type: "object",
  properties: {
    pasivoId: { type: "string" },
    ramal: { type: "string" },
    kmInicio: { type: "number" },
    kmFin: { type: "number" },
    tipo: { type: "string" },
    descripcion: textoONulo,
    relevadoEl: { type: "string", format: "date" },
    distanciaKm: { type: "number", description: "0 si los tramos se superponen" },
    cantidadDeFotos: { type: "integer" },
  },
} as const;

export const pasivoDetectado = {
  type: "object",
  properties: {
    ...resumen,
    lineaDeBaseAprobada: {
      type: ["object", "null"],
      description: "La última versión aprobada de la línea de base de la empresa en la línea; null si no hay",
      properties: {
        versionId: { type: "string" },
        numero: { type: "integer" },
        aprobadaEl: { type: "string", format: "date" },
      },
    },
    toleranciaKm: { type: "number" },
    coincidencias: {
      type: "array",
      description: "Pasivos de la línea de base aprobada del mismo ramal dentro de la tolerancia (propuesta)",
      items: coincidencia,
    },
  },
} as const;

export const paginaDePasivosDetectados = {
  type: "object",
  properties: {
    pasivos: { type: "array", items: { type: "object", properties: resumen } },
    siguiente: { type: ["string", "null"] },
  },
} as const;
