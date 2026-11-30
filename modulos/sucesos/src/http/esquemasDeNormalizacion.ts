// Esquemas JSON de las rutas del inicio de los trabajos y la normalización (T1-28): validan la entrada (ajv de
// Fastify) y alimentan el OpenAPI que publica `apps/api`. Las respuestas declaran todas sus propiedades.
import { esquemaDeProblema } from "./esquemas.ts";

const problema = (description: string) => ({ description, ...esquemaDeProblema });

export const erroresDeLecturaDeNormalizacion = {
  400: problema("Consulta mal formada"),
  401: problema("Sin token o token inválido"),
  403: problema("Ningún rol permite leer"),
  404: problema("No existe, todavía no se normalizó, o el suceso es de otra empresa, línea o ramal"),
  422: problema("Un filtro de fecha no es un instante válido"),
} as const;

export const erroresDeEscrituraDeNormalizacion = {
  400: problema("Entrada mal formada"),
  401: problema("Sin token o token inválido"),
  403: problema("Ningún rol permite escribir"),
  404: problema("No existe, o el suceso es de otra empresa, línea o ramal"),
  409: problema(
    "Versión vieja, ya registrado, el suceso no interrumpe o no está informado, o falta el inicio de los trabajos",
  ),
  422: problema("Hora inválida, a futuro o anterior a su base, o falta resolver la precaución de velocidad"),
} as const;

const textoONulo = { type: ["string", "null"] } as const;
const instante = { type: "string", minLength: 1, maxLength: 40, description: "ISO 8601 con zona horaria" } as const;
const instanteDeFiltro = {
  type: "string",
  maxLength: 40,
  pattern: "^\\d{4}-\\d{2}-\\d{2}(T\\d{2}:\\d{2}(:\\d{2}(\\.\\d{1,6})?)?(Z|[+-]\\d{2}:\\d{2}))?$",
  description: "ISO 8601 con zona horaria",
} as const;
const codigo = { type: "string", pattern: "^[a-z0-9][a-z0-9-]*$", maxLength: 60 } as const;
const version = {
  type: "integer",
  minimum: 1,
  description: "Versión del suceso que se editó (409 si cambió)",
} as const;

export const parametroDeNormalizacion = {
  type: "object",
  required: ["id"],
  properties: { id: { type: "string", pattern: "^nor_[0-9a-f-]{36}$", maxLength: 60 } },
} as const;

export const nuevoInicioDeTrabajos = {
  type: "object",
  required: ["inicioTrabajos", "version"],
  additionalProperties: false,
  properties: {
    inicioTrabajos: { ...instante, description: "Hora en que empezaron los trabajos de restitución (técnico 8.3.1)" },
    version,
  },
} as const;

export const nuevaNormalizacion = {
  type: "object",
  required: ["normalizadoEn", "version"],
  additionalProperties: false,
  properties: {
    normalizadoEn: { ...instante, description: "Hora real en que se restableció la circulación (contrato 7.6.4.1)" },
    boletinDePrecaucion: {
      type: ["string", "null"],
      maxLength: 60,
      description: "Número del boletín de precaución de velocidad emitido por los daños en la vía (anexo IV 5.2)",
    },
    sinPrecaucion: {
      type: ["object", "null"],
      required: ["fundamento"],
      additionalProperties: false,
      description: "Constancia fundada de que la vía no exige limitar velocidad o carga (anexo IV 5.2)",
      properties: { fundamento: { type: "string", maxLength: 4000 } },
    },
    version,
  },
} as const;

const relojCumplido = {
  type: ["object", "null"],
  properties: {
    vence: { type: "string" },
    cumplidoEn: { type: "string" },
    estado: { type: "string", enum: ["cumplido", "cumplido_tarde"] },
  },
} as const;

export const inicioDeTrabajosRegistrado = {
  type: "object",
  properties: {
    sucesoId: { type: "string" },
    inicioTrabajos: { type: "string" },
    version: { type: "integer" },
    restitucion: { ...relojCumplido, description: "Reloj de restitución (técnico 8.3.1), si el suceso lo abre" },
  },
} as const;

export const normalizacion = {
  type: "object",
  properties: {
    id: { type: "string" },
    sucesoId: { type: "string" },
    numero: { type: "string" },
    linea: { type: "string" },
    ramal: { type: "string" },
    normalizadoEn: { type: "string" },
    interrupcion: {
      type: ["object", "null"],
      description: "Del suceso a la normalización, si interrumpió la circulación",
      properties: { desde: { type: "string" }, hasta: { type: "string" }, minutos: { type: "integer" } },
    },
    danosEnLaVia: { type: "boolean" },
    boletinDePrecaucion: textoONulo,
    fundamentoSinPrecaucion: textoONulo,
    restablecimiento: { ...relojCumplido, description: "Reloj objetivo de restablecimiento (contrato 7.6.4.1)" },
    version: { type: "integer", description: "Versión del suceso" },
    registradoPor: { type: "string" },
    registradoEn: { type: "string" },
  },
} as const;

const filtroComun = {
  linea: codigo,
  ramal: codigo,
  desde: { ...instanteDeFiltro, description: "Normalizadas desde este instante (inclusive)" },
  hasta: { ...instanteDeFiltro, description: "Normalizadas antes de este instante" },
} as const;

export const filtroDeNormalizaciones = {
  type: "object",
  additionalProperties: false,
  properties: {
    ...filtroComun,
    despuesDe: { type: "string", maxLength: 60, description: "Id de la última de la página anterior" },
    limite: { type: "integer", minimum: 1, maximum: 200 },
  },
} as const;

export const paginaDeNormalizaciones = {
  type: "object",
  properties: { normalizaciones: { type: "array", items: normalizacion }, siguiente: textoONulo },
} as const;

export const filtroDeInterrupciones = {
  type: "object",
  additionalProperties: false,
  properties: filtroComun,
} as const;

export const interrupcionesPorRamal = {
  type: "object",
  properties: {
    ramales: {
      type: "array",
      items: {
        type: "object",
        properties: {
          linea: { type: "string" },
          ramal: { type: "string" },
          interrupciones: { type: "integer" },
          minutos: { type: "integer", description: "Suma de la duración de las interrupciones" },
        },
      },
    },
  },
} as const;
