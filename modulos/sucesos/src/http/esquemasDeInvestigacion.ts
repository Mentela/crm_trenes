// Esquemas JSON de las rutas del informe de investigación, las medidas correctivas y el cierre del suceso (T1-30):
// validan la entrada (ajv de Fastify) y alimentan el OpenAPI que publica `apps/api`. Las respuestas declaran todas sus
// propiedades y nada más: lo que no está acá no sale.
import { esquemaDeProblema } from "./esquemas.ts";

const problema = (description: string) => ({ description, ...esquemaDeProblema });

export const erroresDeLecturaDeInvestigacion = {
  400: problema("Consulta mal formada"),
  401: problema("Sin token o token inválido"),
  403: problema("Ningún rol permite leer"),
  404: problema("No existe, o el suceso es de otra empresa, línea o ramal"),
} as const;

export const erroresDeEscrituraDeInvestigacion = {
  400: problema("Entrada mal formada"),
  401: problema("Sin token o token inválido"),
  403: problema("Ningún rol permite escribir, o quien firma no es del concesionario dueño del suceso"),
  404: problema("No existe, o el suceso es de otra empresa, línea o ramal"),
  409: problema("Versión vieja, ya existe, ya está firmado, cumplido o verificado, o el suceso está cerrado"),
  422: problema("Datos inválidos o lo que falta para firmar, cumplir, verificar o cerrar (todo en `errores`)"),
} as const;

const textoONulo = { type: ["string", "null"] } as const;
const codigo = { type: "string", pattern: "^[a-z0-9][a-z0-9-]*$", maxLength: 60 } as const;
const idDe = (prefijo: string) => ({ type: "string", pattern: `^${prefijo}_[0-9a-f-]{36}$`, maxLength: 60 }) as const;
const instante = { type: "string", minLength: 1, maxLength: 40, description: "ISO 8601 con zona horaria" } as const;
const versionLeida = (de: string) =>
  ({ type: "integer", minimum: 1, description: `Versión ${de} que se leyó (409 si cambió)` }) as const;
/** Ley 25.326, art. 10 (T1-494): quién lee el original lo decide `aplicacion/reservasAMano.ts`. */
const TAPADO_A_MANO =
  "Si se reservó a mano al emitir el registro para la CNRT, «[reservado]» a quien no es del concesionario";
const ORIGENES = ["investigacion", "cnrt", "jst", "otra_autoridad"] as const;
const ESTADOS = ["pendiente", "cumplida", "verificada"] as const;

export const parametroDeInforme = { type: "object", required: ["id"], properties: { id: idDe("inv") } } as const;
export const parametroDeMedida = { type: "object", required: ["id"], properties: { id: idDe("med") } } as const;

const propiedadesDelInforme = {
  causas: {
    type: "array",
    maxItems: 50,
    items: { type: "string", maxLength: 2000 },
    description: "Las causas del suceso (técnico 8.3.4); al menos una para firmarlo",
  },
  conclusiones: { type: ["string", "null"], maxLength: 8000 },
  fundamentoSinMedidas: {
    type: ["string", "null"],
    maxLength: 4000,
    description: "Por qué no hacen falta medidas correctivas, si no las hay (REQ-SUC-009)",
  },
} as const;

export const nuevoInforme = { type: "object", additionalProperties: false, properties: propiedadesDelInforme } as const;

export const cambiosDelInforme = {
  type: "object",
  required: ["version"],
  additionalProperties: false,
  properties: { ...propiedadesDelInforme, version: versionLeida("del informe") },
} as const;

export const firmaDelInforme = {
  type: "object",
  required: ["version"],
  additionalProperties: false,
  properties: { version: versionLeida("del informe") },
} as const;

export const informe = {
  type: "object",
  properties: {
    id: { type: "string" },
    sucesoId: { type: "string" },
    numero: { type: "string" },
    linea: { type: "string" },
    ramal: { type: "string" },
    causas: { type: "array", items: { type: "string" }, description: TAPADO_A_MANO },
    conclusiones: textoONulo,
    fundamentoSinMedidas: textoONulo,
    cronograma: {
      type: "array",
      description: "Las medidas de la investigación propia, por vencimiento",
      items: {
        type: "object",
        properties: {
          id: { type: "string" },
          descripcion: { type: "string", description: TAPADO_A_MANO },
          responsable: { type: "string" },
          vence: { type: "string", description: "AAAA-MM-DD" },
        },
      },
    },
    firmado: { type: "boolean" },
    firmadoPor: textoONulo,
    firmadoEn: textoONulo,
    huella: { ...textoONulo, description: "SHA-256 de lo firmado; null si algún texto salió «[reservado]»" },
    version: { type: "integer" },
    registradoPor: { type: "string" },
    registradoEn: { type: "string" },
    actualizadoEn: { type: "string" },
  },
} as const;

