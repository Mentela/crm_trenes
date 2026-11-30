// Esquemas JSON de las rutas de los avisos, la difusión validada, el hecho relevante y los contactos y recursos de
// emergencia (T1-27): validan la entrada (ajv de Fastify) y alimentan el OpenAPI que publica `apps/api`. Las respuestas
// declaran todas sus propiedades y nada más: lo que no está acá no sale. El texto de un aviso nunca sale (solo su
// huella), y ninguna respuesta lleva datos personales reservados.
import { CANALES } from "../dominio/avisos.ts";
import { DESTINOS } from "../dominio/derivacion.ts";
import { ESTADOS_DE_RECURSO, TIPOS_DE_CONTACTO, TIPOS_DE_RECURSO } from "../dominio/emergencias.ts";
import { esquemaDeProblema } from "./esquemas.ts";

const problema = (description: string) => ({ description, ...esquemaDeProblema });

export const erroresDeLectura = {
  400: problema("Consulta mal formada"),
  401: problema("Sin token o token inválido"),
  403: problema("Ningún rol permite leer"),
  404: problema("No existe, o es de otra empresa, línea o ramal"),
} as const;

export const erroresDeEscritura = {
  400: problema("Entrada mal formada"),
  401: problema("Sin token o token inválido"),
  403: problema("Ningún rol permite escribir, o quien valida no es de la concesionaria del suceso"),
  404: problema("No existe, o es de otra empresa, línea o ramal"),
  409: problema("Cambió mientras se editaba, o no hay reloj de hecho relevante para descartar"),
  422: problema("Datos inválidos, aviso no derivado, sin validación o con datos reservados (todo en `errores`)"),
} as const;

const textoONulo = { type: ["string", "null"] } as const;
const instante = { type: "string", minLength: 1, maxLength: 40, description: "ISO 8601 con zona horaria" } as const;
const idDe = (prefijo: string) => ({ type: "string", pattern: `^${prefijo}_[0-9a-f-]{36}$`, maxLength: 60 }) as const;
const codigo = { type: "string", pattern: "^[a-z0-9][a-z0-9-]*$", maxLength: 60 } as const;
const km = { type: "number", minimum: 0, maximum: 100000, description: "Kilómetro del ramal" } as const;
const TIPOS_DE_AVISO = [
  "derivacion",
  "interrupcion",
  "hecho_relevante",
  "seguro",
  "arrollamiento",
  "informe_pasajeros",
];
const AMBITOS = ["interno", "emergencias", "autoridad", "operador", "seguro"];

export const parametroDeAviso = { type: "object", required: ["id"], properties: { id: idDe("avi") } } as const;
export const parametroDeContacto = { type: "object", required: ["id"], properties: { id: idDe("cem") } } as const;
export const parametroDeRecurso = { type: "object", required: ["id"], properties: { id: idDe("rau") } } as const;

const circunstancias = {
  personalHerido: { type: "boolean", description: "Hay personal propio herido: interviene RR. HH. y la ART" },
  perdidaCarga: { type: "boolean", description: "Hubo pérdida de mercadería: interviene Comercial" },
} as const;

export const consultaDeDerivacion = {
  type: "object",
  additionalProperties: false,
  properties: circunstancias,
} as const;

// --- Avisos ---------------------------------------------------------------------------------------------------------

export const nuevoAviso = {
  type: "object",
  required: ["tipo", "destino", "destinatario", "canal", "enviadoEn", "texto"],
  additionalProperties: false,
  properties: {
    tipo: { type: "string", enum: TIPOS_DE_AVISO },
    destino: { type: "string", enum: Object.keys(DESTINOS), description: "Destino de la derivación" },
    destinatario: { type: "string", minLength: 1, maxLength: 200, description: "A quién se avisó (área, servicio)" },
    canal: { type: "string", enum: Object.keys(CANALES) },
    enviadoEn: { ...instante, description: "Cuándo salió el aviso" },
    texto: {
      type: "string",
      minLength: 1,
      maxLength: 20000,
      description: "Lo que se envió: no se guarda; queda su huella SHA-256 como constancia",
    },
    validacionId: {
      type: ["string", "null"],
      maxLength: 60,
      description: "La validación de Seguridad Operacional de este texto (destinos externos que no son autoridad)",
    },
    circunstancias: { type: "object", additionalProperties: false, properties: circunstancias },
  },
} as const;

