// Esquemas JSON de los envíos a la AC con hora y constancia (T1-79): la comunicación del pasivo preexistente no
// conocido (REQ-AMB-007) y la respuesta a un pedido de información (REQ-AMB-017). Validan la forma de la entrada (ajv
// de Fastify) y alimentan el OpenAPI; las reglas (hora no futura ni anterior al hecho que abrió el plazo, constancia)
// las aplica el dominio con un 422 por campo.

import { LARGO_MAXIMO_DEL_TEXTO, MAXIMO_DE_FOTOS, TIPOS_DE_FOTO } from "../dominio/comunicaciones.ts";
import { CLASES_DE_DOCUMENTO_DE_PEDIDO } from "../dominio/pedidos.ts";
import { LARGO_MAXIMO_DE_LA_REFERENCIA, MEDIOS_DE_PRESENTACION } from "../dominio/presentaciones.ts";
import { AYUDA_RESERVADO_CON_HUELLA, AYUDA_SIN_PERSONAS } from "../dominio/textosEnLaAuditoria.ts";

const instante = { type: "string", format: "date-time" } as const;

const camposDelEnvio = {
  texto: {
    type: "string",
    minLength: 1,
    maxLength: LARGO_MAXIMO_DEL_TEXTO,
    description: `Lo que se envía a la AC: queda con su huella SHA-256. ${AYUDA_RESERVADO_CON_HUELLA}`,
  },
  enviadaEn: {
    type: "string",
    maxLength: 40,
    description: "Cuándo salió hacia la AC: ISO 8601 con zona horaria, no futura",
  },
  medio: { type: "string", enum: MEDIOS_DE_PRESENTACION },
  referencia: {
    type: "string",
    minLength: 1,
    maxLength: LARGO_MAXIMO_DE_LA_REFERENCIA,
    description: `La constancia de la entrega: número de nota, de expediente o de mesa de entradas. ${AYUDA_SIN_PERSONAS}`,
  },
  version: { type: "integer", minimum: 1, description: "Versión del registro que se vio" },
} as const;

export const nuevaComunicacion = {
  type: "object",
  required: ["texto", "enviadaEn", "medio", "referencia", "version"],
  additionalProperties: false,
  properties: {
    ...camposDelEnvio,
    fotos: {
      type: "array",
      maxItems: MAXIMO_DE_FOTOS,
      description: "Las fotos que acompañan la comunicación, cada una con su huella",
      items: {
        type: "object",
        required: ["tipo", "contenido"],
        additionalProperties: false,
        properties: {
          tipo: { type: "string", enum: TIPOS_DE_FOTO },
          contenido: { type: "string", minLength: 4, pattern: "^[A-Za-z0-9+/]+={0,2}$", description: "Base64" },
        },
      },
    },
  },
} as const;

export const nuevaRespuesta = {
  type: "object",
  required: ["texto", "enviadaEn", "medio", "referencia", "version"],
  additionalProperties: false,
  properties: camposDelEnvio,
} as const;

/** Con la huella de un texto corto se prueban nombres: la ve quien ve el envío (Ley 25.326, art. 4; T1-498). */
const HUELLA_RESERVADA =
  "Prueba qué se envió. Reservada: no sale en la exportación sin los reservados, y la auditoría y el evento llevan un " +
  "compromiso con sal";

const constancia = {
  id: { type: "string" },
  texto: { type: "string" },
  textoHuella: { type: "string", description: `SHA-256 del texto enviado. ${HUELLA_RESERVADA}` },
  huella: {
    type: "string",
    description: `SHA-256 del conjunto enviado (el texto y cada foto o documento). ${HUELLA_RESERVADA}`,
  },
  enviadaEn: instante,
  medio: { type: "string", enum: MEDIOS_DE_PRESENTACION },
  referencia: { type: "string" },
  cumplimiento: {
    type: "string",
    enum: ["cumplido", "cumplido_tarde"],
    description: "`cumplido` si salió hasta el vencimiento; si no, `cumplido_tarde`",
  },
  registradaPor: { type: "string" },
  registradaEn: instante,
} as const;

/** La comunicación del pasivo en las respuestas. */
export const comunicacion = {
  type: ["object", "null"],
  description: "La comunicación a la AC con hora y constancia, si ya salió (REQ-AMB-007)",
  properties: {
    ...constancia,
    fotos: {
      type: "array",
      items: {
        type: "object",
        description: "Una foto enviada, en el almacén con bloqueo de objetos",
        properties: {
          clave: { type: "string" },
          version: { type: "string" },
          huella: { type: "string" },
          tipo: { type: "string" },
          tamano: { type: "integer" },
        },
      },
    },
    avisoVenceEn: { ...instante, description: "El vencimiento del aviso a la hora del envío" },
  },
} as const;

/** La respuesta del pedido en las respuestas HTTP. */
export const respuesta = {
  type: ["object", "null"],
  description: "La respuesta enviada a la AC con hora y constancia, si ya salió (REQ-AMB-017)",
  properties: {
    ...constancia,
    documentos: {
      type: "array",
      description: "Los documentos vinculados al pedido que salieron con la respuesta",
      items: {
        type: "object",
        properties: {
          documentoId: { type: "string" },
          clase: { type: "string", enum: CLASES_DE_DOCUMENTO_DE_PEDIDO },
          huella: { type: "string" },
        },
      },
    },
    venceEn: { ...instante, description: "El vencimiento del plazo a la hora del envío" },
  },
} as const;
