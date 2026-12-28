// Esquemas JSON de las rutas del relevamiento de los bienes transferidos (REQ-BIE-003) y de la ocupación de los
// inmuebles (REQ-BIE-004): validan la forma de la entrada y alimentan el OpenAPI. Las reglas (qué falta según la
// existencia, la zona y el carácter) las aplica el dominio, que informa todas las faltas juntas en un 422. Ninguna
// respuesta lleva la identidad del ocupante (el esquema de salida no la tiene y fast-json-stringify descarta lo demás),
// salvo `identidadDelOcupante`, la de la lectura auditada con el rol de datos reservados (T1-88).
import { CARACTERES_DE_OCUPACION, MOTIVO_MAXIMO } from "../dominio/ocupacion.ts";
import { EXISTENCIAS, TIPOS_DE_CARGA } from "../dominio/relevamiento.ts";
import { AYUDA_RESERVADO, AYUDA_SIN_PERSONAS } from "../dominio/textosEnLaAuditoria.ts";
import { esquemaDeProblema } from "./esquemas.ts";

const problema = (description: string) => ({ description, ...esquemaDeProblema });

const codigo = { type: "string", pattern: "^[a-z0-9][a-z0-9-]*$", maxLength: 60 } as const;
const fecha = { type: "string", pattern: "^\\d{4}-\\d{2}-\\d{2}$", description: "AAAA-MM-DD" } as const;
const fechaONulo = { ...fecha, type: ["string", "null"] } as const;
const textoONulo = (maxLength: number, description?: string) =>
  ({ type: ["string", "null"], maxLength, ...(description ? { description } : {}) }) as const;

export const erroresDeLecturaDelRelevamiento = {
  401: problema("Sin token o token inválido"),
  403: problema("Ningún rol permite leer"),
  404: problema("No existe o su bien es de otra empresa, línea o ramal"),
  422: problema("Consulta inválida, o el bien no es un inmueble"),
} as const;

export const erroresDeEscrituraDelRelevamiento = {
  400: problema("Entrada mal formada"),
  401: problema("Sin token o token inválido"),
  403: problema("Ningún rol permite escribir"),
  404: problema("El bien, el registro, o la línea o el ramal pedidos, están fuera del alcance del usuario"),
  409: problema("Ya existe, u otra persona lo cambió: volvé a cargarlo"),
  422: problema("No cumple con las reglas del relevamiento o de la ocupación (todas las faltas en `errores`)"),
} as const;

// ---------------------------------------------------------------------------------------------------------------------
// Relevamiento (REQ-BIE-003)

const cargaDeEntrada = {
  type: "object",
  additionalProperties: false,
  properties: {
    tipo: { type: ["string", "null"], enum: [...TIPOS_DE_CARGA, null] },
    descripcion: textoONulo(2000, `Qué contrato o gravamen es. ${AYUDA_RESERVADO}`),
    referencia: textoONulo(500, `Número, inscripción o expediente. ${AYUDA_RESERVADO}`),
  },
} as const;

const camposDelRelevamiento = {
  existencia: {
    type: ["string", "null"],
    enum: [...EXISTENCIAS, null],
    description: "Contrato 6.1.1: verificada, faltante o no relevada",
  },
  estadoFisico: textoONulo(4000, `Obligatorio si está verificada (6.1.1). ${AYUDA_SIN_PERSONAS}`),
  estadoJuridico: textoONulo(4000, `Obligatorio si está verificada (6.1.4). ${AYUDA_RESERVADO}`),
  contratosYGravamenes: {
    type: ["array", "null"],
    maxItems: 200,
    items: cargaDeEntrada,
    description: "Contrato 6.1.6: contratos y gravámenes que pesan sobre el bien",
  },
  fecha: { ...fechaONulo, description: "Fecha del relevamiento (obligatoria si está verificada o faltante)" },
  responsable: textoONulo(300, `Quién relevó (obligatorio si está verificada o faltante). ${AYUDA_RESERVADO}`),
} as const;

export const nuevoRelevamiento = {
  type: "object",
  required: ["bienId"],
  additionalProperties: false,
  description: "La empresa no va: es la del usuario autenticado, que tiene que ser la del bien.",
  properties: { bienId: { type: "string", maxLength: 60 }, ...camposDelRelevamiento },
} as const;

export const cambiosDeRelevamiento = {
  type: "object",
  required: ["version"],
  additionalProperties: false,
  description: "Solo los campos que cambian. `version` es la que se editó (409 si cambió).",
  properties: { ...camposDelRelevamiento, version: { type: "integer", minimum: 1 } },
} as const;

