// Esquemas JSON de las rutas de la línea de base: validan la entrada (ajv de Fastify) y alimentan el OpenAPI que
// publica `apps/api` en `/api/openapi.json`.
import { TIPOS_DE_PASIVO } from "../dominio/catalogos.ts";
import { MAXIMO_DE_FOTOS } from "../dominio/lineaDeBase.ts";
import { EXTENSION_ESTIMADA, KM, type ReglaDeNumero } from "../dominio/numeros.ts";
import { AYUDA_SIN_PERSONAS } from "../dominio/textosEnLaAuditoria.ts";
import { ESTADOS_DE_VERSION, RESULTADOS_DE_ACTO } from "../dominio/versiones.ts";
import { presentacion } from "./esquemasDePresentaciones.ts";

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

/** Las altas que suben fotos: además, los rechazos que se arreglan mandando lo mismo otra vez (T1-665). */
export const erroresDeAltaConFotos = {
  ...erroresDeEscritura,
  409: problema("El archivo que hay en el almacén no es el de este envío: hay que volver a cargarlo"),
  422: problema("No cumple con la línea de base (`errores`), o la clave de idempotencia ya se usó con otro contenido"),
  503: problema("El mismo envío se está guardando (`envio-en-curso`): se reintenta igual"),
} as const;

/** El reintento de un envío ya guardado que quien lo mandó no puede ver más: un 2xx, para que la cola no lo repita. */
export const yaGuardado = {
  type: "null",
  description:
    "El mismo envío ya estaba guardado y hoy está en un ramal fuera del alcance de quien lo mandó: no se repite y no " +
    "se muestran sus datos",
} as const;

/** `Idempotency-Key` optativa: un UUID, como el que genera la cola de `@crm/ui`. Otra cosa, 400. */
export const conClaveDeIdempotencia = {
  type: "object",
  properties: {
    "idempotency-key": {
      type: "string",
      pattern: "^[0-9a-fA-F]{8}(-[0-9a-fA-F]{4}){3}-[0-9a-fA-F]{12}$",
      description: "UUID del envío, el mismo en cada reintento",
    },
  },
} as const;

export const AYUDA_IDEMPOTENCIA =
  "Con `Idempotency-Key`, el mismo envío otra vez no se repite ni sube otra copia de las fotos: contesta lo guardado, o 204 si ya no lo puede ver. " +
  "La clave es de quien la manda; con otro contenido, 422 `clave-de-idempotencia-usada`.";

const codigo = { type: "string", pattern: "^[a-z0-9][a-z0-9-]*$", maxLength: 60 } as const;

/** Los decimales y el máximo los controla el caso de uso (422), no el esquema, que daría 400 (T1-683). */
export const descripcionDeNumero = ({ falta, decimalesDeMas, demasiadoGrande }: ReglaDeNumero) =>
  `${[...new Set([falta, decimalesDeMas, demasiadoGrande])].join(". ")}. No se redondea: fuera de eso, 422`;

/** Un km de la entrada. */
export const km = { type: "number", minimum: 0, description: descripcionDeNumero(KM) } as const;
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

const descripcion = { type: "string", maxLength: 4000, description: AYUDA_SIN_PERSONAS } as const;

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
  descripcion: { type: ["string", "null"], maxLength: 4000, description: AYUDA_SIN_PERSONAS },
  extensionEstimadaM: { type: "number", exclusiveMinimum: 0, description: descripcionDeNumero(EXTENSION_ESTIMADA) },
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

// Versiones congeladas de la línea de base y acto de la AC (REQ-AMB-003).

export const nuevaVersion = {
  type: "object",
  required: ["linea"],
  additionalProperties: false,
  properties: { linea: codigo },
} as const;

export const filtroDeVersiones = {
  type: "object",
  additionalProperties: false,
  properties: { linea: codigo, ...paginado },
} as const;

