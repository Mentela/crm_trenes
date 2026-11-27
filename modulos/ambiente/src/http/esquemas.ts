// Esquemas JSON de las rutas de la línea de base: validan la entrada (ajv de Fastify) y alimentan el OpenAPI que
// publica `apps/api` en `/api/openapi.json`.
import { TIPOS_DE_PASIVO } from "../dominio/catalogos.ts";
import { MAXIMO_DE_FOTOS } from "../dominio/lineaDeBase.ts";

/** El problem+json (RFC 9457) de toda respuesta de error; igual al de `apps/api/src/problema.ts`. */
export const esquemaDeProblema = {
  type: "object",
  required: ["type", "title", "status", "codigo"],
  properties: {
    type: { type: "string" },
    title: { type: "string" },
    status: { type: "integer" },
    detail: { type: "string" },
    instance: { type: "string" },
    codigo: { type: "string" },
    traceId: { type: "string" },
    errores: {
      type: "array",
      items: {
        type: "object",
        required: ["campo", "mensaje"],
        properties: { campo: { type: "string" }, mensaje: { type: "string" } },
      },
    },
  },
} as const;

const problema = (description: string) => ({ description, ...esquemaDeProblema });

export const erroresDeLectura = {
  401: problema("Sin token o token inválido"),
  403: problema("Ningún rol permite leer"),
  404: problema("No existe o es de otra empresa, línea o ramal"),
} as const;

export const erroresDeEscritura = {
  400: problema("Entrada mal formada"),
  401: problema("Sin token o token inválido"),
  403: problema("Ningún rol permite escribir"),
  404: problema("No existe, o la línea o el ramal están fuera del alcance del usuario"),
  409: problema("Otra persona lo cambió (versión vieja)"),
  413: problema("Fotos demasiado grandes"),
  415: problema("Tipo de foto no permitido"),
  422: problema("No cumple con la línea de base (todas las faltas en `errores`)"),
} as const;

const codigo = { type: "string", pattern: "^[a-z0-9][a-z0-9-]*$", maxLength: 60 } as const;
const km = { type: "number", minimum: 0 } as const;
const fecha = { type: "string", pattern: "^\\d{4}-\\d{2}-\\d{2}$" } as const;
const posicion = {
  type: "object",
  required: ["lat", "lon"],
  additionalProperties: false,
  properties: { lat: { type: "number" }, lon: { type: "number" } },
} as const;