export const relevamiento = {
  type: "object",
  required: [
    "id",
    "bienId",
    "empresaId",
    "existencia",
    "estadoFisico",
    "estadoJuridico",
    "contratosYGravamenes",
    "fecha",
    "responsable",
    "version",
    "registradoPor",
    "registradoEn",
    "actualizadoPor",
    "actualizadoEn",
  ],
  additionalProperties: false,
  properties: {
    id: { type: "string" },
    bienId: { type: "string" },
    empresaId: { type: "string" },
    existencia: { type: "string", enum: EXISTENCIAS },
    estadoFisico: { type: ["string", "null"] },
    estadoJuridico: { type: ["string", "null"] },
    contratosYGravamenes: {
      type: "array",
      items: {
        type: "object",
        required: ["tipo", "descripcion", "referencia"],
        additionalProperties: false,
        properties: {
          tipo: { type: "string", enum: TIPOS_DE_CARGA },
          descripcion: { type: "string" },
          referencia: { type: ["string", "null"] },
        },
      },
    },
    fecha: { type: ["string", "null"] },
    responsable: { type: ["string", "null"] },
    version: { type: "integer" },
    registradoPor: { type: "string" },
    registradoEn: { type: "string", format: "date-time" },
    actualizadoPor: { type: "string" },
    actualizadoEn: { type: "string", format: "date-time" },
  },
} as const;

export const filtroDeRelevamientos = {
  type: "object",
  additionalProperties: false,
  properties: {
    linea: codigo,
    ramal: codigo,
    existencia: { type: "string", enum: EXISTENCIAS },
    despuesDe: { type: "string", maxLength: 60 },
    limite: { type: "integer", minimum: 1, maximum: 200 },
  },
} as const;

export const paginaDeRelevamientos = {
  type: "object",
  required: ["bienes", "siguiente"],
  additionalProperties: false,
  properties: {
    bienes: {
      type: "array",
      description: "Bienes transferidos vigentes, con su relevamiento o «no relevada» si no lo tienen",
      items: {
        type: "object",
        required: ["bienId", "linea", "ramal", "tipo", "descripcion", "existencia", "relevamiento", "enDiscrepancia"],
        additionalProperties: false,
        properties: {
          bienId: { type: "string" },
          linea: { type: "string" },
          ramal: { type: ["string", "null"] },
          tipo: { type: "string" },
          descripcion: { type: "string" },
          existencia: { type: "string", enum: EXISTENCIAS },
          relevamiento: { ...relevamiento, type: ["object", "null"] },
          enDiscrepancia: {
            type: "boolean",
            description: "Tiene alguna observación del concesionario sobre su estado (REQ-BIE-005; contrato 6.1.5)",
          },
        },
      },
    },
    siguiente: { type: ["string", "null"], description: "`despuesDe` de la página siguiente" },
  },
} as const;

// ---------------------------------------------------------------------------------------------------------------------
// Ocupación (REQ-BIE-004)

const vertice = {
  type: "object",
  required: ["lat", "lon"],
  additionalProperties: false,
  properties: { lat: { type: "number" }, lon: { type: "number" } },
} as const;

const zonaDeEntrada = {
  type: ["object", "null"],
  additionalProperties: false,
  description: "Contrato 6.1.2 (i): polígono WGS84 (al menos tres vértices) o tramo de ramal y km, o los dos",
  properties: {
    poligono: { type: ["array", "null"], maxItems: 1001, items: vertice },
    tramo: {
      type: ["object", "null"],
      additionalProperties: false,
      properties: {
        ramal: { ...codigo, type: ["string", "null"] },
        kmDesde: { type: ["number", "null"] },
        kmHasta: { type: ["number", "null"] },
      },
    },
  },
} as const;

const camposDeLaOcupacion = {
  zona: zonaDeEntrada,
  caracter: {
    type: ["string", "null"],
    enum: [...CARACTERES_DE_OCUPACION, null],
    description: "Contrato 6.1.2 (ii)",
  },
  detalle: textoONulo(4000, `Obligatorio si el carácter es «otra». ${AYUDA_RESERVADO}`),
  desde: { ...fechaONulo, description: "Desde cuándo se conoce la ocupación" },
  liberadaEl: { ...fechaONulo, description: "Fecha en que se liberó la zona; sin fecha, sigue ocupada" },
  ocupante: textoONulo(
    1000,
    "Contrato 6.1.2 (iii): identidad del ocupante, si se conoce. Dato personal reservado (Ley 25.326): se guarda " +
      "pero ninguna ruta lo devuelve; en una edición, `null` lo borra.",
  ),
} as const;

