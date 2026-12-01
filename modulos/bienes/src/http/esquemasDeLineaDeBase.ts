// Esquemas JSON de las rutas del inventario inicial firmado en el Acta de TdP (REQ-BIE-006) y de la línea de base de
// los dos primeros años con los reclamos de la AC (REQ-BIE-007): validan la forma de la entrada y alimentan el OpenAPI.
// Las reglas (las tres firmas, las fechas, el informe cerrado, la calificación del 9.6.7) las aplica el dominio, con
// todas las faltas juntas en un 422.
import { ESTADOS_DE_BIEN } from "../dominio/bienes.ts";
import { CALIFICACIONES_DE_RECLAMO, PARTES_DEL_ACTA } from "../dominio/lineaDeBase.ts";
import { EXISTENCIAS } from "../dominio/relevamiento.ts";
import { esquemaDeProblema } from "./esquemas.ts";
import { informeConjunto } from "./esquemasDelInforme.ts";

const problema = (description: string) => ({ description, ...esquemaDeProblema });
const codigo = { type: "string", pattern: "^[a-z0-9][a-z0-9-]*$", maxLength: 60 } as const;
const fecha = { type: "string", pattern: "^\\d{4}-\\d{2}-\\d{2}$", description: "AAAA-MM-DD" } as const;
const textoONulo = (maxLength: number, description?: string) =>
  ({ type: ["string", "null"], maxLength, ...(description ? { description } : {}) }) as const;
const estadoONulo = { type: ["string", "null"], enum: [...ESTADOS_DE_BIEN, null] } as const;

// ---------------------------------------------------------------------------------------------------------------------
// Inventario inicial (REQ-BIE-006)

export const pedidoDeCongelamiento = {
  type: "object",
  required: ["linea"],
  additionalProperties: false,
  description: "La empresa no va: es la del usuario autenticado.",
  properties: {
    linea: codigo,
    fechaDelActa: textoONulo(10, "AAAA-MM-DD del Acta de TdP: desde ahí corren los 2 años del contrato 9.6.7"),
    referenciaDelActa: textoONulo(300, "Número o identificación del acta"),
    firmas: {
      type: ["array", "null"],
      maxItems: 10,
      description: "Contrato 5.4.2: una constancia por parte (concesionario, Concedente y BCyL)",
      items: {
        type: "object",
        additionalProperties: false,
        properties: {
          parte: textoONulo(30, PARTES_DEL_ACTA.join(", ")),
          firmante: textoONulo(300, "Nombre y documento de quien firma"),
          representacion: textoONulo(300, "Cargo o poder con que firma"),
          fecha: textoONulo(10, "AAAA-MM-DD de la firma"),
        },
      },
    },
  },
} as const;

const firma = {
  type: "object",
  required: ["parte", "firmante", "representacion", "fecha", "huellaFirmada"],
  additionalProperties: false,
  properties: {
    parte: { type: "string", enum: PARTES_DEL_ACTA },
    firmante: { type: "string" },
    representacion: { type: "string" },
    fecha: { type: "string" },
    huellaFirmada: { type: "string", description: "La huella del contenido que firmó la parte" },
  },
} as const;

const camposDelResumen = {
  id: { type: "string" },
  empresaId: { type: "string" },
  linea: { type: "string" },
  informeConjuntoId: { type: "string", description: "El informe conjunto cerrado del que sale (REQ-BIE-003)" },
  fechaDelActa: { type: "string" },
  referenciaDelActa: { type: "string" },
  finDeLaLineaDeBase: { type: "string", description: "AAAA-MM-DD, exclusive: 2 años desde la TdP (contrato 9.6.7)" },
  huella: { type: "string", description: "SHA-256 del JSON canónico del contenido" },
  firmas: { type: "array", items: firma },
  bienes: { type: "integer" },
  enDiscrepancia: { type: "integer", description: "Bienes con alguna observación (contrato 6.1.5)" },
  congeladoPor: { type: "string" },
  congeladoEn: { type: "string", format: "date-time" },
} as const;

const requeridosDelResumen = Object.keys(camposDelResumen);

export const resumenDelInventarioInicial = {
  type: "object",
  required: requeridosDelResumen,
  additionalProperties: false,
  properties: camposDelResumen,
} as const;

const bienDelInforme = informeConjunto.properties.contenido.properties.bienes.items;

