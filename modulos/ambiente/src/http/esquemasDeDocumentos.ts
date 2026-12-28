// Esquemas JSON de las rutas de los documentos con vencimiento (SGAS, licencias y legajos): validan la entrada (ajv
// de Fastify) y alimentan el OpenAPI que publica `apps/api`. Las reglas de negocio (fechas, CUIT, ramal según el
// alcance) las aplica el dominio con un 422 por campo; acá solo la forma.
import {
  ALCANCES_DE_LICENCIA,
  AVISO_MAXIMO_DIAS,
  DESTINOS_DE_ASIGNACION,
  TIPOS_DE_DOCUMENTO_DE_LEGAJO,
  TIPOS_DE_TERCERO,
} from "../dominio/documentos.ts";
import { AYUDA_RESERVADO, AYUDA_SIN_PERSONAS } from "../dominio/textosEnLaAuditoria.ts";
import { esquemaDeProblema } from "./esquemas.ts";
import { presentacion } from "./esquemasDePresentaciones.ts";

const problema = (description: string) => ({ description, ...esquemaDeProblema });

export const erroresDeEscrituraDeDocumentos = {
  400: problema("Entrada mal formada"),
  401: problema("Sin token o token inválido"),
  403: problema("Ningún rol permite escribir"),
  404: problema("No existe, o la empresa, la línea o el ramal están fuera del alcance del usuario"),
  409: problema("Otra persona lo cambió (versión vieja) o ya existe"),
  413: problema("Documento demasiado grande"),
  415: problema("Tipo de documento no permitido o que no coincide con su contenido"),
  422: problema("No cumple con las reglas del documento (todas las faltas en `errores`)"),
} as const;

const codigo = { type: "string", pattern: "^[a-z0-9][a-z0-9-]*$", maxLength: 60 } as const;
const codigoONulo = { type: ["string", "null"], pattern: "^[a-z0-9][a-z0-9-]*$", maxLength: 60 } as const;
const fecha = { type: "string", pattern: "^\\d{4}-\\d{2}-\\d{2}$" } as const;
const texto = (maxLength: number) => ({ type: "string", minLength: 1, maxLength }) as const;
const aviso = {
  type: "integer",
  minimum: 0,
  maximum: AVISO_MAXIMO_DIAS,
  description: "Días antes del vencimiento en que empieza a avisar (30 si no se indica)",
} as const;
const paginado = {
  despuesDe: { type: "string", maxLength: 600, description: "Cursor: el `siguiente` de la página anterior" },
  limite: { type: "integer", minimum: 1, maximum: 200, default: 50 },
} as const;
const vigencia = { type: "string", enum: ["vigente", "por_vencer", "vencido"] } as const;

/** El documento de respaldo en el cuerpo JSON: PDF o imagen en base64. */
const documentoNuevo = {
  type: "object",
  required: ["tipo", "contenido"],
  additionalProperties: false,
  properties: {
    tipo: { type: "string", maxLength: 100, description: "application/pdf, image/jpeg o image/png" },
    contenido: { type: "string", minLength: 4, pattern: "^[A-Za-z0-9+/]+={0,2}$", description: "Base64" },
  },
} as const;

const documento = {
  type: "object",
  description: "Archivo de respaldo en el almacén con bloqueo de objetos: clave, versión y huella SHA-256",
  properties: {
    clave: { type: "string" },
    version: { type: "string" },
    huella: { type: "string" },
    tipo: { type: "string" },
    tamano: { type: "integer" },
  },
} as const;

// SGAS (REQ-AMB-004).

export const nuevaVersionDelSgas = {
  type: "object",
  required: ["vigenteDesde", "responsable", "normasDeReferencia", "documento"],
  additionalProperties: false,
  properties: {
    vigenteDesde: { ...fecha, description: "Desde cuándo rige (no antes que la versión anterior)" },
    responsable: { ...texto(200), description: AYUDA_RESERVADO },
    normasDeReferencia: { type: "array", items: texto(200), maxItems: 30, description: AYUDA_SIN_PERSONAS },
    documento: documentoNuevo,
  },
} as const;

export const versionDelSgas = {
  type: "object",
  properties: {
    id: { type: "string" },
    empresaId: { type: "string" },
    numero: { type: "integer" },
    vigenteDesde: { type: "string", format: "date" },
    responsable: { type: "string" },
    normasDeReferencia: { type: "array", items: { type: "string" } },
    documento,
    presentadaEn: { type: ["string", "null"], format: "date-time" },
    presentacion,
    registradaPor: { type: "string" },
    registradaEn: { type: "string", format: "date-time" },
    conservarHasta: { type: "string", format: "date" },
    version: { type: "integer" },
  },
} as const;

