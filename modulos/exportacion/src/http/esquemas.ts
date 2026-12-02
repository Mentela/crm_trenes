// Esquemas JSON de las rutas del pedido de exportación completa: validan la forma de la entrada (ajv de Fastify) y
// alimentan el OpenAPI de `apps/api`. Las reglas del pedido (motivo no en blanco, alcance) las aplica el dominio, que
// informa todas las faltas juntas en un 422. Ningún cuerpo lleva quién pide ni de qué empresa: salen del token.
import { ESTADOS_DEL_PEDIDO, LARGO_MAXIMO_DEL_MOTIVO } from "../dominio/pedido.ts";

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

const ERRORES_DE_AUTORIZACION = {
  401: problema("Sin token o token inválido"),
  403: problema("Sin el rol administracion de la concesión, o quien pidió intenta resolver su propio pedido"),
} as const;

export const erroresDeLectura = {
  ...ERRORES_DE_AUTORIZACION,
  404: problema("No existe o es de otra empresa"),
  422: problema("Consulta inválida"),
} as const;

export const erroresDelPedido = {
  400: problema("Entrada mal formada"),
  ...ERRORES_DE_AUTORIZACION,
  422: problema("Pedido incompleto: motivo, si incluye los reservados o alcance"),
} as const;

export const erroresDeResolucion = {
  400: problema("Entrada mal formada"),
  ...ERRORES_DE_AUTORIZACION,
  404: problema("No existe o es de otra empresa"),
  409: problema("El pedido ya no está pendiente de aprobación"),
  422: problema("El rechazo lleva su motivo"),
} as const;

const instante = { type: "string", format: "date-time" } as const;
const textoONulo = { type: ["string", "null"] } as const;
const instanteONulo = { type: ["string", "null"], format: "date-time" } as const;

export const pedido = {
  type: "object",
  required: [
    "id",
    "alcance",
    "incluyeReservados",
    "motivo",
    "estado",
    "pedidoPor",
    "pedidoEn",
    "resueltoPor",
    "resueltoEn",
    "motivoDeResolucion",
    "motivoDeFalla",
    "venceEl",
  ],
  additionalProperties: false,
  properties: {
    id: { type: "string", format: "uuid" },
    alcance: { type: "string", enum: ["completa"] },
    incluyeReservados: { type: "boolean", description: "Si el archivo lleva los datos reservados (Ley 25.326)" },
    motivo: { type: "string" },
    estado: { type: "string", enum: [...ESTADOS_DEL_PEDIDO] },
    pedidoPor: { type: "string", description: "Id del usuario que lo pidió" },
    pedidoEn: instante,
    resueltoPor: { ...textoONulo, description: "Id del usuario que lo aprobó o rechazó" },
    resueltoEn: instanteONulo,
    motivoDeResolucion: { ...textoONulo, description: "Motivo del rechazo" },
    motivoDeFalla: { ...textoONulo, description: "Por qué falló el trabajo" },
    venceEl: { ...instanteONulo, description: "Hasta cuándo se puede descargar, cuando está listo" },
  },
} as const;

export const paginaDePedidos = {
  type: "object",
  required: ["pedidos", "siguiente"],
  additionalProperties: false,
  properties: {
    pedidos: { type: "array", items: pedido },
    siguiente: { type: ["string", "null"], description: "`despuesDe` de la página siguiente" },
  },
} as const;

const motivo = { type: "string", maxLength: LARGO_MAXIMO_DEL_MOTIVO * 2 } as const;

export const nuevoPedido = {
  type: "object",
  required: ["incluyeReservados", "motivo"],
  additionalProperties: false,
  properties: {
    alcance: { type: "string", description: "Por ahora solo `completa` (todos los esquemas de la aplicación)" },
    incluyeReservados: { type: "boolean" },
    motivo: { ...motivo, description: "Por qué se pide (por ejemplo, la entrega a la CNRT al final de la concesión)" },
  },
} as const;

export const rechazo = {
  type: "object",
  required: ["motivo"],
  additionalProperties: false,
  properties: { motivo: { ...motivo, description: "Por qué se rechaza" } },
} as const;

export const parametroId = {
  type: "object",
  required: ["id"],
  properties: { id: { type: "string", maxLength: 60 } },
} as const;

export const filtroDePedidos = {
  type: "object",
  additionalProperties: false,
  properties: {
    estado: { type: "string", enum: [...ESTADOS_DEL_PEDIDO] },
    despuesDe: { type: "string", maxLength: 60, description: "El `siguiente` de la página anterior" },
    limite: { type: "integer", minimum: 1, maximum: 200 },
  },
} as const;
