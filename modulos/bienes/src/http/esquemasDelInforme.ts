// Esquemas JSON de las rutas de las observaciones y discrepancias (REQ-BIE-005) y del cierre del informe conjunto
// (REQ-BIE-003): validan la forma de la entrada y alimentan el OpenAPI. Las reglas (qué falta, la huella, la hora de
// captura, los bienes sin relevar, la única oportunidad) las aplica el dominio, con todas las faltas juntas en un 422.
// Solo el documento del informe (`documentoDelInforme`) lleva la identidad de los ocupantes, leída por T1-88: los
// demás esquemas de salida no tienen el campo y fast-json-stringify descarta lo que no declaran.
import { MAXIMO_DE_FOTOS } from "../dominio/observacion.ts";
import { MOTIVO_MAXIMO } from "../dominio/ocupacion.ts";
import { EXISTENCIAS } from "../dominio/relevamiento.ts";
import { AYUDA_RESERVADO, AYUDA_SIN_PERSONAS } from "../dominio/textosEnLaAuditoria.ts";
import { esquemaDeProblema } from "./esquemas.ts";
import { ocupacion, relevamiento } from "./esquemasDeRelevamiento.ts";

const problema = (description: string) => ({ description, ...esquemaDeProblema });
const codigo = { type: "string", pattern: "^[a-z0-9][a-z0-9-]*$", maxLength: 60 } as const;
const textoONulo = (maxLength: number, description?: string) =>
  ({ type: ["string", "null"], maxLength, ...(description ? { description } : {}) }) as const;

// ---------------------------------------------------------------------------------------------------------------------
// Observaciones (REQ-BIE-005)

export const erroresDeLecturaDeObservaciones = {
  401: problema("Sin token o token inválido"),
  403: problema("Ningún rol permite leer"),
  404: problema("No existe o su bien es de otra empresa, línea o ramal"),
} as const;

export const erroresDeEscrituraDeObservaciones = {
  400: problema("Entrada mal formada"),
  401: problema("Sin token o token inválido"),
  403: problema("Ningún rol permite escribir"),
  404: problema("El bien o la observación están fuera del alcance del usuario"),
  422: problema(
    "No cumple con las reglas de la observación (todas las faltas en `errores`, también las del archivo de cada " +
      "foto o pasar el tope de fotos), la huella que mandó el cliente no es la del archivo (`huella-no-coincide`), " +
      "el bien no es transferido, el informe inicial de su línea ya se cerró (contrato 6.3.5), el bien ya tiene " +
      "todas las observaciones que admite (`tope-de-observaciones`), o la foto reenviada no es del tipo de su " +
      "intención pendiente",
  ),
} as const;

const fotoDeEntrada = {
  type: "object",
  additionalProperties: false,
  properties: {
    // T1-135: el cuerpo entero lo acota el `bodyLimit` de la ruta (el tamaño máximo de un archivo en base64).
    contenido: {
      type: ["string", "null"],
      contentEncoding: "base64",
      description: "El archivo de la foto en base64 (JPEG o PNG): el servidor calcula su SHA-256",
    },
    tipo: textoONulo(100, "Tipo del archivo: image/jpeg o image/png (se coteja con el contenido)"),
    huella: textoONulo(
      64,
      "Opcional: la SHA-256 que calculó el cliente, en hexadecimal. Si no coincide con la del servidor, 422",
    ),
    nombre: textoONulo(300, `Nombre del archivo. ${AYUDA_RESERVADO}`),
    autor: textoONulo(300, `Quién tomó la foto. ${AYUDA_RESERVADO}`),
    capturadaEn: textoONulo(40, "Hora de captura (no la de carga), ISO 8601 con zona horaria"),
  },
} as const;

const fotosDeEntrada = { type: ["array", "null"], maxItems: MAXIMO_DE_FOTOS, items: fotoDeEntrada } as const;

