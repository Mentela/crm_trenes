// Esquemas JSON de las rutas del plan de respuesta: validan la entrada (ajv de Fastify) y alimentan el OpenAPI que
// publica `apps/api` en `/api/openapi.json`. Las respuestas declaran todas sus propiedades: lo que no está acá no sale.
import {
  CATEGORIAS_DE_PERSONAL,
  ESTADOS_DE_ACCION,
  TIPOS_DE_CAMBIO,
  TIPOS_DE_PARTICIPANTE,
} from "../dominio/planDeRespuesta.ts";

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
  400: problema("Consulta mal formada"),
  401: problema("Sin token o token inválido"),
  403: problema("Ningún rol permite leer"),
  404: problema("No existe o es de otra empresa, línea o ramal"),
} as const;

/** Los listados con un cursor opaco `(fecha, id)` (T1-155). */
export const erroresDeListadoPorFecha = {
  ...erroresDeLectura,
  422: problema("Cursor (`despuesDe`) mal formado: `cursor-invalido`"),
} as const;

export const erroresDeEscritura = {
  400: problema("Entrada mal formada"),
  401: problema("Sin token o token inválido"),
  403: problema("Ningún rol permite escribir"),
  404: problema("No existe, o la línea o el ramal están fuera del alcance del usuario"),
  409: problema("Otra persona lo cambió (versión vieja) o ya existe"),
  422: problema("No cumple con el plan de respuesta (todas las faltas en `errores`)"),
} as const;

const codigo = { type: "string", pattern: "^[a-z0-9][a-z0-9-]*$", maxLength: 60 } as const;
const fecha = { type: "string", pattern: "^\\d{4}-\\d{2}-\\d{2}$", description: "AAAA-MM-DD" } as const;
const fechaONulo = { type: ["string", "null"], pattern: "^\\d{4}-\\d{2}-\\d{2}$" } as const;
const instante = { type: "string", description: "ISO 8601 con zona horaria" } as const;
const textoCorto = { type: "string", maxLength: 400 } as const;
const textoLargo = { type: "string", maxLength: 8000 } as const;
const version = { type: "integer", minimum: 1, description: "Versión que se editó (409 si cambió)" } as const;
const idDe = (prefijo: string) => ({ type: "string", pattern: `^${prefijo}_[0-9a-f-]{36}$` }) as const;

export const parametroId = {
  type: "object",
  required: ["id"],
  properties: { id: { type: "string", maxLength: 60 } },
} as const;

const paginado = {
  despuesDe: { type: "string", maxLength: 60, description: "Id del último de la página anterior" },
  limite: { type: "integer", minimum: 1, maximum: 200 },
} as const;

/** Paginado de los listados por fecha descendente: el cursor lleva la fecha y el id del último (T1-155). */
const paginadoPorFecha = {
  despuesDe: {
    type: "string",
    maxLength: 200,
    description: "El `siguiente` de la página anterior, tal como vino (422 `cursor-invalido` si está mal formado)",
  },
  limite: paginado.limite,
} as const;

const siguientePorFecha = {
  type: ["string", "null"],
  description: "Cursor opaco de la página siguiente (se manda en `despuesDe`), o null si es la última",
} as const;

const registro = {
  conservarHasta: fecha,
  version: { type: "integer" },
  registradoPor: { type: "string" },
  registradoEn: instante,
  actualizadoEn: instante,
} as const;

// ---------------------------------------------------------------------------------------------------------------
// Versiones del PRE

const datosDeVersion = {
  titulo: textoCorto,
  documento: { ...textoCorto, description: "Referencia del documento del PRE (código y revisión)" },
  revisadaEl: { ...fecha, description: "Fecha de la revisión" },
  motivo: { type: "string", maxLength: 4000 },
  responsable: { type: "string", maxLength: 200 },
  vigenteDesde: { ...fecha, description: "Desde cuándo rige, una vez comunicada a la CNRT" },
} as const;

export const nuevaVersion = {
  type: "object",
  required: ["linea", "titulo", "documento", "revisadaEl", "motivo", "responsable", "vigenteDesde"],
  additionalProperties: false,
  properties: {
    linea: codigo,
    ...datosDeVersion,
    cambiosAtendidos: {
      type: "array",
      maxItems: 100,
      items: idDe("cpr"),
      description: "Cambios significativos que esta revisión atiende (cierran su revisión pendiente)",
    },
  },
} as const;

