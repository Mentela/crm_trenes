// Esquemas JSON de las rutas del peaje máximo: validan la entrada (ajv de Fastify) y alimentan el OpenAPI que publica
// `apps/api` en `/api/openapi.json`. Los montos van como texto decimal, nunca como número de coma flotante.
import { CAUSAS } from "../dominio/peajeMaximo.ts";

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
  404: problema("No existe, es de otra empresa o línea, o no hay peaje máximo vigente a esa fecha"),
  422: problema("Consulta inválida (todas las faltas en `errores`)"),
} as const;

export const erroresDeEscritura = {
  400: problema("Entrada mal formada"),
  401: problema("Sin token o token inválido"),
  403: problema("Ningún rol permite escribir, o el usuario no es del concesionario (separación de funciones)"),
  404: problema("La línea o el ramal están fuera del alcance del usuario"),
  409: problema("Ya hay un valor de la línea ese día, o un incremento superpuesto en ese tramo"),
  422: problema("No cumple con el peaje máximo (todas las faltas en `errores`)"),
} as const;

const codigo = { type: "string", pattern: "^[a-z0-9][a-z0-9-]*$", maxLength: 60 } as const;
const fecha = { type: "string", maxLength: 10, description: "AAAA-MM-DD" } as const;
const monto = {
  type: "string",
  maxLength: 20,
  description: "US$ por TKM como texto decimal, con hasta 5 decimales (circular 3, consulta 51)",
} as const;
const acto = {
  type: "object",
  required: ["descripcion", "fecha"],
  additionalProperties: false,
  properties: {
    descripcion: { type: "string", maxLength: 500, description: "Tipo, número y organismo del acto que lo aprueba" },
    fecha,
  },
} as const;
const tramo = {
  type: "object",
  required: ["ramal", "kmDesde", "kmHasta"],
  additionalProperties: false,
  description: "Tramo de un ramal, del km de inicio inclusive al de fin exclusive",
  properties: { ramal: codigo, kmDesde: { type: "number" }, kmHasta: { type: "number" } },
} as const;

export const nuevoValor = {
  type: "object",
  required: ["linea", "causa", "valor", "acto", "vigenteDesde"],
  additionalProperties: false,
  properties: {
    linea: codigo,
    causa: { type: "string", enum: CAUSAS, description: "Por qué cambia (o se fija) el peaje máximo" },
    valor: monto,
    componenteRecomposicion: {
      anyOf: [{ ...monto, description: "Solo en la recomposición: su componente discriminado" }, { type: "null" }],
    },
    acto,
    vigenteDesde: { ...fecha, description: "Desde cuándo rige, inclusive (AAAA-MM-DD)" },
    vigenteHasta: {
      anyOf: [{ ...fecha, description: "Solo en un incremento de tramo: hasta cuándo, exclusive" }, { type: "null" }],
    },
    tramo: { anyOf: [tramo, { type: "null" }] },
  },
} as const;

export const valor = {
  type: "object",
  required: [
    "id",
    "empresaId",
    "linea",
    "causa",
    "valor",
    "componenteRecomposicion",
    "acto",
    "vigenteDesde",
    "vigenteHasta",
    "tramo",
    "registradoPor",
    "registradoEn",
  ],
  properties: {
    id: { type: "string" },
    empresaId: { type: "string" },
    linea: { type: "string" },
    causa: { type: "string", enum: CAUSAS },
    valor: monto,
    componenteRecomposicion: { type: ["string", "null"] },
    acto: {
      type: "object",
      required: ["descripcion", "fecha"],
      properties: { descripcion: { type: "string" }, fecha: { type: "string" } },
    },
    vigenteDesde: { type: "string" },
    vigenteHasta: { type: ["string", "null"] },
    tramo: {
      anyOf: [
        {
          type: "object",
          required: ["ramal", "kmDesde", "kmHasta"],
          properties: { ramal: { type: "string" }, kmDesde: { type: "number" }, kmHasta: { type: "number" } },
        },
        { type: "null" },
      ],
    },
    registradoPor: { type: "string" },
    registradoEn: { type: "string", format: "date-time" },
  },
} as const;

export const filtroDeValores = {
  type: "object",
  additionalProperties: false,
  properties: {
    linea: codigo,
    despuesDe: { type: "string", maxLength: 60, description: "Id del último valor de la página anterior" },
    limite: { type: "integer", minimum: 1, maximum: 200, default: 50 },
  },
} as const;

export const paginaDeValores = {
  type: "object",
  required: ["valores", "siguiente"],
  properties: { valores: { type: "array", items: valor }, siguiente: { type: ["string", "null"] } },
} as const;

export const parametroId = {
  type: "object",
  required: ["id"],
  properties: { id: { type: "string", maxLength: 60 } },
} as const;

export const consultaDeVigente = {
  type: "object",
  required: ["linea", "fecha"],
  additionalProperties: false,
  properties: {
    linea: codigo,
    fecha: { ...fecha, description: "Fecha a la que se consulta (AAAA-MM-DD)" },
    ramal: { ...codigo, description: "Con `km`: un punto de un tramo, por si rige un incremento" },
    km: { type: "number", minimum: 0 },
  },
} as const;

export const consultaDeUp = {
  type: "object",
  required: ["linea", "fecha"],
  additionalProperties: false,
  properties: { linea: codigo, fecha },
} as const;

export const vigente = {
  type: "object",
  required: ["linea", "fecha", "valor"],
  properties: { linea: { type: "string" }, fecha: { type: "string" }, valor },
} as const;

export const unidadDePenalizacion = {
  type: "object",
  required: ["linea", "fecha", "peajeMaximo", "up", "valorId", "norma"],
  properties: {
    linea: { type: "string" },
    fecha: { type: "string" },
    peajeMaximo: monto,
    up: { type: "string", description: "US$, 100 × el peaje máximo vigente de la línea (anexo IV 3)" },
    valorId: { type: "string" },
    norma: { type: "string" },
  },
} as const;