export const filtroDeVersionesDelSgas = {
  type: "object",
  additionalProperties: false,
  properties: paginado,
} as const;

export const paginaDeVersionesDelSgas = {
  type: "object",
  properties: { versiones: { type: "array", items: versionDelSgas }, siguiente: { type: ["string", "null"] } },
} as const;

export const consultaDelSgasVigente = {
  type: "object",
  additionalProperties: false,
  properties: {
    fecha: { ...fecha, description: "Hoy si no se indica" },
    empresa: { type: "string", maxLength: 100, description: "La del usuario si no se indica" },
  },
} as const;

// Licencias y permisos (REQ-AMB-005).

const alcanceEnEntrada = {
  type: "object",
  required: ["tipo", "linea", "objeto"],
  additionalProperties: false,
  properties: {
    tipo: { type: "string", enum: ALCANCES_DE_LICENCIA },
    linea: codigo,
    ramal: { ...codigoONulo, description: "Obligatorio salvo en el alcance de toda una línea" },
    objeto: { ...texto(200), description: `La obra, instalación o actividad que cubre. ${AYUDA_SIN_PERSONAS}` },
  },
} as const;

const datosDeLicencia = {
  autoridad: { ...texto(200), description: AYUDA_SIN_PERSONAS },
  numero: { ...texto(100), description: AYUDA_SIN_PERSONAS },
  alcance: alcanceEnEntrada,
  emitidaEl: fecha,
  venceEl: { ...fecha, description: "El último día en que rige" },
  avisoDiasAntes: aviso,
} as const;

export const nuevaLicencia = {
  type: "object",
  required: ["autoridad", "numero", "alcance", "emitidaEl", "venceEl", "documento"],
  additionalProperties: false,
  properties: { ...datosDeLicencia, documento: documentoNuevo },
} as const;

export const cambiosDeLicencia = {
  type: "object",
  required: ["version"],
  additionalProperties: false,
  properties: { ...datosDeLicencia, version: { type: "integer", minimum: 1 } },
} as const;

export const licencia = {
  type: "object",
  properties: {
    id: { type: "string" },
    empresaId: { type: "string" },
    autoridad: { type: "string" },
    numero: { type: "string" },
    alcance: {
      type: "object",
      properties: {
        tipo: { type: "string", enum: ALCANCES_DE_LICENCIA },
        linea: { type: "string" },
        ramal: { type: ["string", "null"] },
        objeto: { type: "string" },
      },
    },
    emitidaEl: { type: "string", format: "date" },
    venceEl: { type: "string", format: "date" },
    avisoDiasAntes: { type: "integer" },
    estado: vigencia,
    documento,
    registradaPor: { type: "string" },
    registradaEn: { type: "string", format: "date-time" },
    actualizadoEn: { type: "string", format: "date-time" },
    conservarHasta: { type: "string", format: "date" },
    version: { type: "integer" },
  },
} as const;

export const filtroDeLicencias = {
  type: "object",
  additionalProperties: false,
  properties: { linea: codigo, ramal: codigo, ...paginado },
} as const;

export const paginaDeLicencias = {
  type: "object",
  properties: { licencias: { type: "array", items: licencia }, siguiente: { type: ["string", "null"] } },
} as const;

const situacion = { type: "string", enum: ["con_permiso_vigente", "sin_permiso_vigente"] } as const;

export const filtroDelTablero = {
  type: "object",
  additionalProperties: false,
  properties: { linea: codigo, situacion, ...paginado },
} as const;

export const tablero = {
  type: "object",
  properties: {
    objetos: {
      type: "array",
      items: {
        type: "object",
        properties: {
          clave: { type: "string" },
          empresaId: { type: "string" },
          linea: { type: "string" },
          ramal: { type: ["string", "null"] },
          alcance: { type: "string", enum: ALCANCES_DE_LICENCIA },
          objeto: { type: "string" },
          situacion,
          venceEl: { type: "string", format: "date" },
          licencias: { type: "array", items: { type: "string" } },
        },
      },
    },
    siguiente: { type: ["string", "null"] },
  },
} as const;

// Legajos ambientales (REQ-AMB-014).

const ubicacion = {
  linea: { ...codigoONulo, description: "Dónde actúa, si se acota a una línea" },
  ramal: { ...codigoONulo, description: "Y a un ramal de esa línea" },
} as const;