export const nuevaOcupacion = {
  type: "object",
  required: ["bienId"],
  additionalProperties: false,
  description: "La empresa no va: es la del usuario autenticado, que tiene que ser la del inmueble.",
  properties: { bienId: { type: "string", maxLength: 60 }, ...camposDeLaOcupacion },
} as const;

export const cambiosDeOcupacion = {
  type: "object",
  required: ["version"],
  additionalProperties: false,
  description: "Solo los campos que cambian. La empresa no cambia nunca. `version` es la que se editó.",
  properties: { ...camposDeLaOcupacion, version: { type: "integer", minimum: 1 } },
} as const;

export const ocupacion = {
  type: "object",
  required: [
    "id",
    "bienId",
    "empresaId",
    "linea",
    "ramal",
    "zona",
    "caracter",
    "detalle",
    "desde",
    "liberadaEl",
    "version",
    "registradaPor",
    "registradaEn",
    "actualizadaPor",
    "actualizadaEn",
  ],
  additionalProperties: false,
  description: "Nunca lleva la identidad del ocupante (su lectura auditada es otra ruta, T1-88).",
  properties: {
    id: { type: "string" },
    bienId: { type: "string" },
    empresaId: { type: "string" },
    linea: { type: "string" },
    ramal: { type: ["string", "null"], description: "El del tramo de la zona o, si es un polígono, el del inmueble" },
    zona: {
      type: "object",
      required: ["poligono", "tramo"],
      additionalProperties: false,
      properties: {
        poligono: { type: ["array", "null"], items: vertice },
        tramo: {
          type: ["object", "null"],
          required: ["ramal", "kmDesde", "kmHasta"],
          additionalProperties: false,
          properties: { ramal: { type: "string" }, kmDesde: { type: "number" }, kmHasta: { type: "number" } },
        },
      },
    },
    caracter: { type: "string", enum: CARACTERES_DE_OCUPACION },
    detalle: { type: ["string", "null"] },
    desde: { type: ["string", "null"] },
    liberadaEl: { type: ["string", "null"] },
    version: { type: "integer" },
    registradaPor: { type: "string" },
    registradaEn: { type: "string", format: "date-time" },
    actualizadaPor: { type: "string" },
    actualizadaEn: { type: "string", format: "date-time" },
  },
} as const;

export const filtroDeOcupaciones = {
  type: "object",
  additionalProperties: false,
  properties: {
    bienId: { type: "string", maxLength: 60 },
    linea: codigo,
    ramal: codigo,
    caracter: { type: "string", enum: CARACTERES_DE_OCUPACION },
    vigentes: { type: "boolean", description: "Solo las que siguen ocupando la zona" },
    despuesDe: { type: "string", maxLength: 60 },
    limite: { type: "integer", minimum: 1, maximum: 200 },
  },
} as const;

export const paginaDeOcupaciones = {
  type: "object",
  required: ["ocupaciones", "siguiente"],
  additionalProperties: false,
  properties: {
    ocupaciones: { type: "array", items: ocupacion },
    siguiente: { type: ["string", "null"], description: "`despuesDe` de la página siguiente" },
  },
} as const;

export const ocupacionDelInmueble = {
  type: "object",
  required: ["bienId", "estado", "ocupaciones"],
  additionalProperties: false,
  properties: {
    bienId: { type: "string" },
    estado: {
      type: "string",
      enum: ["libre", "ocupado", "sin_relevar"],
      description: "Ocupado si alguna ocupación sigue sin liberar; libre si no y está verificado o se liberaron todas",
    },
    ocupaciones: { type: "array", items: ocupacion },
  },
} as const;

// Lectura auditada de la identidad del ocupante (T1-88; Ley 25.326): la única respuesta que la lleva.

export const pedidoDeLecturaDelOcupante = {
  type: "object",
  additionalProperties: false,
  required: ["motivo"],
  properties: {
    motivo: {
      type: "string",
      maxLength: MOTIVO_MAXIMO,
      description: `Para qué se lee (obligatorio). La lectura queda en la auditoría. ${AYUDA_RESERVADO}`,
    },
  },
} as const;

export const identidadDelOcupante = {
  type: "object",
  additionalProperties: false,
  required: ["ocupacionId", "bienId", "identidad"],
  properties: {
    ocupacionId: { type: "string" },
    bienId: { type: "string" },
    identidad: textoONulo(1000, "Identidad del ocupante (dato personal, Ley 25.326); null si no se cargó"),
  },
} as const;

export const erroresDeLecturaDelOcupante = {
  400: problema("Entrada mal formada"),
  401: problema("Sin token o token inválido"),
  403: problema("Sin el rol de datos reservados, o ningún rol permite leer"),
  404: problema("No existe o su bien es de otra empresa, línea o ramal"),
  422: problema("Falta el motivo de la lectura"),
} as const;