export const comunicacion = {
  type: "object",
  required: ["comunicadaEl", "constancia", "version"],
  additionalProperties: false,
  properties: { comunicadaEl: fecha, constancia: textoCorto, version },
} as const;

export const coordinacion = {
  type: "object",
  required: ["operador", "coordinadaEl", "constancia"],
  additionalProperties: false,
  properties: { operador: { type: "string", maxLength: 200 }, coordinadaEl: fecha, constancia: textoCorto },
} as const;

const coordinacionRegistrada = {
  type: "object",
  required: ["id", "operador", "coordinadaEl", "constancia", "registradoPor", "registradoEn"],
  properties: {
    id: { type: "string" },
    operador: { type: "string" },
    coordinadaEl: fecha,
    constancia: { type: "string" },
    registradoPor: { type: "string" },
    registradoEn: instante,
  },
} as const;

export const versionDelPre = {
  type: "object",
  properties: {
    id: { type: "string" },
    empresaId: { type: "string" },
    linea: { type: "string" },
    numero: { type: "integer" },
    ...datosDeVersion,
    cambiosAtendidos: { type: "array", items: { type: "string" } },
    comunicadaEl: fechaONulo,
    constanciaCnrt: { type: ["string", "null"] },
    coordinaciones: { type: "array", items: coordinacionRegistrada },
    ...registro,
  },
} as const;

/** Filtro por empresa de los listados del plan (la CNRT o quien ve varias elige de quién es el plan que mira). */
const empresaDelPlan = { type: "string", maxLength: 60, description: "Solo los registros de esta empresa" } as const;

export const filtroDeVersiones = {
  type: "object",
  additionalProperties: false,
  properties: { linea: codigo, empresa: empresaDelPlan, ...paginadoPorFecha },
} as const;

export const paginaDeVersiones = {
  type: "object",
  properties: { versiones: { type: "array", items: versionDelPre }, siguiente: siguientePorFecha },
} as const;

// ---------------------------------------------------------------------------------------------------------------
// Cambios significativos

export const nuevoCambio = {
  type: "object",
  required: ["linea", "tipo", "descripcion", "ocurridoEl"],
  additionalProperties: false,
  properties: {
    linea: codigo,
    tipo: { type: "string", enum: [...TIPOS_DE_CAMBIO] },
    descripcion: { type: "string", maxLength: 4000 },
    ocurridoEl: fecha,
  },
} as const;

export const cambioSignificativo = {
  type: "object",
  properties: {
    id: { type: "string" },
    empresaId: { type: "string" },
    linea: { type: "string" },
    tipo: { type: "string" },
    descripcion: { type: "string" },
    ocurridoEl: fecha,
    pendiente: { type: "boolean", description: "Ninguna versión lo atendió todavía" },
    atendidoPor: { type: ["string", "null"], description: "Id de la versión que lo atendió" },
    conservarHasta: fecha,
    registradoPor: { type: "string" },
    registradoEn: instante,
  },
} as const;

export const filtroDeCambios = {
  type: "object",
  additionalProperties: false,
  properties: { linea: codigo, pendientes: { type: "boolean" }, ...paginado },
} as const;

export const paginaDeCambios = {
  type: "object",
  properties: { cambios: { type: "array", items: cambioSignificativo }, siguiente: { type: ["string", "null"] } },
} as const;

// ---------------------------------------------------------------------------------------------------------------
// Situación del plan

const reloj = {
  base: fecha,
  vence: instante,
  avisoDesde: instante,
  estado: { type: "string", enum: ["en_curso", "por_vencer", "vencido"] },
} as const;

export const consultaDeSituacion = {
  type: "object",
  required: ["linea"],
  additionalProperties: false,
  properties: {
    linea: codigo,
    empresa: {
      type: "string",
      maxLength: 60,
      description: "Por omisión, la del usuario; para la CNRT, la concesionaria (o la única empresa de su alcance)",
    },
  },
} as const;