export const nuevaObservacion = {
  type: "object",
  required: ["bienId"],
  additionalProperties: false,
  description: "La empresa no va: es la del usuario autenticado, que tiene que ser la del bien.",
  properties: {
    bienId: { type: "string", maxLength: 60 },
    texto: textoONulo(4000, `Qué se observa del estado del bien (contrato 6.1.3). ${AYUDA_SIN_PERSONAS}`),
    datoDelAnexo: {
      type: ["object", "null"],
      additionalProperties: false,
      description: "El dato del anexo del PBCP que la observación contradice",
      properties: {
        campo: textoONulo(200, `Qué dato del anexo (por ejemplo, «estado»). ${AYUDA_SIN_PERSONAS}`),
        valor: textoONulo(2000, `Qué dice el anexo. ${AYUDA_SIN_PERSONAS}`),
      },
    },
    pideDesafectacion: {
      type: ["boolean", "null"],
      description: "Contrato 6.1.3: si pide la desafectación del bien por no servir",
    },
    fotos: fotosDeEntrada,
  },
} as const;

export const fotosNuevas = {
  type: "object",
  required: ["fotos"],
  additionalProperties: false,
  properties: { fotos: { ...fotosDeEntrada, type: "array" } },
} as const;

export const observacion = {
  type: "object",
  required: [
    "id",
    "bienId",
    "empresaId",
    "texto",
    "datoDelAnexo",
    "pideDesafectacion",
    "fotos",
    "registradaPor",
    "registradaEn",
  ],
  additionalProperties: false,
  properties: {
    id: { type: "string" },
    bienId: { type: "string" },
    empresaId: { type: "string" },
    texto: { type: "string" },
    datoDelAnexo: {
      type: "object",
      required: ["campo", "valor"],
      additionalProperties: false,
      properties: { campo: { type: "string" }, valor: { type: "string" } },
    },
    pideDesafectacion: { type: "boolean" },
    fotos: {
      type: "array",
      items: {
        type: "object",
        required: ["id", "huella", "nombre", "autor", "capturadaEn", "registradaPor", "registradaEn"],
        additionalProperties: false,
        properties: {
          id: { type: "string" },
          huella: { type: "string", description: "SHA-256 del archivo" },
          nombre: { type: "string" },
          autor: { type: "string" },
          capturadaEn: { type: "string", format: "date-time" },
          registradaPor: { type: "string" },
          registradaEn: { type: "string", format: "date-time" },
        },
      },
    },
    registradaPor: { type: "string" },
    registradaEn: { type: "string", format: "date-time" },
  },
} as const;

export const filtroDeObservaciones = {
  type: "object",
  additionalProperties: false,
  properties: {
    bienId: { type: "string", maxLength: 60 },
    linea: codigo,
    ramal: codigo,
    despuesDe: { type: "string", maxLength: 60 },
    limite: { type: "integer", minimum: 1, maximum: 200 },
  },
} as const;

export const paginaDeObservaciones = {
  type: "object",
  required: ["observaciones", "siguiente"],
  additionalProperties: false,
  properties: {
    observaciones: { type: "array", items: observacion },
    siguiente: { type: ["string", "null"], description: "`despuesDe` de la página siguiente" },
  },
} as const;

// ---------------------------------------------------------------------------------------------------------------------
// Informe conjunto (REQ-BIE-003)

const motivo = {
  type: "string",
  maxLength: MOTIVO_MAXIMO,
  description: `Para qué se lee la identidad de los ocupantes (obligatorio). Cada lectura queda en la auditoría (T1-88). ${AYUDA_RESERVADO}`,
} as const;

export const pedidoDeCierre = {
  type: "object",
  required: ["linea", "motivo"],
  additionalProperties: false,
  description: "La empresa no va: es la del usuario autenticado.",
  properties: { linea: codigo, motivo },
} as const;

export const pedidoDeDocumento = {
  type: "object",
  required: ["motivo"],
  additionalProperties: false,
  properties: { motivo },
} as const;

