// Esquemas JSON de las rutas de las evidencias, la verificación del expediente y las personas del suceso (T1-29): validan
// la entrada (ajv de Fastify) y alimentan el OpenAPI que publica `apps/api`. Las respuestas declaran todas sus
// propiedades y nada más: lo que no está acá no sale. Ninguna respuesta tiene el nombre, el documento, el domicilio, el
// contacto ni las lesiones de una persona (Ley 25.326; su lectura auditada es T1-87).
import { ROLES_DE_PERSONA } from "../dominio/personas.ts";
import { esquemaDeProblema } from "./esquemas.ts";

const problema = (description: string) => ({ description, ...esquemaDeProblema });

export const erroresDeLectura = {
  400: problema("Consulta mal formada"),
  401: problema("Sin token o token inválido"),
  403: problema("Ningún rol permite leer"),
  404: problema("No existe, o el suceso es de otra empresa, línea o ramal"),
} as const;

export const erroresDeVerificacion = {
  ...erroresDeLectura,
  409: problema(
    "Ya hay una verificación de este suceso en curso (`verificacion-en-curso`), o esta perdió su candado por vencimiento " +
      "antes de terminar y no se auditó (`verificacion-vencida`)",
  ),
  422: problema("El expediente pasa el tope de archivos o de bytes de una verificación (`verificacion-excede-tope`)"),
  429: problema(
    "El servidor ya tiene el tope de verificaciones en curso a la vez, en total o del usuario (`demasiadas-verificaciones`)",
  ),
  503: problema("El almacén de evidencias no está configurado"),
} as const;

export const erroresDeEscritura = {
  400: problema("Entrada mal formada"),
  401: problema("Sin token o token inválido"),
  403: problema("Ningún rol permite escribir"),
  404: problema("No existe, o el suceso es de otra empresa, línea o ramal"),
  422: problema("Datos inválidos (todo en `errores`)"),
} as const;

export const erroresDeCarga = {
  ...erroresDeEscritura,
  409: problema(
    "Ya existe un archivo con esa clave, o la subida tardó tanto que la carga ya se concilió como huérfana o fallida " +
      "(`carga-conciliada`, T1-334): hay que volver a cargarla",
  ),
  413: problema("El archivo o el cuerpo superan el tamaño máximo de archivo"),
  415: problema("Tipo de archivo no permitido o que no coincide con su contenido"),
  429: problema(
    "Límite de cargas del usuario en el suceso: en la ventana (`demasiadas-cargas-de-evidencia`) o en total " +
      "(`tope-de-cargas-del-suceso`)",
  ),
  503: problema("El almacén de evidencias no está configurado"),
} as const;

const textoONulo = { type: ["string", "null"] } as const;
const codigo = { type: "string", pattern: "^[a-z0-9][a-z0-9-]*$", maxLength: 60 } as const;
const idDe = (prefijo: string) => ({ type: "string", pattern: `^${prefijo}_[0-9a-f-]{36}$`, maxLength: 60 }) as const;

export const parametroDeEvidencia = { type: "object", required: ["id"], properties: { id: idDe("evi") } } as const;

export const nuevaEvidencia = {
  type: "object",
  required: ["archivo", "capturadaEn"],
  additionalProperties: false,
  properties: {
    archivo: {
      type: "object",
      required: ["tipo", "contenido"],
      additionalProperties: false,
      description: "El archivo en base64; el almacén coteja el tipo con el contenido",
      properties: {
        tipo: { type: "string", maxLength: 100, description: "image/jpeg, image/png o application/pdf" },
        contenido: { type: "string", minLength: 4, pattern: "^[A-Za-z0-9+/]+={0,2}$", description: "Base64" },
      },
    },
    capturadaEn: {
      type: "string",
      minLength: 1,
      maxLength: 40,
      description: "ISO 8601 con zona horaria: cuándo se capturó; no puede estar en el futuro",
    },
    origenDeCaptura: {
      type: ["string", "null"],
      enum: ["dispositivo", "declarada", null],
      description: "dispositivo si la hora la registró el equipo; declarada (por omisión) si la dice quien la carga",
    },
    autor: {
      type: ["string", "null"],
      maxLength: 200,
      description: "Quién la produjo, como identificador (dispositivo:camara-12); por omisión, quien la carga",
    },
    nombreDeArchivo: {
      type: ["string", "null"],
      maxLength: 255,
      description:
        "Nombre del archivo. No debe llevar datos personales (Ley 25.326): no sale de la respuesta, pero se guarda " +
        "tal cual (la auditoría guarda solo su largo)",
    },
    descripcion: {
      type: ["string", "null"],
      maxLength: 4000,
      description:
        "Qué muestra la evidencia. No debe llevar datos personales (Ley 25.326): testigos, víctimas y lesiones se " +
        "cargan como personas del suceso, en la tabla reservada (la auditoría guarda solo su largo)",
    },
  },
} as const;