const propiedadesDelAviso = {
  id: { type: "string" },
  sucesoId: { type: "string" },
  tipo: { type: "string", enum: TIPOS_DE_AVISO },
  destino: { type: "string" },
  ambito: { type: "string", enum: AMBITOS },
  motivo: { type: "string" },
  norma: { type: "string" },
  obligatorio: { type: "boolean" },
  jurisdiccion: textoONulo,
  destinatario: { type: "string" },
  canal: { type: "string" },
  enviadoEn: { type: "string" },
  huella: { type: "string", description: "SHA-256 del texto enviado (constancia)" },
  validacionId: textoONulo,
  registradoPor: { type: "string" },
  registradoEn: { type: "string" },
} as const;

export const aviso = { type: "object", properties: propiedadesDelAviso } as const;

export const filtroDeAvisos = {
  type: "object",
  additionalProperties: false,
  properties: {
    linea: codigo,
    ramal: codigo,
    despuesDe: { type: "string", maxLength: 60, description: "Id del último de la página anterior" },
    limite: { type: "integer", minimum: 1, maximum: 200 },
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
          ...propiedadesDelAviso,
          numero: { type: "string" },
          linea: { type: "string" },
          ramal: { type: "string" },
        },
      },
    },
    siguiente: textoONulo,
  },
} as const;

const jurisdiccion = {
  type: ["object", "null"],
  properties: {
    provincia: { type: "string", description: "Código ISO 3166-2" },
    departamento: textoONulo,
    municipio: textoONulo,
  },
} as const;

const propiedadesDelContacto = {
  id: { type: "string" },
  empresaId: { type: "string" },
  linea: { type: "string" },
  ramal: { type: "string" },
  tipo: { type: "string", enum: Object.keys(TIPOS_DE_CONTACTO) },
  nombre: { type: "string" },
  telefono: { type: "string" },
  canalAlternativo: textoONulo,
  provincia: textoONulo,
  departamento: textoONulo,
  municipio: textoONulo,
  activo: { type: "boolean" },
  version: { type: "integer" },
  actualizadoEn: { type: "string" },
} as const;

export const contacto = { type: "object", properties: propiedadesDelContacto } as const;

export const derivacionDelSuceso = {
  type: "object",
  properties: {
    sucesoId: { type: "string" },
    jurisdiccion,
    avisos: {
      type: "array",
      items: {
        type: "object",
        properties: {
          tipo: { type: "string", enum: TIPOS_DE_AVISO },
          destino: { type: "string" },
          nombre: { type: "string" },
          ambito: { type: "string", enum: AMBITOS },
          motivo: { type: "string" },
          norma: { type: "string" },
          obligatorio: { type: "boolean" },
          jurisdiccion: textoONulo,
          exigeValidacion: { type: "boolean", description: "SO-001 IV.3.1.3: externo y no autoridad" },
          registrable: { type: "boolean", description: "El hecho relevante se comunica aparte (T1-73)" },
          enviados: { type: "array", items: { type: "string" } },
          contactos: { type: "array", items: contacto },
        },
      },
    },
    enviados: { type: "array", items: aviso },
  },
} as const;

export const nuevaValidacion = {
  type: "object",
  required: ["destino", "texto"],
  additionalProperties: false,
  properties: {
    destino: { type: "string", enum: Object.keys(DESTINOS) },
    texto: { type: "string", minLength: 1, maxLength: 20000, description: "El texto que se va a enviar" },
  },
} as const;

export const validacion = {
  type: "object",
  properties: {
    id: { type: "string" },
    sucesoId: { type: "string" },
    destino: { type: "string" },
    huella: { type: "string" },
    validadoPor: { type: "string" },
    validadoEn: { type: "string" },
  },
} as const;

// --- Hecho relevante ------------------------------------------------------------------------------------------------

export const descarteDeHechoRelevante = {
  type: "object",
  required: ["fundamento", "version"],
  additionalProperties: false,
  properties: {
    fundamento: { type: "string", maxLength: 4000, description: "Por qué no es un hecho relevante (contrato 24.3.1)" },
    version: { type: "integer", minimum: 1, description: "La versión del suceso que se leyó" },
  },
} as const;

export const hechoRelevanteDescartado = {
  type: "object",
  properties: {
    sucesoId: { type: "string" },
    motivos: { type: "array", items: { type: "string" } },
    fundamento: { type: "string" },
    descartadoEn: { type: "string" },
    version: { type: "integer" },
  },
} as const;

// --- Contactos y recursos -------------------------------------------------------------------------------------------

const textoCorto = (max: number) => ({ type: "string", minLength: 1, maxLength: max }) as const;
const opcional = (max: number) => ({ type: ["string", "null"], maxLength: max }) as const;

