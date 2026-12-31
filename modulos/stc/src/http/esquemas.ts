// Esquemas JSON de las rutas del sistema conectado: validan la entrada (ajv de Fastify) y alimentan el OpenAPI que
// publica `apps/api` en `/api/openapi.json`.
import { TIPOS_DE_INSTRUMENTO, TIPOS_DE_SISTEMA } from "../dominio/catalogos.ts";
import { LARGO_MAXIMO } from "../dominio/sistemaConectado.ts";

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
  404: problema("No existe o es de otra empresa o línea"),
} as const;

export const erroresDeEscritura = {
  400: problema("Entrada mal formada"),
  401: problema("Sin token o token inválido"),
  403: problema("Solo el concesionario configura el sistema conectado y sus instrumentos (separación de funciones)"),
  404: problema("No existe, o la línea está fuera del alcance del usuario"),
  409: problema(
    "La línea ya tiene un sistema conectado que rige desde esa fecha, el instrumento ya está cargado, u otra persona lo cambió (versión vieja)",
  ),
  422: problema("El sistema conectado no es válido (todas las faltas en `errores`)"),
} as const;

const codigo = { type: "string", pattern: "^[a-z0-9][a-z0-9-]*$", maxLength: 60 } as const;
const fecha = { type: "string", pattern: "^\\d{4}-\\d{2}-\\d{2}$" } as const;
const texto = { type: "string", maxLength: LARGO_MAXIMO + 50 } as const;

const instrumento = {
  type: ["object", "null"],
  description: "Licencia o contrato que respalda el sistema (contrato 7.7.2); null solo para el simulador",
  required: ["tipo", "referencia", "vigenteDesde", "venceEl"],
  additionalProperties: false,
  properties: {
    tipo: { type: "string", enum: TIPOS_DE_INSTRUMENTO },
    referencia: texto,
    vigenteDesde: fecha,
    venceEl: { ...fecha, description: "Último día de vigencia" },
  },
} as const;

const camposDeInstrumento = {
  tipo: { type: "string", enum: TIPOS_DE_INSTRUMENTO },
  referencia: texto,
  vigenteDesde: fecha,
  venceEl: { ...fecha, description: "Último día de vigencia" },
} as const;

const campos = {
  linea: { ...codigo, description: "belgrano, san-martin o urquiza" },
  tipo: { type: "string", enum: TIPOS_DE_SISTEMA },
  nombre: texto,
  instrumento,
  rigeDesde: { ...fecha, description: "Desde cuándo rige esta configuración en la línea" },
} as const;

export const parametroId = {
  type: "object",
  required: ["id"],
  properties: { id: { type: "string", maxLength: 100 } },
} as const;

export const parametrosDeRenovacion = {
  type: "object",
  required: ["id", "renovacionId"],
  properties: { id: { type: "string", maxLength: 100 }, renovacionId: { type: "string", maxLength: 100 } },
} as const;

export const nuevaRenovacion = {
  type: "object",
  description: "Licencia o contrato que renueva el del sistema, con su vigencia (contrato 7.7.2)",
  required: ["tipo", "referencia", "vigenteDesde", "venceEl"],
  additionalProperties: false,
  properties: camposDeInstrumento,
} as const;

export const cambiosDeRenovacion = {
  type: "object",
  required: ["version"],
  additionalProperties: false,
  properties: { version: { type: "integer", minimum: 1 }, ...camposDeInstrumento },
} as const;

export const filtroDeSistemas = {
  type: "object",
  additionalProperties: false,
  properties: {
    linea: codigo,
    despuesDe: { type: "string", maxLength: 100, description: "Id del último de la página anterior" },
    limite: { type: "integer", minimum: 1, maximum: 200, default: 50 },
  },
} as const;

export const filtroDeAvisos = {
  type: "object",
  additionalProperties: false,
  properties: {
    despuesDe: { type: "string", maxLength: 200, description: "`siguiente` de la página anterior" },
    limite: { type: "integer", minimum: 1, maximum: 200, default: 50 },
  },
} as const;

export const erroresDeAvisos = {
  400: problema("Entrada mal formada, o `cursor-invalido` si `despuesDe` no es el `siguiente` de una página anterior"),
  401: problema("Sin token o token inválido"),
  403: problema("Solo el concesionario ve los avisos"),
} as const;

