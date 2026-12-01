// Esquemas JSON de las rutas de las comunicaciones con constancia (T1-73): validan la entrada (ajv de Fastify) y
// alimentan el OpenAPI que publica `apps/api`. Las respuestas declaran todas sus propiedades y nada más: lo que no está
// acá no sale. Ningún texto lleva datos personales reservados (los redacta el dominio con datos no personales).
import { CANALES_DE_COMUNICACION, TIPOS_DE_COMUNICACION } from "../dominio/comunicaciones.ts";
import { DESTINOS } from "../dominio/derivacion.ts";
import { esquemaDeProblema } from "./esquemas.ts";

const problema = (description: string) => ({ description, ...esquemaDeProblema });

export const erroresDeLecturaDeComunicaciones = {
  400: problema("Consulta mal formada"),
  401: problema("Sin token o token inválido"),
  403: problema("Ningún rol permite leer"),
  404: problema("No existe, o el suceso es de otra empresa, línea o ramal"),
} as const;

export const erroresDeEscrituraDeComunicaciones = {
  400: problema("Entrada mal formada"),
  401: problema("Sin token o token inválido"),
  403: problema("Ningún rol permite escribir"),
  404: problema("No existe, o el suceso es de otra empresa, línea o ramal"),
  409: problema("Ya se envió, o el texto cambió desde que se leyó (la huella no coincide)"),
  422: problema("No corresponde al suceso, envío inválido o texto con datos reservados (en `errores`)"),
} as const;

const textoONulo = { type: ["string", "null"] } as const;
const codigo = { type: "string", pattern: "^[a-z0-9][a-z0-9-]*$", maxLength: 60 } as const;
const instante = { type: "string", minLength: 1, maxLength: 40, description: "ISO 8601 con zona horaria" } as const;
const huella = { type: "string", pattern: "^[0-9a-f]{64}$", description: "SHA-256 del texto" } as const;
const tipo = { type: "string", enum: TIPOS_DE_COMUNICACION } as const;
const papel = { type: "string", enum: ["destinatario", "copia"] } as const;

export const parametroDeComunicacion = {
  type: "object",
  required: ["id"],
  properties: { id: { type: "string", pattern: "^com_[0-9a-f-]{36}$", maxLength: 60 } },
} as const;

export const nuevaComunicacion = {
  type: "object",
  required: ["tipo", "huella", "canal", "enviadaEn", "envios"],
  additionalProperties: false,
  properties: {
    tipo,
    huella: { ...huella, description: "La huella del texto leído en GET /sucesos/:id/comunicaciones (409 si cambió)" },
    canal: { type: "string", enum: Object.keys(CANALES_DE_COMUNICACION), description: "Un canal escrito" },
    enviadaEn: { ...instante, description: "Cuándo salió" },
    envios: {
      type: "array",
      minItems: 1,
      maxItems: 4,
      description: "Uno por cada destino de la comunicación",
      items: {
        type: "object",
        required: ["destino", "destinatario"],
        additionalProperties: false,
        properties: {
          destino: { type: "string", enum: Object.keys(DESTINOS) },
          destinatario: {
            type: "string",
            minLength: 1,
            maxLength: 200,
            description: "Dirección, mesa de entradas o expediente al que se envió",
          },
          constancia: {
            type: ["string", "null"],
            maxLength: 200,
            description: "Constancia de recepción (acuse, número de expediente), si ya se tiene",
          },
        },
      },
    },
  },
} as const;

const propiedadesDeLaComunicacion = {
  id: { type: "string" },
  sucesoId: { type: "string" },
  tipo: { type: "string" },
  destino: textoONulo,
  papel: { type: ["string", "null"], description: "destinatario o copia" },
  destinatario: { type: "string" },
  canal: { type: "string" },
  asunto: { type: "string" },
  huella: { type: "string", description: "SHA-256 del texto enviado (constancia)" },
  enviadaEn: textoONulo,
  constancia: textoONulo,
  registradoPor: { type: "string" },
  registradoEn: { type: "string" },
} as const;

const comunicacion = { type: "object", properties: propiedadesDeLaComunicacion } as const;

export const comunicacionConTexto = {
  type: "object",
  properties: { ...propiedadesDeLaComunicacion, texto: { type: "string" } },
} as const;

export const comunicacionEnviada = {
  type: "object",
  properties: {
    sucesoId: { type: "string" },
    tipo,
    asunto: { type: "string" },
    texto: { type: "string" },
    huella: { type: "string" },
    canal: { type: "string" },
    enviadaEn: { type: "string" },
    vence: textoONulo,
    enPlazo: { type: ["boolean", "null"] },
    envios: { type: "array", items: comunicacion },
  },
} as const;

export const comunicacionesDelSuceso = {
  type: "object",
  properties: {
    sucesoId: { type: "string" },
    comunicaciones: {
      type: "array",
      items: {
        type: "object",
        properties: {
          tipo,
          nombre: { type: "string" },
          norma: { type: "string" },
          destinos: {
            type: "array",
            items: {
              type: "object",
              properties: { destino: { type: "string" }, nombre: { type: "string" }, papel },
            },
          },
          asunto: { type: "string" },
          texto: { type: "string" },
          huella: { type: "string" },
          enviada: { type: "boolean" },
          vence: textoONulo,
        },
      },
    },
    enviadas: { type: "array", items: comunicacion },
  },
} as const;

export const filtroDeComunicaciones = {
  type: "object",
  additionalProperties: false,
  properties: {
    linea: codigo,
    ramal: codigo,
    tipo,
    despuesDe: { type: "string", maxLength: 60, description: "Id de la última de la página anterior" },
    limite: { type: "integer", minimum: 1, maximum: 200 },
  },
} as const;

export const paginaDeComunicaciones = {
  type: "object",
  properties: {
    comunicaciones: {
      type: "array",
      items: {
        type: "object",
        properties: {
          ...propiedadesDeLaComunicacion,
          numero: { type: "string" },
          linea: { type: "string" },
          ramal: { type: "string" },
        },
      },
    },
    siguiente: textoONulo,
  },
} as const;