export const situacion = {
  type: "object",
  properties: {
    empresaId: { type: "string" },
    empresas: {
      type: "array",
      items: { type: "string" },
      description: "Empresas cuyo plan en la línea el usuario puede consultar (con algún registro, o la concesionaria)",
    },
    linea: { type: "string" },
    fecha,
    vigente: {
      type: "object",
      description: "Versión propia comunicada que rige, o el PRE del anexo 1 (SO-001 y SO-PE-001)",
      properties: {
        origen: { type: "string", enum: ["propio", "anexo_1"] },
        version: { anyOf: [versionDelPre, { type: "null" }] },
        documentos: { type: ["array", "null"], items: { type: "string" } },
      },
    },
    revision: {
      type: "object",
      description: "Reloj de 12 meses desde la última revisión (contrato 7.6.2.3)",
      properties: { ...reloj, ultimaVersion: { type: ["integer", "null"] } },
    },
    revisionPendiente: { type: "boolean" },
    cambiosPendientes: { type: "array", items: cambioSignificativo },
    simulacro: {
      type: "object",
      description: "Reloj de 12 meses desde el último simulacro (contrato 7.6.2.4)",
      properties: { ...reloj, ultimo: { type: ["string", "null"] } },
    },
  },
} as const;

// ---------------------------------------------------------------------------------------------------------------
// Simulacros

const participante = {
  type: "object",
  required: ["tipo", "nombre"],
  additionalProperties: false,
  properties: {
    tipo: { type: "string", enum: [...TIPOS_DE_PARTICIPANTE] },
    nombre: { type: "string", maxLength: 200 },
  },
} as const;

const evidencia = {
  type: ["object", "null"],
  required: ["referencia"],
  additionalProperties: false,
  properties: {
    referencia: textoCorto,
    huella: { type: ["string", "null"], description: "SHA-256 del archivo de la evidencia" },
  },
} as const;

const accion = {
  type: "object",
  required: ["descripcion", "responsable", "estado"],
  additionalProperties: false,
  properties: {
    descripcion: { type: "string", maxLength: 4000 },
    responsable: { type: "string", maxLength: 200 },
    vence: fechaONulo,
    estado: { type: "string", enum: [...ESTADOS_DE_ACCION] },
    evidencia,
  },
} as const;

const datosDeSimulacro = {
  linea: codigo,
  ramal: codigo,
  km: { type: "number", minimum: 0 },
  fecha,
  escenario: { type: "string", maxLength: 4000 },
  participantes: { type: "array", minItems: 1, maxItems: 100, items: participante },
  resultados: textoLargo,
  acciones: { type: "array", maxItems: 100, items: accion },
} as const;

export const nuevoSimulacro = {
  type: "object",
  required: ["linea", "ramal", "km", "fecha", "escenario", "participantes", "resultados", "acciones"],
  additionalProperties: false,
  properties: datosDeSimulacro,
} as const;

export const cambiosDeSimulacro = {
  type: "object",
  required: ["version"],
  additionalProperties: false,
  properties: { ...datosDeSimulacro, version },
} as const;

export const simulacro = {
  type: "object",
  properties: {
    id: { type: "string" },
    empresaId: { type: "string" },
    linea: { type: "string" },
    ramal: { type: "string" },
    km: { type: "number" },
    fecha,
    escenario: { type: "string" },
    participantes: {
      type: "array",
      items: { type: "object", properties: { tipo: { type: "string" }, nombre: { type: "string" } } },
    },
    resultados: { type: "string" },
    acciones: {
      type: "array",
      items: {
        type: "object",
        properties: {
          descripcion: { type: "string" },
          responsable: { type: "string" },
          vence: fechaONulo,
          estado: { type: "string" },
          evidencia: {
            type: ["object", "null"],
            properties: { referencia: { type: "string" }, huella: { type: ["string", "null"] } },
          },
        },
      },
    },
    ...registro,
  },
} as const;

export const filtroDeSimulacros = {
  type: "object",
  additionalProperties: false,
  properties: { linea: codigo, ramal: codigo, empresa: empresaDelPlan, ...paginadoPorFecha },
} as const;

export const paginaDeSimulacros = {
  type: "object",
  properties: { simulacros: { type: "array", items: simulacro }, siguiente: siguientePorFecha },
} as const;

// ---------------------------------------------------------------------------------------------------------------
// Personal y capacitaciones

export const nuevoPersonal = {
  type: "object",
  required: ["linea", "legajo", "nombre", "categoria"],
  additionalProperties: false,
  properties: {
    linea: codigo,
    legajo: { type: "string", maxLength: 40 },
    nombre: { type: "string", maxLength: 200 },
    categoria: { type: "string", enum: [...CATEGORIAS_DE_PERSONAL] },
  },
} as const;