export const nuevoActo = {
  type: "object",
  required: ["resultado", "fecha", "referencia", "version"],
  additionalProperties: false,
  properties: {
    resultado: { type: "string", enum: RESULTADOS_DE_ACTO },
    fecha: { ...fecha, description: "Fecha del acto de la AC" },
    referencia: {
      type: "string",
      minLength: 1,
      maxLength: 200,
      description: `Nota o resolución de la AC. ${AYUDA_SIN_PERSONAS}`,
    },
    observaciones: { type: ["string", "null"], maxLength: 4000, description: AYUDA_SIN_PERSONAS },
    version: { type: "integer", minimum: 1, description: "Versión del registro que se vio" },
  },
} as const;

const fotoCongelada = {
  type: "object",
  properties: {
    id: { type: "string" },
    huella: { type: "string" },
    clave: { type: "string" },
    version: { type: "string" },
    tomadaEn: { type: "string", format: "date-time" },
    posicion,
  },
} as const;

const congelado = {
  id: { type: "string" },
  ramal: { type: "string" },
  relevadoEl: { type: "string", format: "date" },
  version: { type: "integer" },
  fotos: { type: "array", items: fotoCongelada },
} as const;

const resumenDeVersion = {
  id: { type: "string" },
  empresaId: { type: "string" },
  linea: { type: "string" },
  numero: { type: "integer" },
  huella: { type: "string", description: "SHA-256 del JSON canónico del contenido" },
  estado: { type: "string", enum: ESTADOS_DE_VERSION },
  cantidadDePuntos: { type: "integer" },
  cantidadDePasivos: { type: "integer" },
  cantidadDeFotos: { type: "integer" },
  congeladaPor: { type: "string" },
  congeladaEn: { type: "string", format: "date-time" },
  presentadaEn: { type: ["string", "null"], format: "date-time" },
  conservarHasta: { type: "string", format: "date" },
  version: { type: "integer" },
} as const;

export const version = {
  type: "object",
  properties: {
    ...resumenDeVersion,
    acto: {
      type: ["object", "null"],
      properties: {
        id: { type: "string" },
        resultado: { type: "string", enum: RESULTADOS_DE_ACTO },
        fecha: { type: "string", format: "date" },
        referencia: { type: "string" },
        observaciones: { type: ["string", "null"] },
        registradoPor: { type: "string" },
        registradoEn: { type: "string", format: "date-time" },
      },
    },
    presentacion,
    contenido: {
      type: "object",
      description: "Lo congelado: con el JSON canónico de esto se calcula la huella",
      properties: {
        empresaId: { type: "string" },
        linea: { type: "string" },
        puntos: {
          type: "array",
          items: {
            type: "object",
            properties: { ...congelado, km: { type: "number" }, descripcion: { type: "string" } },
          },
        },
        pasivos: {
          type: "array",
          items: {
            type: "object",
            properties: {
              ...congelado,
              kmInicio: { type: "number" },
              kmFin: { type: "number" },
              tipo: { type: "string" },
              descripcion: { type: ["string", "null"] },
              extensionEstimadaM: { type: "number" },
            },
          },
        },
      },
    },
  },
} as const;

export const paginaDeVersiones = {
  type: "object",
  properties: {
    versiones: { type: "array", items: { type: "object", properties: resumenDeVersion } },
    siguiente: { type: ["string", "null"] },
  },
} as const;

// Exportación de los pasivos (REQ-AMB-002).

export const filtroDeExportacion = {
  type: "object",
  required: ["linea"],
  additionalProperties: false,
  properties: {
    linea: codigo,
    ramal: codigo,
    formato: { type: "string", enum: ["json", "csv"], default: "json" },
  },
} as const;

export const exportacionDePasivos = {
  type: "object",
  properties: {
    linea: { type: "string" },
    ramal: { type: ["string", "null"] },
    generadaEn: { type: "string", format: "date-time" },
    pasivos: { type: "array", items: pasivo },
  },
} as const;
