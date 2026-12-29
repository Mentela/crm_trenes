// Esquemas JSON de las rutas del expediente (T1-24): validan la entrada (ajv de Fastify) y alimentan el OpenAPI que
// publica `apps/api`. Las respuestas declaran todas sus propiedades: lo que no está acá no sale. Un documento reservado
// (Ley 25.326) sale con `contenido`, `huella` y `motivo` en null.
import { DOCUMENTOS_DEL_EXPEDIENTE, FIRMANTES } from "../dominio/expediente.ts";
import { esquemaDeProblema } from "./esquemas.ts";

const problema = (description: string) => ({ description, ...esquemaDeProblema });

export const erroresDeLecturaDelExpediente = {
  400: problema("Consulta mal formada"),
  401: problema("Sin token o token inválido"),
  403: problema("Ningún rol permite leer"),
  404: problema("No existe, o el suceso es de otra empresa, línea o ramal"),
} as const;

export const erroresDeEscrituraDelExpediente = {
  400: problema("Entrada mal formada"),
  401: problema("Sin token o token inválido"),
  403: problema("Ningún rol permite escribir"),
  404: problema("No existe, o el suceso es de otra empresa, línea o ramal"),
  409: problema("Versión vieja, ya existe, ya se presentó o el expediente no está abierto"),
  422: problema("Expediente incompleto, firma que el formulario no pide o corrección sin motivo"),
} as const;

const TIPOS = Object.keys(DOCUMENTOS_DEL_EXPEDIENTE);
const CARGOS = Object.keys(FIRMANTES);
const textoONulo = { type: ["string", "null"] } as const;
const version = { type: "integer", minimum: 1, description: "Versión que se editó (409 si cambió)" } as const;
const idDe = (prefijo: string) => ({ type: "string", pattern: `^${prefijo}_[0-9a-f-]{36}$`, maxLength: 60 }) as const;

export const parametroDeDocumento = {
  type: "object",
  required: ["id"],
  properties: { id: idDe("doc") },
} as const;

export const parametroDeFirma = {
  type: "object",
  required: ["id"],
  properties: { id: idDe("fir") },
} as const;

const pasoANivel = {
  type: ["string", "null"],
  enum: ["regular", "cruce_irregular", null],
  description: "Paso a nivel o cruce irregular del suceso (SO-PE-001 V.3.3)",
} as const;

const datosDelExpediente = {
  conOperador: { type: "boolean", description: "Un tren de un operador: exige el acta conjunta (SO-001 IV.4.5)" },
  conDanos: { type: "boolean", description: "Hubo daños: con terceros o corte de vía, exige la planilla /04" },
  pasoANivel,
  empresaOperadora: {
    type: ["string", "null"],
    minLength: 1,
    maxLength: 100,
    pattern: "\\S",
    description:
      "Empresa operadora del tren: solo un usuario suyo, con rol operador, firma por el operador (SO-PE-001 V.5)",
  },
} as const;

export const nuevoExpediente = {
  type: "object",
  required: ["conOperador", "conDanos", "pasoANivel"],
  additionalProperties: false,
  properties: datosDelExpediente,
} as const;

export const cambiosDelExpediente = {
  type: "object",
  required: ["version"],
  additionalProperties: false,
  properties: { ...datosDelExpediente, version },
} as const;

export const pedidoDePresentacion = {
  type: "object",
  required: ["version"],
  additionalProperties: false,
  properties: { version },
} as const;

/** Los campos del formulario: texto por clave. */
const contenido = {
  type: "object",
  maxProperties: 60,
  propertyNames: { pattern: "^[a-z][a-z0-9_]*$", maxLength: 60 },
  additionalProperties: { type: "string", maxLength: 8000 },
  description: "Campos del formulario (los obligatorios de cada tipo, en `dominio/expediente.ts`)",
} as const;

export const nuevoDocumento = {
  type: "object",
  required: ["tipo", "contenido"],
  additionalProperties: false,
  properties: { tipo: { type: "string", enum: TIPOS }, contenido },
} as const;

export const nuevaVersionDeDocumento = {
  type: "object",
  required: ["contenido", "motivo"],
  additionalProperties: false,
  properties: { contenido, motivo: { type: "string", minLength: 1, maxLength: 4000 } },
} as const;

export const nuevaFirma = {
  type: "object",
  required: ["firmante", "version"],
  additionalProperties: false,
  properties: {
    firmante: { type: "string", enum: CARGOS, description: "Cargo que firma" },
    version: { type: "integer", minimum: 1, description: "Número de la versión que se leyó y se firma" },
  },
} as const;

const firma = {
  type: "object",
  properties: {
    id: { type: "string" },
    firmante: { type: "string" },
    firmadoPor: { type: "string" },
    cargoOcupado: {
      type: ["string", "null"],
      description:
        "Cargo con el que firmó, como lo ocupaba quien firmó (cargo, cargo@linea o cargo@linea/ramal; ADR 0013). Null en firmas anteriores a T1-91",
    },
    firmadoEn: { type: "string" },
  },
} as const;