export const inventarioInicial = {
  type: "object",
  required: [...requeridosDelResumen, "contenido"],
  additionalProperties: false,
  properties: {
    ...camposDelResumen,
    contenido: {
      type: "object",
      required: ["empresaId", "linea", "informeConjuntoId", "fechaDelActa", "referenciaDelActa", "bienes"],
      additionalProperties: false,
      description: "Lo que se congeló y firmó: su huella es la del JSON canónico de este objeto",
      properties: {
        empresaId: { type: "string" },
        linea: { type: "string" },
        informeConjuntoId: { type: "string" },
        fechaDelActa: { type: "string" },
        referenciaDelActa: { type: "string" },
        bienes: {
          type: "array",
          items: {
            ...bienDelInforme,
            required: [...bienDelInforme.required, "version", "km", "estado"],
            properties: {
              ...bienDelInforme.properties,
              version: { type: "integer", description: "La versión del maestro que se congeló" },
              km: { type: ["number", "null"] },
              estado: { ...estadoONulo, description: "El estado inicial: la línea de base de los 2 años" },
            },
          },
        },
      },
    },
  },
} as const;

export const verificacionDelInventario = {
  type: "object",
  required: ["inventarioId", "huella", "huellaRecalculada", "integro", "firmas"],
  additionalProperties: false,
  properties: {
    inventarioId: { type: "string" },
    huella: { type: "string", description: "La guardada al congelar" },
    huellaRecalculada: { type: "string", description: "La del contenido tal como está hoy" },
    integro: { type: "boolean", description: "El contenido coincide con su huella y con la que firmó cada parte" },
    firmas: {
      type: "array",
      items: {
        type: "object",
        required: ["parte", "huellaFirmada", "coincide"],
        additionalProperties: false,
        properties: { parte: { type: "string" }, huellaFirmada: { type: "string" }, coincide: { type: "boolean" } },
      },
    },
  },
} as const;

export const filtroDeInventarios = {
  type: "object",
  additionalProperties: false,
  properties: {
    linea: codigo,
    despuesDe: { type: "string", maxLength: 60 },
    limite: { type: "integer", minimum: 1, maximum: 200 },
  },
} as const;

export const paginaDeInventarios = {
  type: "object",
  required: ["inventarios", "siguiente"],
  additionalProperties: false,
  properties: {
    inventarios: { type: "array", items: resumenDelInventarioInicial },
    siguiente: { type: ["string", "null"], description: "`despuesDe` de la página siguiente" },
  },
} as const;

export const erroresDeLecturaDelInventario = {
  401: problema("Sin token o token inválido"),
  403: problema("Ningún rol permite leer"),
  404: problema("No existe o es de otra empresa o línea"),
} as const;

export const erroresDelCongelamiento = {
  400: problema("Entrada mal formada"),
  401: problema("Sin token o token inválido"),
  403: problema("Ningún rol permite escribir"),
  404: problema("La línea está fuera del alcance del usuario (el inventario es de la línea entera)"),
  409: problema("El inventario inicial de la línea ya está congelado"),
  422: problema(
    "El acta o sus firmas no están completas (todas las faltas en `errores`), el informe conjunto de la línea no está " +
      "cerrado o la línea no tiene bienes transferidos",
  ),
} as const;

// ---------------------------------------------------------------------------------------------------------------------
// Línea de base de un bien (REQ-BIE-007)

export const lineaDeBaseDelBien = {
  type: "object",
  required: [
    "bienId",
    "fecha",
    "inventarioInicial",
    "dentroDeLaLineaDeBase",
    "inicial",
    "actual",
    "comparable",
    "deterioro",
  ],
  additionalProperties: false,
  properties: {
    bienId: { type: "string" },
    fecha: { type: "string" },
    inventarioInicial: {
      type: ["object", "null"],
      required: ["id", "fechaDelActa", "finDeLaLineaDeBase"],
      additionalProperties: false,
      properties: { id: { type: "string" }, fechaDelActa: { type: "string" }, finDeLaLineaDeBase: { type: "string" } },
    },
    dentroDeLaLineaDeBase: { type: "boolean", description: "La fecha cae en los 2 años desde la TdP (9.6.7)" },
    inicial: {
      type: ["object", "null"],
      required: ["existencia", "estado", "version"],
      additionalProperties: false,
      properties: {
        existencia: { type: "string", enum: EXISTENCIAS },
        estado: estadoONulo,
        version: { type: "integer" },
      },
    },
    actual: {
      type: ["object", "null"],
      required: ["estado", "version"],
      additionalProperties: false,
      properties: { estado: estadoONulo, version: { type: "integer" } },
    },
    comparable: { type: "boolean" },
    deterioro: { type: "boolean", description: "«Deterioro respecto del inicio»: solo un estado peor" },
  },
} as const;

export const consultaDeLineaDeBase = {
  type: "object",
  additionalProperties: false,
  properties: { fecha: { ...fecha, description: "AAAA-MM-DD; por omisión, hoy en la Argentina" } },
} as const;

// ---------------------------------------------------------------------------------------------------------------------
// Reclamos de la AC (REQ-BIE-007)

