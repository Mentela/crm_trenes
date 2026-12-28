// Esquemas JSON de la presentación a la AC de la línea de base y del SGAS (REQ-AMB-003 y REQ-AMB-004): validan la
// entrada (ajv de Fastify) y alimentan el OpenAPI. Las reglas (fecha no futura, constancia) las aplica el dominio con
// un 422 por campo; acá solo la forma.
import { LARGO_MAXIMO_DE_LA_REFERENCIA, MEDIOS_DE_PRESENTACION } from "../dominio/presentaciones.ts";
import { AYUDA_SIN_PERSONAS } from "../dominio/textosEnLaAuditoria.ts";

export const nuevaPresentacion = {
  type: "object",
  required: ["presentadaEn", "medio", "referencia", "version"],
  additionalProperties: false,
  properties: {
    presentadaEn: {
      type: "string",
      maxLength: 40,
      description: "Cuándo se entregó a la AC: ISO 8601 con zona horaria, no futura",
    },
    medio: { type: "string", enum: MEDIOS_DE_PRESENTACION },
    referencia: {
      type: "string",
      minLength: 1,
      maxLength: LARGO_MAXIMO_DE_LA_REFERENCIA,
      description: `La constancia de la entrega: número de nota, de expediente o de mesa de entradas. ${AYUDA_SIN_PERSONAS}`,
    },
    documento: {
      type: ["object", "null"],
      required: ["tipo", "contenido"],
      additionalProperties: false,
      description: "El acuse de recibo de la AC, si se adjunta: PDF o imagen en base64",
      properties: {
        tipo: { type: "string", maxLength: 100, description: "application/pdf, image/jpeg o image/png" },
        contenido: { type: "string", minLength: 4, pattern: "^[A-Za-z0-9+/]+={0,2}$", description: "Base64" },
      },
    },
    version: { type: "integer", minimum: 1, description: "Versión del registro que se vio" },
  },
} as const;

/** La presentación en las respuestas: con su constancia y la huella de lo presentado. */
export const presentacion = {
  type: ["object", "null"],
  description: "La presentación a la AC con fecha y constancia, si ya se presentó",
  properties: {
    id: { type: "string" },
    presentadaEn: { type: "string", format: "date-time" },
    medio: { type: "string", enum: MEDIOS_DE_PRESENTACION },
    referencia: { type: "string" },
    huella: { type: "string", description: "SHA-256 de lo presentado" },
    documento: {
      type: ["object", "null"],
      description: "El acuse de recibo en el almacén con bloqueo de objetos",
      properties: {
        clave: { type: "string" },
        version: { type: "string" },
        huella: { type: "string" },
        tipo: { type: "string" },
        tamano: { type: "integer" },
      },
    },
    aTiempo: { type: "boolean", description: "Si se presentó antes de la TdP" },
    registradaPor: { type: "string" },
    registradaEn: { type: "string", format: "date-time" },
  },
} as const;