const contenidoDeRespuesta = {
  type: ["object", "null"],
  additionalProperties: { type: "string" },
  description: "Null si el documento es reservado",
} as const;

const propiedadesDelDocumento = {
  id: { type: "string" },
  sucesoId: { type: "string" },
  tipo: { type: "string" },
  nombre: { type: "string" },
  formulario: { type: "string" },
  reservado: { type: "boolean", description: "Con datos personales (Ley 25.326): sin contenido, huella ni motivo" },
  versionId: { type: "string" },
  version: { type: "integer", description: "Número de la versión vigente" },
  contenido: contenidoDeRespuesta,
  huella: { ...textoONulo, description: "SHA-256 del contenido vigente; null si es reservado" },
  motivo: textoONulo,
  firmas: { type: "array", items: firma, description: "Firmas de la versión vigente" },
  registradoPor: { type: "string" },
  registradoEn: { type: "string" },
} as const;

export const documento = { type: "object", properties: propiedadesDelDocumento } as const;

export const documentoConVersiones = {
  type: "object",
  properties: {
    ...propiedadesDelDocumento,
    versiones: {
      type: "array",
      items: {
        type: "object",
        properties: {
          id: { type: "string" },
          numero: { type: "integer" },
          contenido: contenidoDeRespuesta,
          huella: textoONulo,
          motivo: textoONulo,
          firmas: { type: "array", items: firma },
          registradoPor: { type: "string" },
          registradoEn: { type: "string" },
        },
      },
    },
  },
} as const;

export const firmaRegistrada = {
  type: "object",
  properties: {
    ...firma.properties,
    sucesoId: { type: "string" },
    documentoId: { type: "string" },
    versionId: { type: "string" },
    version: { type: "integer" },
    huella: { ...textoONulo, description: "La huella de lo firmado; null si el documento es reservado" },
  },
} as const;

const listaDeTexto = { type: "array", items: { type: "string" } } as const;

export const expediente = {
  type: "object",
  properties: {
    id: { type: "string" },
    sucesoId: { type: "string" },
    numero: { type: "string" },
    conOperador: {
      type: "boolean",
      description:
        "Lo que se registró en el expediente. Un suceso vinculado a un convenio de pasajeros exige lo mismo que con operador, diga lo que diga este dato (técnico 8.3.6)",
    },
    conDanos: { type: "boolean" },
    pasoANivel: textoONulo,
    empresaOperadora: textoONulo,
    version: { type: "integer" },
    presentadoEn: textoONulo,
    presentadoPor: textoONulo,
    reloj: {
      type: ["object", "null"],
      description: "5 días hábiles desde el suceso (técnico 8.3.2 y 8.3.3); se cumple al presentar",
      properties: { inicio: { type: "string" }, vence: { type: "string" }, cumplidoEn: textoONulo },
    },
    completo: { type: "boolean" },
    requisitos: {
      type: "array",
      items: {
        type: "object",
        properties: {
          tipo: { type: "string" },
          nombre: { type: "string" },
          formulario: { type: "string" },
          norma: { type: "string" },
          motivo: { type: "string" },
          firmas: listaDeTexto,
        },
      },
    },
    faltantes: {
      type: "array",
      items: {
        type: "object",
        properties: {
          tipo: { type: "string" },
          nombre: { type: "string" },
          formulario: { type: "string" },
          motivo: { type: "string", enum: ["falta", "incompleto"] },
          documentoId: textoONulo,
          firmas: listaDeTexto,
          campos: listaDeTexto,
          detalle: { type: "string" },
        },
      },
    },
    documentos: { type: "array", items: documento },
    conservarHasta: { type: "string" },
    registradoPor: { type: "string" },
    registradoEn: { type: "string" },
    actualizadoEn: { type: "string" },
  },
} as const;

const codigo = { type: "string", pattern: "^[a-z0-9][a-z0-9-]*$", maxLength: 60 } as const;

export const filtroDeExpedientes = {
  type: "object",
  additionalProperties: false,
  properties: {
    estado: { type: "string", enum: ["pendiente", "presentado"] },
    linea: codigo,
    ramal: codigo,
    despuesDe: { type: "string", maxLength: 60, description: "Id del último de la página anterior" },
    limite: { type: "integer", minimum: 1, maximum: 200 },
  },
} as const;

export const paginaDeExpedientes = {
  type: "object",
  properties: {
    expedientes: {
      type: "array",
      items: {
        type: "object",
        properties: {
          id: { type: "string" },
          sucesoId: { type: "string" },
          numero: { type: "string" },
          linea: { type: "string" },
          ramal: { type: "string" },
          vence: textoONulo,
          presentadoEn: textoONulo,
        },
      },
    },
    siguiente: textoONulo,
  },
} as const;