export const filtroDeInformes = {
  type: "object",
  additionalProperties: false,
  properties: {
    linea: codigo,
    ramal: codigo,
    firmado: { type: "boolean" },
    despuesDe: { type: "string", maxLength: 60, description: "Id del último de la página anterior" },
    limite: { type: "integer", minimum: 1, maximum: 200 },
  },
} as const;

export const paginaDeInformes = {
  type: "object",
  properties: { informes: { type: "array", items: informe }, siguiente: textoONulo },
} as const;

export const nuevaMedida = {
  type: "object",
  required: ["origen", "descripcion", "responsable", "vence"],
  additionalProperties: false,
  properties: {
    origen: { type: "string", enum: ORIGENES, description: "Técnico 8.2.1 y contrato 7.6.3.1" },
    autoridad: {
      type: ["string", "null"],
      maxLength: 200,
      description: "La autoridad, si el origen es otra_autoridad",
    },
    descripcion: { type: "string", maxLength: 4000 },
    responsable: { type: "string", maxLength: 200, description: "Cargo o área responsable, no una persona" },
    vence: {
      type: "string",
      pattern: "^\\d{4}-\\d{2}-\\d{2}$",
      description: "AAAA-MM-DD: el plazo que fijó la autoridad o, si no lo fijó, uno razonable",
    },
  },
} as const;

export const cumplimientoDeMedida = {
  type: "object",
  required: ["cumplidaEn", "version"],
  additionalProperties: false,
  properties: {
    cumplidaEn: { ...instante, description: "Cuándo se aplicó la medida" },
    version: versionLeida("de la medida"),
  },
} as const;

export const verificacionDeMedida = {
  type: "object",
  required: ["verificadaEn", "evaluacionDeEficacia", "version"],
  additionalProperties: false,
  properties: {
    verificadaEn: { ...instante, description: "Cuándo se verificó su eficacia" },
    evaluacionDeEficacia: { type: "string", maxLength: 8000, description: "Técnico 8.3.5 y contrato 7.6.4.4" },
    version: versionLeida("de la medida"),
  },
} as const;

export const medida = {
  type: "object",
  properties: {
    id: { type: "string" },
    sucesoId: { type: "string" },
    numero: { type: "string" },
    linea: { type: "string" },
    ramal: { type: "string" },
    origen: { type: "string", enum: ORIGENES },
    autoridad: textoONulo,
    descripcion: { type: "string", description: TAPADO_A_MANO },
    responsable: { type: "string" },
    vence: { type: "string", description: "AAAA-MM-DD" },
    estado: { type: "string", enum: ESTADOS },
    vencida: { type: "boolean", description: "Pendiente con el vencimiento ya pasado" },
    alertadaEn: { ...textoONulo, description: "Cuándo avisó la alerta de vencida" },
    informeId: textoONulo,
    cumplidaEn: textoONulo,
    verificadaEn: textoONulo,
    evaluacionDeEficacia: textoONulo,
    evidencias: { type: "array", items: { type: "string" }, description: "Ids de las evidencias adjuntas" },
    version: { type: "integer" },
    registradoPor: { type: "string" },
    registradoEn: { type: "string" },
  },
} as const;

export const medidasDelSuceso = {
  type: "object",
  properties: { sucesoId: { type: "string" }, medidas: { type: "array", items: medida } },
} as const;

export const filtroDeMedidas = {
  type: "object",
  additionalProperties: false,
  properties: {
    linea: codigo,
    ramal: codigo,
    estado: { type: "string", enum: ESTADOS },
    vencidas: {
      type: "boolean",
      description: "true: solo las pendientes con el vencimiento ya pasado; false: todas menos esas",
    },
    despuesDe: { type: "string", maxLength: 60, description: "Id de la última de la página anterior" },
    limite: { type: "integer", minimum: 1, maximum: 200 },
  },
} as const;

export const paginaDeMedidas = {
  type: "object",
  properties: { medidas: { type: "array", items: medida }, siguiente: textoONulo },
} as const;

export const pedidoDeCierre = {
  type: "object",
  required: ["version"],
  additionalProperties: false,
  properties: { version: versionLeida("del suceso") },
} as const;

export const sucesoCerrado = {
  type: "object",
  properties: {
    sucesoId: { type: "string" },
    numero: { type: "string" },
    estado: { type: "string", enum: ["cerrado"] },
    cerradoEn: { type: "string" },
    cerradoPor: { type: "string" },
    informeId: { type: "string" },
    version: { type: "integer", description: "Versión nueva del suceso" },
  },
} as const;