const camposDelResumen = {
  id: { type: "string" },
  empresaId: { type: "string" },
  linea: { type: "string" },
  bienes: { type: "integer", description: "Bienes transferidos del informe" },
  enDiscrepancia: { type: "integer", description: "Bienes con alguna observación (contrato 6.1.5)" },
  cerradoPor: { type: "string" },
  cerradoEn: { type: "string", format: "date-time" },
} as const;

const requeridosDelResumen = ["id", "empresaId", "linea", "bienes", "enDiscrepancia", "cerradoPor", "cerradoEn"];

export const resumenDelInforme = {
  type: "object",
  required: requeridosDelResumen,
  additionalProperties: false,
  properties: camposDelResumen,
} as const;

const informeCon = (ocupacionDelInforme: object) =>
  ({
    type: "object",
    required: [...requeridosDelResumen, "contenido"],
    additionalProperties: false,
    properties: {
      ...camposDelResumen,
      contenido: {
        type: "object",
        required: ["bienes"],
        additionalProperties: false,
        properties: {
          bienes: {
            type: "array",
            items: {
              type: "object",
              required: [
                "bienId",
                "tipo",
                "descripcion",
                "ramal",
                "existencia",
                "relevamiento",
                "enDiscrepancia",
                "observaciones",
                "ocupaciones",
              ],
              additionalProperties: false,
              properties: {
                bienId: { type: "string" },
                tipo: { type: "string" },
                descripcion: { type: "string" },
                ramal: { type: ["string", "null"] },
                existencia: { type: "string", enum: EXISTENCIAS },
                relevamiento: { ...relevamiento, type: ["object", "null"] },
                enDiscrepancia: { type: "boolean", description: "Asentado en el informe (contrato 6.1.5)" },
                observaciones: { type: "array", items: observacion },
                ocupaciones: { type: "array", items: ocupacionDelInforme },
              },
            },
          },
        },
      },
    },
  }) as const;

/** El informe guardado: sin la identidad de los ocupantes. */
export const informeConjunto = informeCon(ocupacion);

/** El documento para el Concedente: cada ocupación con la identidad leída por T1-88. */
export const documentoDelInforme = informeCon({
  ...ocupacion,
  required: [...ocupacion.required, "identidad"],
  properties: {
    ...ocupacion.properties,
    identidad: textoONulo(1000, "Identidad del ocupante (dato personal, Ley 25.326); null si no se cargó"),
  },
});

export const filtroDeInformes = {
  type: "object",
  additionalProperties: false,
  properties: {
    linea: codigo,
    despuesDe: { type: "string", maxLength: 60 },
    limite: { type: "integer", minimum: 1, maximum: 200 },
  },
} as const;

export const paginaDeInformes = {
  type: "object",
  required: ["informes", "siguiente"],
  additionalProperties: false,
  properties: {
    informes: { type: "array", items: resumenDelInforme },
    siguiente: { type: ["string", "null"], description: "`despuesDe` de la página siguiente" },
  },
} as const;

export const erroresDeLecturaDelInforme = {
  401: problema("Sin token o token inválido"),
  403: problema("Ningún rol permite leer"),
  404: problema("No existe o es de otra empresa o línea"),
} as const;

export const erroresDelDocumento = {
  400: problema("Entrada mal formada"),
  401: problema("Sin token o token inválido"),
  403: problema("Sin el rol de datos reservados, o ningún rol permite leer"),
  404: problema("No existe o es de otra empresa o línea"),
  422: problema("Falta el motivo de la lectura de las identidades"),
} as const;

export const erroresDelCierre = {
  400: problema("Entrada mal formada"),
  401: problema("Sin token o token inválido"),
  403: problema("Sin el rol de datos reservados, o ningún rol permite escribir: el informe no se genera"),
  404: problema("La línea está fuera del alcance del usuario (el informe es de la línea entera)"),
  409: problema("El informe inicial de la línea ya está cerrado"),
  422: problema("Hay bienes «no relevados» (cada uno en `errores`), la línea no tiene bienes, o falta el motivo"),
} as const;