export const nuevoContacto = {
  type: "object",
  required: ["linea", "ramal", "tipo", "nombre", "telefono"],
  additionalProperties: false,
  properties: {
    linea: codigo,
    ramal: codigo,
    tipo: { type: "string", enum: Object.keys(TIPOS_DE_CONTACTO) },
    nombre: { ...textoCorto(200), description: "El servicio o la oficina (comisaría, cuartel, guardia)" },
    telefono: textoCorto(60),
    canalAlternativo: opcional(200),
    provincia: { type: ["string", "null"], pattern: "^AR-[A-Z]$", description: "Código ISO 3166-2" },
    departamento: opcional(200),
    municipio: opcional(200),
  },
} as const;

export const cambiosDeContacto = {
  type: "object",
  required: ["version"],
  additionalProperties: false,
  properties: {
    version: { type: "integer", minimum: 1 },
    nombre: textoCorto(200),
    telefono: textoCorto(60),
    canalAlternativo: opcional(200),
    activo: { type: "boolean" },
  },
} as const;

const filtroDeMaestros = {
  linea: codigo,
  ramal: codigo,
  despuesDe: { type: "string", maxLength: 60 },
  limite: { type: "integer", minimum: 1, maximum: 200 },
} as const;

export const filtroDeContactos = { type: "object", additionalProperties: false, properties: filtroDeMaestros } as const;

export const paginaDeContactos = {
  type: "object",
  properties: { contactos: { type: "array", items: contacto }, siguiente: textoONulo },
} as const;

const propiedadesDelRecurso = {
  id: { type: "string" },
  empresaId: { type: "string" },
  linea: { type: "string" },
  ramal: { type: "string" },
  tipo: { type: "string", enum: Object.keys(TIPOS_DE_RECURSO) },
  descripcion: { type: "string" },
  base: { type: "string" },
  baseKm: { type: "number" },
  estado: { type: "string", enum: Object.keys(ESTADOS_DE_RECURSO) },
  version: { type: "integer" },
  actualizadoEn: { type: "string" },
} as const;

export const recurso = { type: "object", properties: propiedadesDelRecurso } as const;

export const nuevoRecurso = {
  type: "object",
  required: ["linea", "ramal", "tipo", "descripcion", "base", "baseKm", "estado"],
  additionalProperties: false,
  properties: {
    linea: codigo,
    ramal: codigo,
    tipo: { type: "string", enum: Object.keys(TIPOS_DE_RECURSO) },
    descripcion: textoCorto(400),
    base: { ...textoCorto(200), description: "Estación, depósito o patio donde está" },
    baseKm: km,
    estado: { type: "string", enum: Object.keys(ESTADOS_DE_RECURSO) },
  },
} as const;

export const cambiosDeRecurso = {
  type: "object",
  required: ["version"],
  additionalProperties: false,
  properties: {
    version: { type: "integer", minimum: 1 },
    descripcion: textoCorto(400),
    base: textoCorto(200),
    baseKm: km,
    estado: { type: "string", enum: Object.keys(ESTADOS_DE_RECURSO) },
  },
} as const;

export const filtroDeRecursos = {
  type: "object",
  additionalProperties: false,
  properties: { ...filtroDeMaestros, estado: { type: "string", enum: Object.keys(ESTADOS_DE_RECURSO) } },
} as const;

export const paginaDeRecursos = {
  type: "object",
  properties: { recursos: { type: "array", items: recurso }, siguiente: textoONulo },
} as const;

export const consultaDeEmergencias = {
  type: "object",
  required: ["linea", "ramal", "km"],
  additionalProperties: false,
  properties: {
    linea: codigo,
    ramal: codigo,
    km,
    fecha: { type: "string", pattern: "^\\d{4}-\\d{2}-\\d{2}$", description: "AAAA-MM-DD; por omisión, hoy" },
  },
} as const;

const recursoConDistancia = {
  type: "object",
  properties: { ...propiedadesDelRecurso, distanciaKm: { type: "number" } },
} as const;

export const emergenciasDeLaUbicacion = {
  type: "object",
  properties: {
    linea: { type: "string" },
    ramal: { type: "string" },
    km: { type: "number" },
    fecha: { type: "string" },
    jurisdiccion,
    contactos: {
      type: "object",
      properties: {
        emergencias: { type: "array", items: contacto },
        centroDeControl: { type: "array", items: contacto },
        guardiaLegal: { type: "array", items: contacto },
      },
    },
    recursos: {
      type: "object",
      properties: {
        disponibles: { type: "array", items: recursoConDistancia },
        noDisponibles: { type: "array", items: recursoConDistancia },
      },
    },
  },
} as const;