export const cambiosDePersonal = {
  type: "object",
  required: ["version"],
  additionalProperties: false,
  properties: {
    linea: codigo,
    nombre: { type: "string", maxLength: 200 },
    categoria: { type: "string", enum: [...CATEGORIAS_DE_PERSONAL] },
    activo: { type: "boolean" },
    version,
  },
} as const;

export const personal = {
  type: "object",
  properties: {
    id: { type: "string" },
    empresaId: { type: "string" },
    linea: { type: "string" },
    legajo: { type: "string" },
    nombre: { type: "string" },
    categoria: { type: "string" },
    activo: { type: "boolean" },
    version: { type: "integer" },
    registradoEn: instante,
    actualizadoEn: instante,
  },
} as const;

export const filtroDePersonal = {
  type: "object",
  additionalProperties: false,
  properties: { linea: codigo, empresa: empresaDelPlan, ...paginado },
} as const;

export const paginaDePersonal = {
  type: "object",
  properties: { personal: { type: "array", items: personal }, siguiente: { type: ["string", "null"] } },
} as const;

const datosDeCapacitacion = {
  linea: codigo,
  fecha,
  contenido: { type: "string", maxLength: 4000 },
  instructor: { type: "string", maxLength: 200 },
  asistentes: {
    type: "array",
    minItems: 1,
    maxItems: 1000,
    items: { type: "string", maxLength: 40 },
    description: "Legajos del padrón de la empresa",
  },
  constancia: textoCorto,
} as const;

export const nuevaCapacitacion = {
  type: "object",
  required: ["linea", "fecha", "contenido", "instructor", "asistentes", "constancia"],
  additionalProperties: false,
  properties: datosDeCapacitacion,
} as const;

export const cambiosDeCapacitacion = {
  type: "object",
  required: ["version"],
  additionalProperties: false,
  properties: { ...datosDeCapacitacion, version },
} as const;

export const capacitacion = {
  type: "object",
  properties: {
    id: { type: "string" },
    empresaId: { type: "string" },
    linea: { type: "string" },
    fecha,
    contenido: { type: "string" },
    instructor: { type: "string" },
    asistentes: { type: "array", items: { type: "string" } },
    constancia: { type: "string" },
    ...registro,
  },
} as const;

export const filtroDeCapacitaciones = {
  type: "object",
  additionalProperties: false,
  properties: {
    linea: codigo,
    empresa: empresaDelPlan,
    anio: { type: "integer", minimum: 2000, maximum: 2200 },
    ...paginadoPorFecha,
  },
} as const;

export const paginaDeCapacitaciones = {
  type: "object",
  properties: { capacitaciones: { type: "array", items: capacitacion }, siguiente: siguientePorFecha },
} as const;

export const consultaAnual = {
  type: "object",
  required: ["anio"],
  additionalProperties: false,
  properties: {
    anio: { type: "integer", minimum: 2000, maximum: 2200, description: "Año calendario" },
    linea: codigo,
    empresa: { type: "string", maxLength: 60 },
  },
} as const;

export const consultaDeExportacion = {
  ...consultaAnual,
  properties: { ...consultaAnual.properties, formato: { type: "string", enum: ["json", "csv"] } },
} as const;

export const sinCapacitacion = {
  type: "object",
  properties: {
    anio: { type: "integer" },
    personal: {
      type: "array",
      items: {
        type: "object",
        properties: {
          id: { type: "string" },
          empresaId: { type: "string" },
          linea: { type: "string" },
          legajo: { type: "string" },
          nombre: { type: "string" },
          categoria: { type: "string" },
        },
      },
    },
  },
} as const;

export const exportacionDeCapacitaciones = {
  description: "Registro del año en JSON o, con `formato=csv`, un CSV (text/csv) con una fila por asistente",
  type: "object",
  properties: {
    anio: { type: "integer" },
    capacitaciones: {
      type: "array",
      items: {
        type: "object",
        properties: {
          id: { type: "string" },
          empresaId: { type: "string" },
          linea: { type: "string" },
          fecha,
          contenido: { type: "string" },
          instructor: { type: "string" },
          constancia: { type: "string" },
          asistentes: {
            type: "array",
            items: {
              type: "object",
              properties: {
                legajo: { type: "string" },
                nombre: { type: ["string", "null"] },
                categoria: { type: ["string", "null"] },
              },
            },
          },
        },
      },
    },
  },
} as const;