export const nuevoLegajo = {
  type: "object",
  required: ["razonSocial", "cuit", "tipo"],
  additionalProperties: false,
  properties: {
    razonSocial: { ...texto(200), description: AYUDA_RESERVADO },
    cuit: { type: "string", maxLength: 13, description: `11 dígitos, con o sin guiones. ${AYUDA_RESERVADO}` },
    tipo: { type: "string", enum: TIPOS_DE_TERCERO },
    ...ubicacion,
  },
} as const;

export const cambiosDeLegajo = {
  type: "object",
  required: ["version"],
  additionalProperties: false,
  properties: {
    razonSocial: { ...texto(200), description: AYUDA_RESERVADO },
    tipo: { type: "string", enum: TIPOS_DE_TERCERO },
    ...ubicacion,
    version: { type: "integer", minimum: 1 },
  },
} as const;

export const nuevoDocumentoDeLegajo = {
  type: "object",
  required: ["tipo", "descripcion", "venceEl", "documento"],
  additionalProperties: false,
  properties: {
    tipo: { type: "string", enum: TIPOS_DE_DOCUMENTO_DE_LEGAJO },
    descripcion: { ...texto(500), description: AYUDA_RESERVADO },
    emitidoEl: { type: ["string", "null"], pattern: "^\\d{4}-\\d{2}-\\d{2}$" },
    venceEl: fecha,
    avisoDiasAntes: aviso,
    documento: documentoNuevo,
  },
} as const;

export const nuevaAsignacion = {
  type: "object",
  required: ["destino", "objeto"],
  additionalProperties: false,
  properties: {
    destino: { type: "string", enum: DESTINOS_DE_ASIGNACION },
    objeto: { ...texto(200), description: `La obra, actividad o inmueble. ${AYUDA_SIN_PERSONAS}` },
    ...ubicacion,
  },
} as const;

const tiposDeDocumento = { type: "array", items: { type: "string", enum: TIPOS_DE_DOCUMENTO_DE_LEGAJO } } as const;

export const asignacion = {
  type: "object",
  properties: {
    id: { type: "string" },
    legajoId: { type: "string" },
    empresaId: { type: "string" },
    destino: { type: "string", enum: DESTINOS_DE_ASIGNACION },
    objeto: { type: "string" },
    linea: { type: ["string", "null"] },
    ramal: { type: ["string", "null"] },
    habilitado: { type: "boolean" },
    faltantes: tiposDeDocumento,
    vencidos: tiposDeDocumento,
    alerta: { type: "boolean", description: "Se asignó sin estar habilitado ambientalmente" },
    asignadoPor: { type: "string" },
    asignadoEn: { type: "string", format: "date-time" },
  },
} as const;

const resumenDeLegajo = {
  id: { type: "string" },
  empresaId: { type: "string" },
  razonSocial: { type: "string" },
  cuit: { type: "string" },
  tipo: { type: "string", enum: TIPOS_DE_TERCERO },
  linea: { type: ["string", "null"] },
  ramal: { type: ["string", "null"] },
  habilitado: { type: "boolean" },
  situacion: { type: "string", enum: ["habilitado_ambientalmente", "no_habilitado_ambientalmente"] },
  faltantes: tiposDeDocumento,
  vencidos: tiposDeDocumento,
  registradoPor: { type: "string" },
  registradoEn: { type: "string", format: "date-time" },
  actualizadoEn: { type: "string", format: "date-time" },
  conservarHasta: { type: "string", format: "date" },
  version: { type: "integer" },
} as const;

export const legajo = {
  type: "object",
  properties: {
    ...resumenDeLegajo,
    documentos: {
      type: "array",
      items: {
        type: "object",
        properties: {
          id: { type: "string" },
          tipo: { type: "string", enum: TIPOS_DE_DOCUMENTO_DE_LEGAJO },
          descripcion: { type: "string" },
          emitidoEl: { type: ["string", "null"], format: "date" },
          venceEl: { type: "string", format: "date" },
          avisoDiasAntes: { type: "integer" },
          estado: vigencia,
          documento,
          registradoPor: { type: "string" },
          registradoEn: { type: "string", format: "date-time" },
        },
      },
    },
    asignaciones: { type: "array", items: asignacion },
  },
} as const;

export const filtroDeLegajos = {
  type: "object",
  additionalProperties: false,
  properties: {
    tipo: { type: "string", enum: TIPOS_DE_TERCERO },
    habilitado: { type: "boolean", description: "Habilitado ambientalmente a hoy" },
    linea: codigo,
    ...paginado,
  },
} as const;

export const paginaDeLegajos = {
  type: "object",
  properties: {
    legajos: { type: "array", items: { type: "object", properties: resumenDeLegajo } },
    siguiente: { type: ["string", "null"] },
  },
} as const;
