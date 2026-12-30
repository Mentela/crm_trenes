// Esquemas JSON de las rutas de la decisión del sistema de tráfico: validan la entrada (ajv de Fastify) y alimentan el
// OpenAPI que publica `apps/api` en `/api/openapi.json`. Las reglas de negocio (fechas, decisión con su fecha, sistema
// alternativo con nombre) las aplica el dominio, con todas las faltas juntas en un 422.
import { DECISIONES_DE_SISTEMA, FALTAS_DEL_AVISO, LINEAS_DE_LA_CONCESION } from "../dominio/catalogos.ts";
import {
  LARGO_MAXIMO_DE_LA_REFERENCIA,
  LARGO_MAXIMO_DEL_FUNDAMENTO,
  LARGO_MAXIMO_DEL_SISTEMA,
} from "../dominio/decision.ts";
import { HITOS } from "../dominio/reloj.ts";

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

export const problema = (description: string) => ({ description, ...esquemaDeProblema });

export const erroresDeLectura = {
  401: problema("Sin token o token inválido"),
  403: problema("Ningún rol permite leer"),
  404: problema("No existe o es de otra empresa o línea"),
} as const;

export const erroresDeListadoDeAvisos = {
  400: problema("Filtro mal formado, o `cursor-invalido` si `despuesDe` no es el `siguiente` de una página anterior"),
  401: problema("Sin token o token inválido"),
  403: problema("El usuario no es el concesionario"),
} as const;

export const erroresDeEscritura = {
  400: problema("Entrada mal formada"),
  401: problema("Sin token o token inválido"),
  403: problema(
    "Ningún rol permite escribir, o el usuario no es el concesionario de la empresa de la decisión (separación de funciones)",
  ),
  404: problema("No existe, o la línea está fuera del alcance del usuario"),
  409: problema("Otra persona lo cambió (versión vieja) o la línea ya tiene su decisión"),
  422: problema("Datos inválidos (todas las faltas en `errores`)"),
} as const;

export const erroresDeComunicacion = {
  ...erroresDeEscritura,
  409: problema("La decisión cambió desde que se la cargó (versión vieja)"),
  413: problema("Constancia demasiado grande"),
  415: problema("Tipo de constancia no permitido"),
  422: problema(
    "Sin decisión que comunicar, fecha inválida o anterior a la última comunicación, o constancia que no es del tipo declarado",
  ),
} as const;

/**
 * La ayuda de los textos escritos a mano que quedan en claro en la auditoría y en los eventos (T1-503; Ley 25.326,
 * arts. 4, 9 y 10): la cadena no se corrige ni se borra y sale entera en la entrega final (técnico 9.2.6). Un campo de
 * texto nuevo se clasifica antes: si suele nombrar a una persona, va a una tabla reservada y no acá.
 */
export const AYUDA_SIN_PERSONAS = "No escribas nombres ni datos de personas: queda en la auditoría, que no se corrige";

const linea = { type: "string", enum: LINEAS_DE_LA_CONCESION } as const;
const fecha = { type: "string", pattern: "^\\d{4}-\\d{2}-\\d{2}$" } as const;
const fechaOpcional = { type: ["string", "null"], pattern: "^\\d{4}-\\d{2}-\\d{2}$" } as const;
const decision = {
  type: ["string", "null"],
  enum: [...DECISIONES_DE_SISTEMA, null],
  description: "mantener_bcyl: el STC de BCyL con licencias; sistema_alternativo: otro que cumpla el técnico art. 9",
} as const;
const sistema = {
  type: ["string", "null"],
  maxLength: LARGO_MAXIMO_DEL_SISTEMA,
  description: `Nombre del sistema; obligatorio para el sistema alternativo (contrato 7.7.2). ${AYUDA_SIN_PERSONAS}`,
} as const;
const fundamento = {
  type: ["string", "null"],
  maxLength: LARGO_MAXIMO_DEL_FUNDAMENTO,
  description: `Licencias, certificaciones y adecuaciones que respaldan la decisión. ${AYUDA_SIN_PERSONAS}`,
} as const;

export const parametroId = {
  type: "object",
  required: ["id"],
  properties: { id: { type: "string", maxLength: 100 } },
} as const;

export const filtroDeDecisiones = {
  type: "object",
  additionalProperties: false,
  properties: {
    linea,
    despuesDe: { type: "string", maxLength: 100, description: "Id del último de la página anterior" },
    limite: { type: "integer", minimum: 1, maximum: 200, default: 50 },
  },
} as const;

export const filtroDeAvisos = {
  type: "object",
  additionalProperties: false,
  properties: {
    linea,
    despuesDe: { type: "string", maxLength: 200, description: "El `siguiente` de la página anterior" },
    limite: { type: "integer", minimum: 1, maximum: 200, default: 50 },
  },
} as const;

const camposDeDecision = {
  linea,
  firmaDelContrato: { ...fecha, description: "Firma del contrato: desde acá corren los 120 días (PBCG 3.2.11)" },
  tomaDePosesion: { ...fecha, description: "TdP: el sistema comunicado rige desde este día" },
  decision,
  decididaEl: fechaOpcional,
  sistema,
  fundamento,
} as const;

