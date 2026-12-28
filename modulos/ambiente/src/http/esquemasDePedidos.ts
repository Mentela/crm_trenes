// Esquemas JSON de las rutas de los pedidos de información de la AC (REQ-AMB-017) y de la exportación de los
// antecedentes ambientales (REQ-AMB-021): validan la forma de la entrada (ajv de Fastify) y alimentan el OpenAPI que
// publica `apps/api`. Las reglas (recepción no futura, plazo, origen del documento) las aplica el dominio con un 422.
import {
  CLASES_DE_DOCUMENTO_DE_PEDIDO,
  LARGO_MAXIMO_DE_LA_DESCRIPCION,
  LARGO_MAXIMO_DE_LA_REFERENCIA,
  LARGO_MAXIMO_DEL_ASUNTO,
  LARGO_MAXIMO_DEL_REQUIRENTE,
  ORIGENES_DE_DOCUMENTO,
  PLAZO_MAXIMO_DIAS,
  UNIDADES_DE_PLAZO,
} from "../dominio/pedidos.ts";
import { AYUDA_RESERVADO, AYUDA_SIN_PERSONAS } from "../dominio/textosEnLaAuditoria.ts";
import { esquemaDeProblema } from "./esquemas.ts";
import { respuesta } from "./esquemasDeComunicaciones.ts";

const problema = (description: string) => ({ description, ...esquemaDeProblema });

export const erroresDeEscrituraDePedidos = {
  400: problema("Entrada mal formada"),
  401: problema("Sin token o token inválido"),
  403: problema("Ningún rol permite escribir"),
  404: problema("No existe, o el pedido, el documento o la ubicación están fuera del alcance del usuario"),
  409: problema("Otra persona lo cambió (versión vieja), el documento ya está en la respuesta o ya se respondió"),
  413: problema("Documento demasiado grande"),
  415: problema("Tipo de documento no permitido"),
  422: problema("No cumple con las reglas (faltas en `errores`)"),
} as const;

const codigo = { type: "string", pattern: "^[a-z0-9][a-z0-9-]*$", maxLength: 60 } as const;
const codigoONulo = { type: ["string", "null"], pattern: "^[a-z0-9][a-z0-9-]*$", maxLength: 60 } as const;
const textoONulo = { type: ["string", "null"] } as const;
const instante = { type: "string", format: "date-time" } as const;
const base64 = { type: "string", minLength: 4, pattern: "^[A-Za-z0-9+/]+={0,2}$", description: "Base64" } as const;

const plazo = {
  type: "object",
  required: ["cantidad", "unidad"],
  additionalProperties: false,
  properties: {
    cantidad: { type: "integer", minimum: 1, maximum: PLAZO_MAXIMO_DIAS },
    unidad: { type: "string", enum: UNIDADES_DE_PLAZO, description: "Días hábiles administrativos o corridos" },
  },
} as const;

const camposDelPedido = {
  recibidoEn: {
    type: "string",
    maxLength: 40,
    description: "ISO 8601 con zona horaria: cuándo llegó el pedido (no futuro). Desde ahí corre el plazo",
  },
  requirente: {
    type: "string",
    maxLength: LARGO_MAXIMO_DEL_REQUIRENTE,
    description: `Quién lo pide en la AC. ${AYUDA_RESERVADO}`,
  },
  referencia: {
    type: ["string", "null"],
    maxLength: LARGO_MAXIMO_DE_LA_REFERENCIA,
    description: `Nota, expediente o acta de la AC. ${AYUDA_SIN_PERSONAS}`,
  },
  asunto: {
    type: "string",
    maxLength: LARGO_MAXIMO_DEL_ASUNTO,
    description: `Qué información pide. ${AYUDA_RESERVADO}`,
  },
  plazo,
  linea: { ...codigoONulo, description: "Sin línea ni ramal, el pedido es de toda la empresa" },
  ramal: codigoONulo,
} as const;

export const nuevoPedido = {
  type: "object",
  required: ["recibidoEn", "requirente", "asunto", "plazo"],
  additionalProperties: false,
  properties: camposDelPedido,
} as const;

export const cambiosDePedido = {
  type: "object",
  required: ["version"],
  additionalProperties: false,
  minProperties: 2,
  properties: { ...camposDelPedido, version: { type: "integer", minimum: 1 } },
} as const;

