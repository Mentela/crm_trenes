// Esquemas JSON de las rutas de los convenios con el operador de pasajeros (T1-32): validan la entrada (ajv de Fastify)
// y alimentan el OpenAPI que publica `apps/api`. Las respuestas declaran todas sus propiedades y nada más.
import { IDS_DE_CONVENIOS, MEDIOS_DE_AVISO, TIPOS_DE_DEMANDA } from "../dominio/convenios.ts";
import { esquemaDeProblema } from "./esquemas.ts";

const problema = (description: string) => ({ description, ...esquemaDeProblema });

export const erroresDeLecturaDeConvenios = {
  400: problema("Consulta mal formada"),
  401: problema("Sin token o token inválido"),
  403: problema("Ningún rol permite leer"),
  404: problema("No existe, el suceso no tiene convenio, o el suceso es de otra empresa, línea o ramal"),
} as const;

export const erroresDeEstadistica = {
  400: problema("Consulta mal formada"),
  401: problema("Sin token o token inválido"),
  403: problema("Ningún rol permite leer"),
  422: problema("Período o corte inválidos (en `errores`)"),
} as const;

export const erroresDeEscrituraDeConvenios = {
  400: problema("Entrada mal formada"),
  401: problema("Sin token o token inválido"),
  403: problema("Ningún rol permite escribir"),
  404: problema("No existe, o el suceso es de otra empresa, línea o ramal"),
  409: problema("El suceso ya tiene convenio, o la demanda ya tiene su aviso"),
  422: problema("Datos inválidos, convenio de otra línea o suceso sin convenio (en `errores`)"),
} as const;

const textoONulo = { type: ["string", "null"] } as const;
const codigo = { type: "string", pattern: "^[a-z0-9][a-z0-9-]*$", maxLength: 60 } as const;
const idDe = (prefijo: string) => ({ type: "string", pattern: `^${prefijo}_[0-9a-f-]{36}$`, maxLength: 60 }) as const;
const instante = { type: "string", minLength: 1, maxLength: 40, description: "ISO 8601 con zona horaria" } as const;
const sha256 = { type: "string", maxLength: 64, description: "SHA-256 en hexadecimal" } as const;
const plazo = { type: "string", enum: ["48_horas_corridas", "2_dias_habiles"] } as const;
const calendario = { type: "string", enum: ["corrido", "habiles_administrativos"] } as const;
const estado = { type: "string", enum: ["en_curso", "por_vencer", "vencido", "cumplido", "cumplido_tarde"] } as const;

export const parametroDeDemanda = { type: "object", required: ["id"], properties: { id: idDe("dem") } } as const;

export const convenio = {
  type: "object",
  properties: {
    id: { type: "string" },
    nombre: { type: "string" },
    operador: { type: "string" },
    lineas: { type: "array", items: { type: "string" } },
    norma: { type: "string" },
    plazoDeAviso: plazo,
    calendario,
    interpretacion: textoONulo,
  },
} as const;

export const catalogo = {
  type: "object",
  properties: { convenios: { type: "array", items: convenio } },
} as const;

export const nuevoVinculo = {
  type: "object",
  required: ["convenio", "tren"],
  additionalProperties: false,
  properties: {
    convenio: { type: "string", enum: IDS_DE_CONVENIOS, description: "Id del convenio del catálogo" },
    tren: { type: "string", maxLength: 60, description: "Tren de pasajeros involucrado (número o servicio)" },
  },
} as const;

export const nuevaDemanda = {
  type: "object",
  required: ["tipo", "referencia", "recibidaEn"],
  additionalProperties: false,
  properties: {
    tipo: { type: "string", enum: TIPOS_DE_DEMANDA },
    referencia: {
      type: "string",
      maxLength: 200,
      description: "Número de expediente judicial o de reclamo, sin datos personales",
    },
    recibidaEn: { ...instante, description: "Recepción: desde ahí corre el plazo del convenio" },
  },
} as const;

export const nuevoAviso = {
  type: "object",
  required: ["enviadoEn", "medio", "destinatario", "copia", "constancia"],
  additionalProperties: false,
  properties: {
    enviadoEn: { ...instante, description: "Cuándo salió el aviso: cumple el reloj" },
    medio: { type: "string", enum: MEDIOS_DE_AVISO, description: "Medio fehaciente" },
    destinatario: { type: "string", maxLength: 200 },
    copia: {
      type: "object",
      required: ["nombre", "huella"],
      additionalProperties: false,
      description: "La copia de lo recibido, adjunta al aviso",
      properties: { nombre: { type: "string", maxLength: 200 }, huella: sha256 },
    },
    constancia: {
      type: "object",
      required: ["referencia", "huella"],
      additionalProperties: false,
      description: "Constancia del envío (carta documento, acuse, GDE)",
      properties: { referencia: { type: "string", maxLength: 200 }, huella: sha256 },
    },
  },
} as const;