export const nuevaDecision = {
  type: "object",
  required: ["linea", "firmaDelContrato", "tomaDePosesion"],
  additionalProperties: false,
  properties: camposDeDecision,
} as const;

export const cambiosDeDecision = {
  type: "object",
  required: ["version"],
  additionalProperties: false,
  properties: { version: { type: "integer", minimum: 1 }, ...camposDeDecision },
} as const;

export const nuevaComunicacion = {
  type: "object",
  required: ["version", "comunicadaEl", "referencia", "constancia"],
  additionalProperties: false,
  properties: {
    version: { type: "integer", minimum: 1, description: "Versión de la decisión que se comunica" },
    comunicadaEl: { ...fecha, description: "Fecha de la nota a la AC" },
    referencia: {
      type: "string",
      minLength: 1,
      maxLength: LARGO_MAXIMO_DE_LA_REFERENCIA,
      description: `Número de la nota o del expediente. ${AYUDA_SIN_PERSONAS}`,
    },
    constancia: {
      type: "object",
      required: ["tipo", "contenido"],
      additionalProperties: false,
      properties: {
        tipo: { type: "string", maxLength: 100, description: "application/pdf, image/jpeg o image/png" },
        contenido: { type: "string", minLength: 4, pattern: "^[A-Za-z0-9+/]+={0,2}$", description: "Base64" },
      },
    },
  },
} as const;

// Respuestas.

const hitos = {
  type: "array",
  description: "Reloj desde la firma: día 120 de la transición y TdP (avisa 30 y 7 días antes)",
  items: {
    type: "object",
    properties: {
      hito: { type: "string", enum: HITOS },
      venceEl: { type: "string", format: "date", description: "Último día para comunicar por este hito" },
      estado: { type: "string", enum: ["en_curso", "por_vencer", "vencido", "cumplido"] },
    },
  },
} as const;

const comunicacion = {
  type: "object",
  properties: {
    id: { type: "string" },
    decision: { type: "string", enum: DECISIONES_DE_SISTEMA },
    sistema: { type: ["string", "null"] },
    comunicadaEl: { type: "string", format: "date" },
    referencia: { type: "string" },
    constancia: {
      type: "object",
      properties: {
        clave: { type: "string" },
        version: { type: "string" },
        huella: { type: "string", description: "SHA-256 del contenido, en hexadecimal" },
        tipo: { type: "string" },
        tamano: { type: "integer" },
      },
    },
    registradaPor: { type: "string" },
    registradaEn: { type: "string", format: "date-time" },
  },
} as const;

const datosDeDecision = {
  id: { type: "string" },
  empresaId: { type: "string" },
  linea: { type: "string" },
  firmaDelContrato: { type: "string", format: "date" },
  tomaDePosesion: { type: "string", format: "date" },
  decision: { type: ["string", "null"], enum: [...DECISIONES_DE_SISTEMA, null] },
  decididaEl: { type: ["string", "null"], format: "date" },
  sistema: { type: ["string", "null"] },
  fundamento: { type: ["string", "null"] },
  version: { type: "integer" },
  comunicacionVigente: { type: "boolean", description: "La AC conoce la decisión y el sistema actuales" },
  hitos,
} as const;

export const decisionDeSistema = {
  type: "object",
  properties: {
    ...datosDeDecision,
    registradoPor: { type: "string" },
    registradoEn: { type: "string", format: "date-time" },
    actualizadoEn: { type: "string", format: "date-time" },
    comunicaciones: { type: "array", items: comunicacion },
  },
} as const;

export const paginaDeDecisiones = {
  type: "object",
  properties: {
    decisiones: {
      type: "array",
      items: { type: "object", properties: { ...datosDeDecision, cantidadDeComunicaciones: { type: "integer" } } },
    },
    siguiente: { type: ["string", "null"] },
  },
} as const;

const aviso = {
  type: "object",
  properties: {
    id: { type: "string" },
    empresaId: { type: "string" },
    linea: { type: "string" },
    decisionId: { type: ["string", "null"], description: "`null` si la línea no tenía nada cargado" },
    falta: {
      type: ["string", "null"],
      enum: [...FALTAS_DEL_AVISO, null],
      description:
        "Qué faltaba al emitirlo: la decisión o solo la comunicación a la AC; `null` en un aviso anterior a que se guardara",
    },
    hito: { type: "string", enum: HITOS },
    umbralDias: { type: ["integer", "null"], description: "30 o 7; `null` si el hito ya estaba vencido" },
    vencido: { type: "boolean", description: "Se emitió con el hito ya vencido" },
    venceEl: { type: "string", format: "date", description: "Último día para comunicar por este hito" },
    restanteDias: { type: "integer", description: "Días que faltan hoy; negativo si ya pasaron" },
    emitidoEn: { type: "string", format: "date-time" },
    resuelto: { type: "boolean", description: "La línea hoy tiene la comunicación vigente" },
  },
} as const;

export const paginaDeAvisos = {
  type: "object",
  properties: { avisos: { type: "array", items: aviso }, siguiente: { type: ["string", "null"] } },
} as const;