const propiedadesDeLaEvidencia = {
  id: { type: "string" },
  sucesoId: { type: "string" },
  clave: { type: "string", description: "Clave en el almacén con bloqueo de objetos" },
  version: { type: "string", description: "Versión del objeto: con la clave, identifica el contenido exacto" },
  huella: { type: "string", description: "SHA-256 del archivo, en hexadecimal" },
  tipo: { type: "string" },
  tamano: { type: "integer" },
  nombreDeArchivo: textoONulo,
  descripcion: textoONulo,
  autor: { type: "string" },
  capturadaEn: { type: "string" },
  origenDeCaptura: { type: "string", enum: ["archivo", "dispositivo", "declarada"] },
  cargadaPor: { type: "string" },
  cargadaEn: { type: "string" },
} as const;

export const evidencia = { type: "object", properties: propiedadesDeLaEvidencia } as const;

export const evidenciasDelSuceso = {
  type: "object",
  properties: {
    sucesoId: { type: "string" },
    evidencias: { type: "array", items: evidencia },
    siguiente: { type: "string", description: "Solo si hay otra página: el `despuesDe` para pedirla" },
  },
} as const;

export const filtroDeEvidenciasDelSuceso = {
  type: "object",
  additionalProperties: false,
  properties: {
    despuesDe: { type: "string", maxLength: 60, description: "Id de la última de la página anterior" },
    limite: { type: "integer", minimum: 1, maximum: 200 },
  },
} as const;

export const filtroDeEvidencias = {
  type: "object",
  additionalProperties: false,
  properties: {
    linea: codigo,
    ramal: codigo,
    despuesDe: { type: "string", maxLength: 60, description: "Id de la última de la página anterior" },
    limite: { type: "integer", minimum: 1, maximum: 200 },
  },
} as const;

export const paginaDeEvidencias = {
  type: "object",
  properties: {
    evidencias: {
      type: "array",
      items: {
        type: "object",
        properties: {
          ...propiedadesDeLaEvidencia,
          numero: { type: "string" },
          linea: { type: "string" },
          ramal: { type: "string" },
        },
      },
    },
    siguiente: textoONulo,
  },
} as const;

const ESTADOS = ["integra", "alterada", "faltante"];

export const verificacionDelExpediente = {
  type: "object",
  properties: {
    sucesoId: { type: "string" },
    verificadaEn: { type: "string" },
    integro: { type: "boolean", description: "Todas las huellas coinciden y todos los archivos están" },
    evidencias: {
      type: "array",
      items: {
        type: "object",
        properties: {
          id: { type: "string" },
          huella: { type: "string", description: "La huella registrada" },
          estado: { type: "string", enum: ESTADOS },
        },
      },
    },
    documentos: {
      type: "array",
      description: "Cada versión de cada documento, sin su huella",
      items: {
        type: "object",
        properties: {
          documentoId: { type: "string" },
          tipo: { type: "string" },
          version: { type: "integer" },
          estado: { type: "string", enum: ESTADOS },
        },
      },
    },
  },
} as const;

const datoReservado = (maxLength: number, description: string) =>
  ({
    type: ["string", "null"],
    maxLength,
    description: `${description}. Reservado: solo sale por la lectura auditada con el rol de datos reservados`,
  }) as const;

export const nuevaPersona = {
  type: "object",
  required: ["rol"],
  additionalProperties: false,
  properties: {
    rol: { type: "string", enum: [...ROLES_DE_PERSONA] },
    nombre: datoReservado(200, "Nombre y apellido"),
    documento: datoReservado(40, "Tipo y número de documento"),
    legajo: datoReservado(40, "Legajo, si es personal propio"),
    domicilio: datoReservado(400, "Domicilio"),
    contacto: datoReservado(400, "Teléfono u otro contacto"),
    lesiones: datoReservado(4000, "Lesiones"),
  },
} as const;

export const personaRegistrada = {
  type: "object",
  properties: {
    id: { type: "string" },
    sucesoId: { type: "string" },
    rol: { type: "string" },
    registradaEn: { type: "string" },
  },
} as const;

export const cantidadDePersonas = {
  type: "object",
  properties: {
    sucesoId: { type: "string" },
    testigos: { type: "integer" },
    victimas: { type: "integer" },
    lesiones: { type: "integer", description: "Personas con lesiones registradas" },
  },
} as const;