const propiedadesDelVinculo = {
  id: { type: "string" },
  sucesoId: { type: "string" },
  numero: { type: "string" },
  linea: { type: "string" },
  ramal: { type: "string" },
  convenio,
  tren: { type: "string" },
  registradoPor: { type: "string" },
  registradoEn: { type: "string" },
} as const;

export const vinculo = { type: "object", properties: propiedadesDelVinculo } as const;

const propiedadesDeLaDemanda = {
  id: { type: "string" },
  sucesoId: { type: "string" },
  convenio: { type: "string" },
  tipo: { type: "string", enum: TIPOS_DE_DEMANDA },
  referencia: { type: "string" },
  recibidaEn: { type: "string" },
  plazo,
  calendario,
  vence: { type: "string" },
  estado,
  aviso: {
    type: ["object", "null"],
    properties: {
      enviadoEn: { type: "string" },
      medio: { type: "string", enum: MEDIOS_DE_AVISO },
      destinatario: { type: "string" },
      copia: { type: "object", properties: { nombre: { type: "string" }, huella: { type: "string" } } },
      constancia: { type: "object", properties: { referencia: { type: "string" }, huella: { type: "string" } } },
      enPlazo: { type: "boolean" },
      registradoPor: { type: "string" },
      registradoEn: { type: "string" },
    },
  },
  registradoPor: { type: "string" },
  registradoEn: { type: "string" },
} as const;

export const demanda = { type: "object", properties: propiedadesDeLaDemanda } as const;

export const vinculoConDemandas = {
  type: "object",
  properties: { ...propiedadesDelVinculo, demandas: { type: "array", items: demanda } },
} as const;

export const demandasDelSuceso = {
  type: "object",
  properties: { sucesoId: { type: "string" }, demandas: { type: "array", items: demanda } },
} as const;

const demandaListada = {
  type: "object",
  properties: {
    ...propiedadesDeLaDemanda,
    numero: { type: "string" },
    linea: { type: "string" },
    ramal: { type: "string" },
  },
} as const;

const paginado = {
  linea: codigo,
  ramal: codigo,
  convenio: { type: "string", enum: IDS_DE_CONVENIOS },
  despuesDe: { type: "string", maxLength: 60, description: "Id del último de la página anterior" },
  limite: { type: "integer", minimum: 1, maximum: 200 },
} as const;

export const filtroDeVinculos = { type: "object", additionalProperties: false, properties: paginado } as const;

export const filtroDeDemandas = {
  type: "object",
  additionalProperties: false,
  properties: { ...paginado, pendientes: { type: "boolean", description: "Solo las que esperan el aviso" } },
} as const;

export const paginaDeVinculos = {
  type: "object",
  properties: { vinculos: { type: "array", items: vinculo }, siguiente: textoONulo },
} as const;

export const paginaDeDemandas = {
  type: "object",
  properties: { demandas: { type: "array", items: demandaListada }, siguiente: textoONulo },
} as const;

export const pedidoDeEstadistica = {
  type: "object",
  required: ["desde", "hasta"],
  additionalProperties: false,
  properties: {
    desde: { type: "string", maxLength: 10, description: "AAAA-MM-DD, por la fecha del suceso en Argentina" },
    hasta: { type: "string", maxLength: 10, description: "AAAA-MM-DD, incluido" },
    corte: { ...instante, description: "Solo lo registrado hasta este instante (por omisión, ahora)" },
    linea: codigo,
    ramal: codigo,
  },
} as const;

const suma = {
  sucesos: { type: "integer" },
  accidentes: { type: "integer" },
  incidentes: { type: "integer" },
  porGravedad: {
    type: "object",
    properties: {
      accidente_grave: { type: "integer" },
      accidente_leve: { type: "integer" },
      incidente_grave: { type: "integer" },
      incidente: { type: "integer" },
    },
  },
  victimasFatales: { type: "integer" },
  heridosGraves: { type: "integer" },
  heridosLeves: { type: "integer" },
  demandas: { type: "integer" },
  demandasAvisadas: { type: "integer" },
  demandasAvisadasEnPlazo: { type: "integer" },
} as const;

export const estadistica = {
  type: "object",
  properties: {
    periodo: { type: "object", properties: { desde: { type: "string" }, hasta: { type: "string" } } },
    corte: { type: "string" },
    filtro: { type: "object", properties: { linea: textoONulo, ramal: textoONulo } },
    convenios: {
      type: "array",
      items: { type: "object", properties: { convenio: { type: "string" }, nombre: { type: "string" }, ...suma } },
    },
    total: { type: "object", properties: suma },
    huella: { ...sha256, description: "SHA-256 del período, el corte, el filtro y los números" },
  },
} as const;