export const nuevoDocumentoDePedido = {
  type: "object",
  required: ["origen", "descripcion"],
  additionalProperties: false,
  properties: {
    origen: {
      type: "string",
      enum: ORIGENES_DE_DOCUMENTO,
      description:
        "`subido` con `clase` y `documento`; `foto_linea_base`, `registro_social` o `licencia` con `origenId`, el " +
        "registro del módulo de donde sale el archivo",
    },
    origenId: { type: "string", maxLength: 100 },
    clase: { type: "string", enum: CLASES_DE_DOCUMENTO_DE_PEDIDO, description: "Solo para un documento subido" },
    descripcion: { type: "string", maxLength: LARGO_MAXIMO_DE_LA_DESCRIPCION, description: AYUDA_RESERVADO },
    documento: {
      type: "object",
      required: ["tipo", "contenido"],
      additionalProperties: false,
      properties: {
        tipo: { type: "string", maxLength: 100, description: "application/pdf, image/jpeg o image/png" },
        contenido: base64,
      },
    },
  },
} as const;

export const filtroDePedidos = {
  type: "object",
  additionalProperties: false,
  properties: {
    linea: codigo,
    ramal: codigo,
    vencido: {
      type: "boolean",
      description: "Solo los de plazo vencido sin respuesta (`true`), o los en curso o respondidos (`false`)",
    },
    despuesDe: { type: "string", maxLength: 100, description: "Id del último de la página anterior" },
    limite: { type: "integer", minimum: 1, maximum: 200, default: 50 },
  },
} as const;

const documentoDePedido = {
  type: "object",
  properties: {
    id: { type: "string" },
    clase: { type: "string", enum: CLASES_DE_DOCUMENTO_DE_PEDIDO },
    descripcion: { type: "string" },
    origen: { type: "string", enum: ORIGENES_DE_DOCUMENTO },
    origenId: textoONulo,
    documento: {
      type: "object",
      properties: {
        clave: { type: "string" },
        version: { type: "string" },
        huella: { type: "string", description: "SHA-256 del contenido" },
        tipo: { type: "string" },
        tamano: { type: "integer" },
      },
    },
    vinculadoPor: { type: "string" },
    vinculadoEn: instante,
  },
} as const;

export const pedido = {
  type: "object",
  properties: {
    id: { type: "string" },
    empresaId: { type: "string" },
    linea: textoONulo,
    ramal: textoONulo,
    recibidoEn: instante,
    requirente: { type: "string" },
    referencia: textoONulo,
    asunto: { type: "string" },
    plazo: {
      type: "object",
      properties: { cantidad: { type: "integer" }, unidad: { type: "string", enum: UNIDADES_DE_PLAZO } },
    },
    reloj: {
      type: "object",
      properties: {
        venceEn: { ...instante, description: "Último instante dentro del plazo (fin del último día, hora argentina)" },
        estado: {
          type: "string",
          enum: ["en_curso", "por_vencer", "vencido", "cumplido", "cumplido_tarde"],
          description: "Con el envío hecho, `cumplido` si salió hasta el vencimiento; si no, `cumplido_tarde`",
        },
      },
    },
    documentos: { type: "array", items: documentoDePedido },
    respuesta,
    registradoPor: { type: "string" },
    registradoEn: instante,
    actualizadoEn: instante,
    conservarHasta: { type: "string", format: "date" },
    version: { type: "integer" },
  },
} as const;

export const paginaDePedidos = {
  type: "object",
  properties: { pedidos: { type: "array", items: pedido }, siguiente: textoONulo },
} as const;

// Exportación de los antecedentes ambientales.

export const filtroDeExportacionAmbiental = {
  type: "object",
  additionalProperties: false,
  properties: { formato: { type: "string", enum: ["csv", "json"], default: "csv" } },
} as const;

export const exportacionAmbiental = {
  type: "object",
  properties: {
    generadaEn: instante,
    manifiesto: {
      type: "object",
      properties: {
        esquema: { type: "string" },
        formato: { type: "string", enum: ["csv", "json"] },
        incluyeReservados: { type: "boolean" },
        tablas: {
          type: "array",
          items: {
            type: "object",
            properties: {
              tabla: { type: "string" },
              archivo: { type: "string" },
              filas: { type: "integer" },
              huella: { type: "string", description: "SHA-256 del archivo (UTF-8)" },
              columnas: { type: "array", items: { type: "string" } },
            },
          },
        },
        excluidos: {
          type: "object",
          properties: {
            tablas: { type: "array", items: { type: "string" } },
            columnas: { type: "array", items: { type: "string" } },
          },
        },
      },
    },
    archivos: {
      type: "array",
      description: "Cada archivo con su contenido en UTF-8, `manifiesto.json` incluido",
      items: { type: "object", properties: { archivo: { type: "string" }, contenido: { type: "string" } } },
    },
  },
} as const;