export const nuevoSistema = {
  type: "object",
  required: ["linea", "tipo", "nombre", "instrumento", "rigeDesde"],
  additionalProperties: false,
  properties: campos,
} as const;

export const cambiosDeSistema = {
  type: "object",
  required: ["version"],
  additionalProperties: false,
  properties: { version: { type: "integer", minimum: 1 }, ...campos },
} as const;

// Respuestas.

export const renovacion = {
  type: "object",
  properties: {
    id: { type: "string" },
    sistemaId: { type: "string" },
    empresaId: { type: "string" },
    linea: { type: "string" },
    tipo: { type: "string", enum: TIPOS_DE_INSTRUMENTO },
    referencia: { type: "string" },
    vigenteDesde: { type: "string", format: "date" },
    venceEl: { type: "string", format: "date" },
    conservarHasta: { type: "string", format: "date", description: "Fin de la concesión más 10 años" },
    version: { type: "integer" },
    registradoPor: { type: "string" },
    registradoEn: { type: "string", format: "date-time" },
    actualizadoEn: { type: "string", format: "date-time" },
  },
} as const;

export const sistema = {
  type: "object",
  properties: {
    id: { type: "string" },
    empresaId: { type: "string" },
    linea: { type: "string" },
    tipo: { type: "string", enum: TIPOS_DE_SISTEMA },
    nombre: { type: "string" },
    instrumento: {
      type: ["object", "null"],
      properties: {
        tipo: { type: "string", enum: TIPOS_DE_INSTRUMENTO },
        referencia: { type: "string" },
        vigenteDesde: { type: "string", format: "date" },
        venceEl: { type: "string", format: "date" },
      },
    },
    renovaciones: {
      type: "array",
      description: "Licencias o contratos cargados después del alta, por inicio de vigencia",
      items: renovacion,
    },
    rigeDesde: { type: "string", format: "date" },
    conservarHasta: { type: "string", format: "date", description: "Fin de la concesión más 10 años" },
    version: { type: "integer" },
    registradoPor: { type: "string" },
    registradoEn: { type: "string", format: "date-time" },
    actualizadoEn: { type: "string", format: "date-time" },
  },
} as const;

export const paginaDeSistemas = {
  type: "object",
  properties: {
    sistemas: { type: "array", items: sistema },
    siguiente: { type: ["string", "null"], description: "`despuesDe` de la página siguiente; null si no hay" },
  },
} as const;

export const paginaDeAvisos = {
  type: "object",
  properties: {
    avisos: {
      type: "array",
      items: {
        type: "object",
        properties: {
          id: { type: "string" },
          tipo: {
            type: "string",
            enum: ["licencia-por-vencer", "licencia-vencida", "linea-sin-sistema"],
            description: "`licencia-…` es la licencia o el contrato de la línea",
          },
          empresaId: { type: "string" },
          linea: { type: "string" },
          sinResolver: { type: "boolean", description: "La línea sigue hoy en la situación que se avisó" },
          motivo: {
            type: ["string", "null"],
            enum: ["sin-sistema", "simulador", "instrumento-no-vigente", null],
            description:
              "Solo en `linea-sin-sistema`: no tiene ninguno, tiene el simulador, o tiene uno real sin una licencia o un contrato vigente",
          },
          sistemaId: { type: ["string", "null"], description: "null si la línea no tenía ningún sistema conectado" },
          referencia: {
            type: ["string", "null"],
            description: "Referencia de la licencia o el contrato; null en `linea-sin-sistema`",
          },
          venceEl: {
            type: "string",
            format: "date",
            description: "Último día del plazo: el de vigencia del instrumento, o el anterior a la toma de posesión",
          },
          restanteDias: {
            type: "integer",
            description: "Días civiles que faltan hoy para `venceEl`; negativo, los que pasaron",
          },
          umbralDias: {
            type: ["integer", "null"],
            description: "Anticipación del aviso (90 o 30; 30 o 7 antes de la TdP); null en el de cada día hábil",
          },
          avisadoEl: {
            type: "string",
            format: "date",
            description:
              "Fecha argentina. En `licencia-vencida` y `linea-sin-sistema`, el día en que el aviso tenía que salir, aunque un reintento lo haya emitido al día siguiente; en `licencia-por-vencer`, el día en que salió",
          },
        },
      },
    },
    siguiente: { type: ["string", "null"], description: "`despuesDe` de la página siguiente; null si no hay" },
  },
} as const;