/** Una foto en el cuerpo JSON: el contenido en base64 y lo que mandó el dispositivo que la tomó. */
const fotoNueva = {
  type: "object",
  required: ["tipo", "contenido"],
  additionalProperties: false,
  properties: {
    tipo: { type: "string", maxLength: 100, description: "image/jpeg o image/png" },
    contenido: { type: "string", minLength: 4, pattern: "^[A-Za-z0-9+/]+={0,2}$", description: "Base64" },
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

const fotos = { type: "array", items: fotoNueva, maxItems: MAXIMO_DE_FOTOS } as const;

export const parametroId = {
  type: "object",
  required: ["id"],
  properties: { id: { type: "string", maxLength: 100 } },
} as const;

const paginado = {
  despuesDe: { type: "string", maxLength: 100, description: "Id del último de la página anterior" },
  limite: { type: "integer", minimum: 1, maximum: 200, default: 50 },
} as const;

export const filtroDePuntos = {
  type: "object",
  additionalProperties: false,
  properties: { linea: codigo, ramal: codigo, ...paginado },
} as const;

export const filtroDePasivos = {
  type: "object",
  additionalProperties: false,
  properties: { linea: codigo, ramal: codigo, tipo: { type: "string", enum: TIPOS_DE_PASIVO }, ...paginado },
} as const;

const descripcion = { type: "string", maxLength: 4000 } as const;

export const nuevoPunto = {
  type: "object",
  required: ["linea", "ramal", "km", "descripcion", "relevadoEl", "fotos"],
  additionalProperties: false,
  properties: { linea: codigo, ramal: codigo, km, descripcion, relevadoEl: fecha, fotos },
} as const;

export const cambiosDePunto = {
  type: "object",
  required: ["version"],
  additionalProperties: false,
  properties: {
    version: { type: "integer", minimum: 1 },
    linea: codigo,
    ramal: codigo,
    km,
    descripcion,
    relevadoEl: fecha,
  },
} as const;

const camposDePasivo = {
  linea: codigo,
  ramal: codigo,
  kmInicio: km,
  kmFin: km,
  tipo: { type: "string", enum: TIPOS_DE_PASIVO },
  descripcion: { type: ["string", "null"], maxLength: 4000 },
  extensionEstimadaM: { type: "number", exclusiveMinimum: 0 },
  relevadoEl: fecha,
} as const;

export const nuevoPasivo = {
  type: "object",
  required: ["linea", "ramal", "kmInicio", "kmFin", "tipo", "extensionEstimadaM", "relevadoEl", "fotos"],
  additionalProperties: false,
  properties: { ...camposDePasivo, fotos },
} as const;

export const cambiosDePasivo = {
  type: "object",
  required: ["version"],
  additionalProperties: false,
  properties: { version: { type: "integer", minimum: 1 }, ...camposDePasivo },
} as const;

// Respuestas.

const coordenadas = {
  type: ["object", "null"],
  description: "Derivadas de la red a la fecha del relevamiento; null si la red ya no permite derivarlas",
  properties: {
    wgs84: posicion,
    posgar07: {
      type: "object",
      properties: {
        x: { type: "number" },
        y: { type: "number" },
        faja: { type: "integer" },
        epsg: { type: "integer" },
      },
    },
  },
} as const;

const foto = {
  type: "object",
  properties: {
    id: { type: "string" },
    clave: { type: "string" },
    version: { type: "string" },
    huella: { type: "string", description: "SHA-256 del contenido, en hexadecimal" },
    tipo: { type: "string" },
    tamano: { type: "integer" },
    tomadaEn: { type: "string", format: "date-time", description: "Hora de captura, no de carga" },
    posicion,
    origenFecha: { type: "string", enum: ["archivo", "dispositivo"] },
    origenPosicion: { type: "string", enum: ["archivo", "dispositivo"] },
  },
} as const;

const registro = {
  id: { type: "string" },
  empresaId: { type: "string" },
  linea: { type: "string" },
  ramal: { type: "string" },
  relevadoEl: { type: "string", format: "date" },
  conservarHasta: { type: "string", format: "date", description: "Fin de la concesión más 10 años" },
  version: { type: "integer" },
} as const;

const detalle = {
  registradoPor: { type: "string" },
  registradoEn: { type: "string", format: "date-time" },
  actualizadoEn: { type: "string", format: "date-time" },
  fotos: { type: "array", items: foto },
} as const;

const datosDePunto = { ...registro, km: { type: "number" }, descripcion: { type: "string" } } as const;

export const punto = {
  type: "object",
  properties: { ...datosDePunto, ...detalle, coordenadas },
} as const;

export const paginaDePuntos = {
  type: "object",
  properties: {
    puntos: {
      type: "array",
      items: { type: "object", properties: { ...datosDePunto, cantidadDeFotos: { type: "integer" } } },
    },
    siguiente: { type: ["string", "null"] },
  },
} as const;

const datosDePasivo = {
  ...registro,
  kmInicio: { type: "number" },
  kmFin: { type: "number" },
  tipo: { type: "string", enum: TIPOS_DE_PASIVO },
  descripcion: { type: ["string", "null"] },
  extensionEstimadaM: { type: "number" },
} as const;

export const pasivo = {
  type: "object",
  properties: { ...datosDePasivo, ...detalle, coordenadasInicio: coordenadas, coordenadasFin: coordenadas },
} as const;

export const paginaDePasivos = {
  type: "object",
  properties: {
    pasivos: {
      type: "array",
      items: { type: "object", properties: { ...datosDePasivo, cantidadDeFotos: { type: "integer" } } },
    },
    siguiente: { type: ["string", "null"] },
  },
} as const;
