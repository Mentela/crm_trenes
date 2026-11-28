// Esquemas JSON de las rutas de los pedidos de informe y del paso a nivel (T1-25): validan la entrada (ajv de Fastify)
// y alimentan el OpenAPI que publica `apps/api`. Las respuestas declaran todas sus propiedades y nada más: lo que no
// está acá no sale. Ninguna respuesta tiene el agente, el contenido ni la huella de un pedido o un descargo (Ley
// 25.326; su lectura auditada es T1-87).
import { esquemaDeProblema } from "./esquemas.ts";

const problema = (description: string) => ({ description, ...esquemaDeProblema });

export const erroresDeLectura = {
  400: problema("Consulta mal formada"),
  401: problema("Sin token o token inválido"),
  403: problema("Ningún rol permite leer"),
  404: problema("No existe, o el suceso es de otra empresa, línea o ramal"),
} as const;

export const erroresDeEscritura = {
  400: problema("Entrada mal formada"),
  401: problema("Sin token o token inválido"),
  403: problema("Ningún rol permite escribir"),
  404: problema("No existe, o el suceso es de otra empresa, línea o ramal"),
  409: problema("Ya existe (un descargo por pedido, un cierre por suceso) o el expediente no está abierto"),
  422: problema("Datos inválidos, sin cruce irregular o sin la constancia de escribano (todo en `errores`)"),
} as const;

const textoONulo = { type: ["string", "null"] } as const;
const instante = { type: "string", minLength: 1, maxLength: 40, description: "ISO 8601 con zona horaria" } as const;
const idDe = (prefijo: string) => ({ type: "string", pattern: `^${prefijo}_[0-9a-f-]{36}$`, maxLength: 60 }) as const;
const codigo = { type: "string", pattern: "^[a-z0-9][a-z0-9-]*$", maxLength: 60 } as const;

const contenido = {
  type: "object",
  maxProperties: 60,
  propertyNames: { pattern: "^[a-z][a-z0-9_]*$", maxLength: 60 },
  additionalProperties: { type: "string", maxLength: 8000 },
} as const;

export const parametroDePedido = { type: "object", required: ["id"], properties: { id: idDe("pin") } } as const;
export const parametroDeDescargo = { type: "object", required: ["id"], properties: { id: idDe("des") } } as const;

export const nuevoPedidoDeInforme = {
  type: "object",
  required: ["agente", "contenido", "notificadoEn"],
  additionalProperties: false,
  properties: {
    agente: {
      type: "object",
      additionalProperties: false,
      description: "El agente al que se le pide el informe: nombre o legajo. Reservado: no sale por ninguna ruta",
      properties: {
        nombre: { type: ["string", "null"], maxLength: 200 },
        legajo: { type: ["string", "null"], maxLength: 40 },
      },
    },
    contenido: { ...contenido, description: "Lo que se le pregunta (formulario /06). Reservado" },
    notificadoEn: { ...instante, description: "Notificación al agente: desde ahí corren las 48 h" },
  },
} as const;

export const nuevoDescargo = {
  type: "object",
  required: ["contenido", "firmadoEn", "recibidoEn"],
  additionalProperties: false,
  properties: {
    contenido: { ...contenido, description: "Lo que responde el agente (formulario /07). Reservado" },
    firmadoEn: { ...instante, description: "Firma del agente" },
    recibidoEn: { ...instante, description: "Recepción del descargo firmado: cumple el reloj" },
  },
} as const;

const ESTADOS = ["en_curso", "por_vencer", "vencido", "cumplido", "cumplido_tarde"];

const propiedadesDelPedido = {
  id: { type: "string" },
  sucesoId: { type: "string" },
  notificadoEn: { type: "string" },
  vence: { type: "string", description: "48 h desde la notificación (SO-PE-001 V.3.4 a V.3.7)" },
  descargo: {
    type: ["object", "null"],
    properties: { id: { type: "string" }, recibidoEn: { type: "string" } },
  },
  estado: { type: "string", enum: ESTADOS, description: "Estado del reloj del agente" },
} as const;

export const pedidoDeInformeVisible = { type: "object", properties: propiedadesDelPedido } as const;

export const pedidosDelSuceso = {
  type: "object",
  properties: { sucesoId: { type: "string" }, pedidos: { type: "array", items: pedidoDeInformeVisible } },
} as const;

export const cantidadDePedidos = {
  type: "object",
  properties: { sucesoId: { type: "string" }, pedidos: { type: "integer" }, descargos: { type: "integer" } },
} as const;

export const filtroDePedidos = {
  type: "object",
  additionalProperties: false,
  properties: {
    linea: codigo,
    ramal: codigo,
    pendientes: { type: "boolean", description: "Solo los que esperan el descargo" },
    despuesDe: { type: "string", maxLength: 60, description: "Id del último de la página anterior" },
    limite: { type: "integer", minimum: 1, maximum: 200 },
  },
} as const;

export const paginaDePedidos = {
  type: "object",
  properties: {
    pedidos: {
      type: "array",
      items: {
        type: "object",
        properties: {
          ...propiedadesDelPedido,
          numero: { type: "string" },
          linea: { type: "string" },
          ramal: { type: "string" },
        },
      },
    },
    siguiente: textoONulo,
  },
} as const;

export const descargoVisible = {
  type: "object",
  properties: {
    id: { type: "string" },
    pedidoId: { type: "string" },
    sucesoId: { type: "string" },
    firmadoEn: { type: "string" },
    recibidoEn: { type: "string" },
    enPlazo: { type: "boolean" },
  },
} as const;

// --- Paso a nivel y cruce irregular -------------------------------------------------------------------------------

export const nuevoCierreDelCruce = {
  type: "object",
  required: ["cerradoEn"],
  additionalProperties: false,
  properties: {
    cerradoEn: { ...instante, description: "Cuándo cerró Vía y Obras el cruce (SO-PE-001 V.3.3.4)" },
    cruceId: {
      type: ["string", "null"],
      minLength: 1,
      maxLength: 100,
      description: "Id del cruce en red ferroviaria, si estaba relevado; si no, vale el ramal y km del suceso",
    },
  },
} as const;

export const cierreDelCruce = {
  type: "object",
  properties: {
    id: { type: "string" },
    sucesoId: { type: "string" },
    cruceId: textoONulo,
    cerradoEn: { type: "string" },
    documentoId: { type: "string", description: "La constancia de escribano del expediente" },
    registradoPor: { type: "string" },
    registradoEn: { type: "string" },
  },
} as const;

export const situacionDelPaso = {
  type: "object",
  properties: {
    sucesoId: { type: "string" },
    pasoANivel: { type: ["string", "null"], enum: ["regular", "cruce_irregular", null] },
    ordenes: {
      type: "array",
      items: {
        type: "object",
        properties: {
          id: { type: "string" },
          orden: { type: "string", enum: ["relevamiento", "cierre"] },
          area: { type: "string", enum: ["infraestructura", "via_y_obras"] },
          norma: { type: "string" },
          descripcion: { type: "string" },
          emitidaEn: { type: "string" },
        },
      },
    },
    cierre: { ...cierreDelCruce, type: ["object", "null"] },
  },
} as const;
