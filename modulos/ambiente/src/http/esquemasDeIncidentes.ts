// Esquemas JSON de las rutas de los incidentes ambientales (REQ-AMB-010): validan la forma de la entrada (ajv de
// Fastify) y alimentan el OpenAPI que publica `apps/api`. Las reglas (fechas, evidencia, cierre) las aplica el dominio
// con un 422 por campo o un 409.
import {
  COMPONENTES_AFECTADOS,
  ESTADOS_DE_INCIDENTE,
  LARGO_MAXIMO_DE_LA_CONSTANCIA,
  LARGO_MAXIMO_DEL_RESPONSABLE,
  MAGNITUDES_DE_IMPACTO,
  MEDIOS_DE_AVISO,
  ORIGENES_DE_INCIDENTE,
} from "../dominio/incidentes.ts";
import { LARGO_MAXIMO_DE_TEXTO, MAXIMO_DE_EVIDENCIAS } from "../dominio/inspecciones.ts";
import { AYUDA_RESERVADO, AYUDA_SIN_PERSONAS } from "../dominio/textosEnLaAuditoria.ts";
import { esquemaDeProblema } from "./esquemas.ts";

const problema = (description: string) => ({ description, ...esquemaDeProblema });

export const erroresDeEscrituraDeIncidentes = {
  400: problema("Entrada mal formada"),
  401: problema("Sin token o token inválido"),
  403: problema("Ningún rol permite escribir"),
  404: problema("No existe o está fuera del alcance del usuario"),
  409: problema("Otra persona lo cambió (versión vieja), el incidente está cerrado o el aviso ya está registrado"),
  413: problema("Evidencias demasiado grandes"),
  415: problema("Tipo de archivo no permitido"),
  422: problema("No cumple con las reglas (faltas en `errores`)"),
} as const;

const codigo = { type: "string", pattern: "^[a-z0-9][a-z0-9-]*$", maxLength: 60 } as const;
const fecha = { type: "string", pattern: "^\\d{4}-\\d{2}-\\d{2}$", description: "AAAA-MM-DD" } as const;
const base64 = { type: "string", minLength: 4, pattern: "^[A-Za-z0-9+/]+={0,2}$", description: "Base64" } as const;
const id = { type: "string", maxLength: 100 } as const;
const version = { type: "integer", minimum: 1, description: "La versión del incidente que se leyó" } as const;

const archivo = {
  type: "object",
  required: ["tipo", "contenido"],
  additionalProperties: false,
  properties: {
    tipo: { type: "string", maxLength: 100, description: "application/pdf, image/jpeg o image/png" },
    descripcion: { type: ["string", "null"], maxLength: LARGO_MAXIMO_DE_TEXTO, description: AYUDA_RESERVADO },
    contenido: base64,
  },
} as const;

export const filtroDeIncidentes = {
  type: "object",
  additionalProperties: false,
  properties: {
    linea: codigo,
    ramal: codigo,
    estado: { type: "string", enum: ESTADOS_DE_INCIDENTE },
    origen: { type: "string", enum: ORIGENES_DE_INCIDENTE },
    avisoPendiente: { type: "boolean", description: "Solo los derrames sin el aviso a Seguridad del Trabajo" },
    sucesoId: { ...id, description: "El suceso de origen" },
    despuesDe: { ...id, description: "Id del último de la página anterior" },
    limite: { type: "integer", minimum: 1, maximum: 200, default: 50 },
  },
} as const;

export const pedidoDeEvaluacion = {
  type: "object",
  required: ["version", "magnitud", "componentes", "descripcion"],
  additionalProperties: false,
  properties: {
    version,
    magnitud: { type: "string", enum: MAGNITUDES_DE_IMPACTO },
    componentes: {
      type: "array",
      items: { type: "string", enum: COMPONENTES_AFECTADOS },
      maxItems: COMPONENTES_AFECTADOS.length,
      description: "Al menos uno, sin repetir",
    },
    descripcion: {
      type: "string",
      maxLength: LARGO_MAXIMO_DE_TEXTO,
      description: `Qué se afectó y cuánto. ${AYUDA_RESERVADO}`,
    },
  },
} as const;

export const pedidoDeMedida = {
  type: "object",
  required: ["version", "descripcion", "responsable", "aplicadaEl", "evidencias"],
  additionalProperties: false,
  properties: {
    version,
    descripcion: {
      type: "string",
      maxLength: LARGO_MAXIMO_DE_TEXTO,
      description: `Qué se hizo para contener. ${AYUDA_RESERVADO}`,
    },
    responsable: {
      type: "string",
      maxLength: LARGO_MAXIMO_DEL_RESPONSABLE,
      description: `Persona o área. ${AYUDA_RESERVADO}`,
    },
    aplicadaEl: { ...fecha, description: "Desde el día del suceso, no futura" },
    evidencias: {
      type: "array",
      items: archivo,
      maxItems: MAXIMO_DE_EVIDENCIAS,
      description: "Al menos una: fotos o documentos, que quedan en el almacén con su huella",
    },
  },
} as const;