const camposDeReclamo = {
  fecha: textoONulo(10, "AAAA-MM-DD del reclamo de la AC"),
  referencia: textoONulo(300, "Nota, acta o expediente de la AC"),
  descripcion: textoONulo(4000, "Qué reclama la AC sobre el bien"),
  estadoConstatado: textoONulo(
    30,
    `El estado en que la AC constató el bien (${ESTADOS_DE_BIEN.join(", ")}): se compara el peor entre este y el ` +
      "del maestro (contrato 9.6.7)",
  ),
} as const;

export const nuevoReclamo = {
  type: "object",
  required: ["bienId"],
  additionalProperties: false,
  description: "La empresa no va: es la del usuario autenticado, que tiene que ser la del bien.",
  properties: { bienId: { type: "string", maxLength: 60 }, ...camposDeReclamo },
} as const;

export const cambiosDeReclamo = {
  type: "object",
  required: ["version"],
  additionalProperties: false,
  description:
    "Solo los campos que cambian. La empresa no cambia nunca; otro `bienId` mueve el reclamo a su ubicación si no " +
    "tiene estado constatado. La fecha, la referencia, el estado constatado y, con constatación, el bien son datos de " +
    "la AC: cambiarlos es 422 `reclamo-inmutable`.",
  properties: {
    bienId: { type: "string", maxLength: 60 },
    ...camposDeReclamo,
    version: { type: "integer", minimum: 1 },
  },
} as const;

export const reclamo = {
  type: "object",
  required: [
    "id",
    "bienId",
    "empresaId",
    "linea",
    "ramal",
    "fecha",
    "referencia",
    "descripcion",
    "estadoConstatado",
    "version",
    "registradoPor",
    "registradoEn",
    "actualizadoPor",
    "actualizadoEn",
    "evaluacion",
  ],
  additionalProperties: false,
  properties: {
    id: { type: "string" },
    bienId: { type: "string" },
    empresaId: { type: "string" },
    linea: { type: "string" },
    ramal: { type: ["string", "null"] },
    fecha: { type: "string" },
    referencia: { type: "string" },
    descripcion: { type: "string" },
    estadoConstatado: estadoONulo,
    version: { type: "integer" },
    registradoPor: { type: "string" },
    registradoEn: { type: "string", format: "date-time" },
    actualizadoPor: { type: "string" },
    actualizadoEn: { type: "string", format: "date-time" },
    evaluacion: {
      type: "object",
      required: [
        "calificacion",
        "noSancionable",
        "cita",
        "detalle",
        "inventarioInicialId",
        "fechaDelActa",
        "inicial",
        "estadoAlReclamo",
      ],
      additionalProperties: false,
      description: "La calificación en la línea de base de los 2 años (contrato 9.6.7), calculada al leer",
      properties: {
        calificacion: { type: "string", enum: CALIFICACIONES_DE_RECLAMO },
        noSancionable: {
          type: "boolean",
          description: "Dentro de los 2 años, sin deterioro respecto del inicio y con el estado constatado por la AC",
        },
        cita: { type: ["string", "null"], description: "La cita del contrato 9.6.7 cuando aplica" },
        detalle: { type: "string" },
        inventarioInicialId: { type: ["string", "null"] },
        fechaDelActa: { type: ["string", "null"] },
        inicial: {
          type: ["object", "null"],
          required: ["existencia", "estado"],
          additionalProperties: false,
          properties: { existencia: { type: "string", enum: EXISTENCIAS }, estado: estadoONulo },
        },
        estadoAlReclamo: estadoONulo,
      },
    },
  },
} as const;

export const filtroDeReclamos = {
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

export const paginaDeReclamos = {
  type: "object",
  required: ["reclamos", "siguiente"],
  additionalProperties: false,
  properties: {
    reclamos: { type: "array", items: reclamo },
    siguiente: { type: ["string", "null"], description: "`despuesDe` de la página siguiente" },
  },
} as const;

export const erroresDeLecturaDeReclamos = {
  401: problema("Sin token o token inválido"),
  403: problema("Ningún rol permite leer"),
  404: problema("No existe o es de otra empresa, línea o ramal"),
} as const;

export const erroresDeEscrituraDeReclamos = {
  400: problema("Entrada mal formada"),
  401: problema("Sin token o token inválido"),
  403: problema("Ningún rol permite escribir"),
  404: problema("El reclamo, su bien o el bien nuevo están fuera del alcance del usuario"),
  409: problema("Otra persona cambió el reclamo: volvé a cargarlo"),
  422: problema(
    "Falta la fecha (no futura), la referencia de la AC o qué reclama, o el estado constatado no es de la escala " +
      "(`reclamo-invalido`, todas en `errores`); en un cambio, la fecha, la referencia o el estado constatado " +
      "(`reclamo-inmutable`)",
  ),
} as const;