export const pedidoDeAviso = {
  type: "object",
  required: ["version", "avisadoEn", "destinatario", "medio", "constancia"],
  additionalProperties: false,
  properties: {
    version,
    avisadoEn: {
      type: "string",
      maxLength: 40,
      description: "ISO 8601 con zona horaria: no futura ni anterior al suceso",
    },
    destinatario: {
      type: "string",
      maxLength: LARGO_MAXIMO_DEL_RESPONSABLE,
      description: `A quién se avisó. ${AYUDA_RESERVADO}`,
    },
    medio: { type: "string", enum: MEDIOS_DE_AVISO },
    constancia: {
      type: "string",
      maxLength: LARGO_MAXIMO_DE_LA_CONSTANCIA,
      description: `Número de nota o de acta, registro de la llamada o del correo. ${AYUDA_RESERVADO}`,
    },
    documento: {
      type: ["object", "null"],
      required: ["tipo", "contenido"],
      additionalProperties: false,
      properties: { tipo: archivo.properties.tipo, contenido: base64 },
      description: "El documento que respalda la constancia (opcional)",
    },
  },
} as const;

export const pedidoDeCierre = {
  type: "object",
  required: ["version"],
  additionalProperties: false,
  properties: {
    version,
    fundamento: {
      type: ["string", "null"],
      maxLength: LARGO_MAXIMO_DE_TEXTO,
      description: `Obligatorio si no hay medidas de contención: por qué no hacían falta. ${AYUDA_SIN_PERSONAS}`,
    },
  },
} as const;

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

const resumenDeIncidente = {
  id: { type: "string" },
  empresaId: { type: "string" },
  linea: { type: "string" },
  ramal: { type: "string" },
  km: { type: "number" },
  sucesoId: { type: "string", description: "El suceso de origen" },
  sucesoNumero: { type: "string" },
  horaSuceso: instante,
  origenes: { type: "array", items: { type: "string", enum: ORIGENES_DE_INCIDENTE } },
  requiereAvisoASeguridad: { type: "boolean", description: "Hubo derrame: va el aviso a Seguridad del Trabajo" },
  avisoPendiente: { type: "boolean" },
  estado: { type: "string", enum: ESTADOS_DE_INCIDENTE },
  evaluacion: {
    type: ["object", "null"],
    properties: {
      magnitud: { type: "string", enum: MAGNITUDES_DE_IMPACTO },
      componentes: { type: "array", items: { type: "string", enum: COMPONENTES_AFECTADOS } },
      descripcion: { type: "string" },
      evaluadoPor: { type: "string" },
      evaluadoEn: instante,
    },
  },
  cierre: {
    type: ["object", "null"],
    properties: { cerradoPor: { type: "string" }, cerradoEn: instante, fundamento: textoONulo },
  },
  abiertoEn: instante,
  actualizadoEn: instante,
  conservarHasta: { type: "string", format: "date", description: "Fin de la concesión más 10 años" },
  version: { type: "integer" },
} as const;

export const incidente = {
  type: "object",
  properties: {
    ...resumenDeIncidente,
    medidas: {
      type: "array",
      items: {
        type: "object",
        properties: {
          id: { type: "string" },
          descripcion: { type: "string" },
          responsable: { type: "string" },
          aplicadaEl: { type: "string", format: "date" },
          registradaPor: { type: "string" },
          registradaEn: instante,
          evidencias: { type: "array", items: evidencia },
        },
      },
    },
    avisoASeguridad: {
      type: ["object", "null"],
      properties: {
        id: { type: "string" },
        avisadoEn: instante,
        destinatario: { type: "string" },
        medio: { type: "string", enum: MEDIOS_DE_AVISO },
        constancia: { type: "string" },
        documento: {
          type: ["object", "null"],
          properties: {
            clave: { type: "string" },
            version: { type: "string" },
            huella: { type: "string" },
            tipo: { type: "string" },
            tamano: { type: "integer" },
          },
        },
        registradoPor: { type: "string" },
        registradoEn: instante,
      },
    },
  },
} as const;

export const paginaDeIncidentes = {
  type: "object",
  properties: {
    incidentes: { type: "array", items: { type: "object", properties: resumenDeIncidente } },
    siguiente: textoONulo,
  },
} as const;
