// Esquemas JSON de las rutas de los retiros de residuos (REQ-AMB-011) y de la gestión social (REQ-AMB-012): validan la
// forma de la entrada (ajv de Fastify) y alimentan el OpenAPI que publica `apps/api`. Las reglas (catálogo, certificado
// del peligroso, partes, vencimiento, plazo y estado del reclamo) las aplica el dominio con un 422 por campo o un 409.
import { AVISO_MAXIMO_DIAS } from "../dominio/documentos.ts";
import {
  CANALES_DE_RECLAMO,
  CLASES_DE_DOCUMENTO_SOCIAL,
  CLASES_DE_REGISTRO_SOCIAL,
  ESTADOS_DE_RECLAMO,
  LARGO_MAXIMO_DE_TEXTO,
  MAXIMO_DE_PARTES,
} from "../dominio/gestionSocial.ts";
import { CANTIDAD_DE_RESIDUO } from "../dominio/numeros.ts";
import {
  DIMENSIONES_DE_TOTALES,
  ESTADOS_DE_RETIRO,
  LARGO_MAXIMO_DE_NOMBRE,
  LARGO_MAXIMO_DEL_MANIFIESTO,
  PERIODOS_DE_TOTALES,
  UNIDADES_DE_RESIDUO,
} from "../dominio/residuos.ts";
import { AYUDA_RESERVADO, AYUDA_SIN_PERSONAS } from "../dominio/textosEnLaAuditoria.ts";
import { descripcionDeNumero, esquemaDeProblema, km } from "./esquemas.ts";

const problema = (description: string) => ({ description, ...esquemaDeProblema });

export const erroresDeEscrituraSocial = {
  400: problema("Entrada mal formada"),
  401: problema("Sin token o token inválido"),
  403: problema("Ningún rol permite escribir"),
  404: problema("No existe, o el registro o la ubicación están fuera del alcance del usuario"),
  409: problema("Otra persona lo cambió (versión vieja), o el retiro o el reclamo no admiten el cambio en su estado"),
  413: problema("Documento demasiado grande"),
  415: problema("Tipo de documento no permitido"),
  422: problema("No cumple con las reglas (faltas en `errores`)"),
} as const;

const codigo = { type: "string", pattern: "^[a-z0-9][a-z0-9-]*$", maxLength: 60 } as const;
const fecha = { type: "string", pattern: "^\\d{4}-\\d{2}-\\d{2}$", description: "AAAA-MM-DD" } as const;
const base64 = { type: "string", minLength: 4, pattern: "^[A-Za-z0-9+/]+={0,2}$", description: "Base64" } as const;
const nombre = { type: "string", maxLength: LARGO_MAXIMO_DE_NOMBRE } as const;
const texto = { type: "string", maxLength: LARGO_MAXIMO_DE_TEXTO } as const;
const id = { type: "string", maxLength: 100 } as const;
const paginado = {
  despuesDe: { ...id, description: "Id del último de la página anterior" },
  limite: { type: "integer", minimum: 1, maximum: 200, default: 50 },
} as const;
const version = { type: "integer", minimum: 1 } as const;

const documentoNuevo = {
  type: "object",
  required: ["tipo", "contenido"],
  additionalProperties: false,
  properties: {
    tipo: { type: "string", maxLength: 100, description: "application/pdf, image/jpeg o image/png" },
    contenido: base64,
  },
} as const;

// Retiros de residuos.

const camposDelRetiro = {
  linea: codigo,
  ramal: codigo,
  km,
  obra: { ...nombre, description: `La obra o actividad que generó el residuo. ${AYUDA_RESERVADO}` },
  tipo: { type: "string", maxLength: 60, description: "Código del catálogo de tipos de residuo" },
  cantidad: { type: "number", exclusiveMinimum: 0, description: descripcionDeNumero(CANTIDAD_DE_RESIDUO) },
  unidad: { type: "string", enum: UNIDADES_DE_RESIDUO },
  retiradoEl: { ...fecha, description: "El día del retiro: no futuro" },
  transportista: { ...nombre, description: AYUDA_RESERVADO },
  destino: { ...nombre, description: `Destino de disposición final (operador o planta). ${AYUDA_RESERVADO}` },
  manifiesto: {
    type: ["string", "null"],
    maxLength: LARGO_MAXIMO_DEL_MANIFIESTO,
    description: `Manifiesto o remito. ${AYUDA_SIN_PERSONAS}`,
  },
} as const;

export const nuevoRetiro = {
  type: "object",
  required: ["linea", "ramal", "km", "obra", "tipo", "cantidad", "unidad", "retiradoEl", "transportista", "destino"],
  additionalProperties: false,
  properties: camposDelRetiro,
} as const;

export const cambiosDeRetiro = {
  type: "object",
  required: ["version"],
  additionalProperties: false,
  properties: { version, ...camposDelRetiro },
} as const;

export const cierreDeRetiro = {
  type: "object",
  required: ["version", "dispuestoEl"],
  additionalProperties: false,
  properties: {
    version,
    dispuestoEl: { ...fecha, description: "El día de la disposición final: no anterior al retiro ni futuro" },
    certificado: {
      oneOf: [documentoNuevo, { type: "null" }],
      description: "Certificado de disposición final: obligatorio si el residuo es peligroso",
    },
  },
} as const;

export const filtroDeRetiros = {
  type: "object",
  additionalProperties: false,
  properties: {
    linea: codigo,
    ramal: codigo,
    tipo: { type: "string", maxLength: 60 },
    peligroso: { type: "boolean" },
    estado: { type: "string", enum: ESTADOS_DE_RETIRO },
    desde: { ...fecha, description: "Retirados desde (inclusive)" },
    hasta: { ...fecha, description: "Retirados hasta (inclusive)" },
    ...paginado,
  },
} as const;

export const filtroDeTotales = {
  type: "object",
  additionalProperties: false,
  properties: {
    desde: { ...fecha, description: "Retirados desde (inclusive)" },
    hasta: { ...fecha, description: "Retirados hasta (inclusive)" },
    linea: codigo,
    ramal: codigo,
    tipo: { type: "string", maxLength: 60 },
    peligroso: { type: "boolean" },
    por: {
      type: "array",
      items: { type: "string", enum: DIMENSIONES_DE_TOTALES },
      maxItems: DIMENSIONES_DE_TOTALES.length,
      description: "Dimensiones por las que agrupar (todas si no se pasa); siempre por unidad",
    },
    periodo: { type: "string", enum: PERIODOS_DE_TOTALES, default: "mes" },
  },
} as const;

// Respuestas.

const textoONulo = { type: ["string", "null"] } as const;
const fechaONula = { type: ["string", "null"], format: "date" } as const;
const instante = { type: "string", format: "date-time" } as const;

const archivo = {
  clave: { type: "string" },
  version: { type: "string" },
  huella: { type: "string", description: "SHA-256 del contenido" },
  tipo: { type: "string" },
  tamano: { type: "integer" },
} as const;

const propiedadesDelRetiro = {
  id: { type: "string" },
  empresaId: { type: "string" },
  linea: { type: "string" },
  ramal: { type: "string" },
  km: { type: "number" },
  obra: { type: "string" },
  tipo: { type: "string" },
  tipoNombre: { type: "string" },
  peligroso: { type: "boolean", description: "La marca del catálogo al registrar el retiro" },
  cantidad: { type: "number" },
  unidad: { type: "string", enum: UNIDADES_DE_RESIDUO },
  retiradoEl: { type: "string", format: "date" },
  transportista: { type: "string" },
  destino: { type: "string" },
  manifiesto: textoONulo,
  estado: { type: "string", enum: ESTADOS_DE_RETIRO },
  dispuestoEl: fechaONula,
  cerradoPor: textoONulo,
  cerradoEn: { type: ["string", "null"], format: "date-time" },
  certificado: { type: ["object", "null"], properties: archivo },
  registradoPor: { type: "string" },
  registradoEn: instante,
  actualizadoEn: instante,
  conservarHasta: { type: "string", format: "date", description: "Fin de la concesión más 10 años" },
  version: { type: "integer" },
} as const;

export const retiro = { type: "object", properties: propiedadesDelRetiro } as const;

export const paginaDeRetiros = {
  type: "object",
  properties: {
    retiros: { type: "array", items: retiro },
    siguiente: textoONulo,
  },
} as const;

export const catalogoDeResiduos = {
  type: "object",
  properties: {
    tipos: {
      type: "array",
      items: {
        type: "object",
        properties: { codigo: { type: "string" }, nombre: { type: "string" }, peligroso: { type: "boolean" } },
      },
    },
  },
} as const;

export const totalesDeResiduos = {
  type: "object",
  properties: {
    por: { type: "array", items: { type: "string", enum: DIMENSIONES_DE_TOTALES } },
    periodo: { type: "string", enum: PERIODOS_DE_TOTALES },
    completo: { type: "boolean", description: "Falso si hubo más de 2.000 filas: acotá el filtro" },
    totales: {
      type: "array",
      items: {
        type: "object",
        properties: {
          tipo: textoONulo,
          tipoNombre: textoONulo,
          peligroso: { type: ["boolean", "null"] },
          linea: textoONulo,
          ramal: textoONulo,
          obra: textoONulo,
          periodo: { ...textoONulo, description: "AAAA-MM o AAAA" },
          unidad: { type: "string", enum: UNIDADES_DE_RESIDUO },
          cantidad: { type: "number" },
          retiros: { type: "integer" },
        },
      },
    },
  },
} as const;

// Reuniones, convenios y permisos de paso.

const camposDelRegistro = {
  fecha: { ...fecha, description: "El día de la reunión o de la firma: no futuro" },
  linea: codigo,
  ramal: codigo,
  km,
  partes: { type: "array", items: nombre, minItems: 1, maxItems: MAXIMO_DE_PARTES, description: AYUDA_RESERVADO },
  asunto: { ...texto, description: AYUDA_RESERVADO },
  venceEl: { type: ["string", "null"], pattern: "^\\d{4}-\\d{2}-\\d{2}$", description: "Solo convenio o permiso" },
  avisoDiasAntes: { type: "integer", minimum: 0, maximum: AVISO_MAXIMO_DIAS, description: "30 por omisión" },
} as const;

export const nuevoRegistroSocial = {
  type: "object",
  required: ["clase", "fecha", "linea", "ramal", "km", "partes", "asunto", "documento"],
  additionalProperties: false,
  properties: {
    clase: { type: "string", enum: CLASES_DE_REGISTRO_SOCIAL },
    ...camposDelRegistro,
    documento: {
      ...documentoNuevo,
      required: ["clase", "tipo", "contenido"],
      properties: {
        ...documentoNuevo.properties,
        clase: {
          type: "string",
          enum: CLASES_DE_DOCUMENTO_SOCIAL,
          description: "Acta o minuta de una reunión; el convenio; el permiso (o convenio) de paso",
        },
      },
    },
  },
} as const;

export const cambiosDeRegistroSocial = {
  type: "object",
  required: ["version"],
  additionalProperties: false,
  properties: { version, ...camposDelRegistro },
} as const;

export const filtroDeRegistrosSociales = {
  type: "object",
  additionalProperties: false,
  properties: {
    linea: codigo,
    ramal: codigo,
    clase: { type: "string", enum: CLASES_DE_REGISTRO_SOCIAL },
    desde: fecha,
    hasta: fecha,
    vencenHasta: { ...fecha, description: "Solo los que vencen hasta esa fecha" },
    ...paginado,
  },
} as const;

export const registroSocial = {
  type: "object",
  properties: {
    id: { type: "string" },
    empresaId: { type: "string" },
    clase: { type: "string", enum: CLASES_DE_REGISTRO_SOCIAL },
    fecha: { type: "string", format: "date" },
    linea: { type: "string" },
    ramal: { type: "string" },
    km: { type: "number" },
    partes: { type: "array", items: { type: "string" } },
    asunto: { type: "string" },
    venceEl: fechaONula,
    avisoDiasAntes: { type: "integer" },
    vigencia: { type: ["string", "null"], enum: ["vigente", "por_vencer", "vencido", null] },
    documento: {
      type: "object",
      properties: { ...archivo, clase: { type: "string", enum: CLASES_DE_DOCUMENTO_SOCIAL } },
    },
    registradoPor: { type: "string" },
    registradoEn: instante,
    actualizadoEn: instante,
    conservarHasta: { type: "string", format: "date" },
    version: { type: "integer" },
  },
} as const;

export const paginaDeRegistrosSociales = {
  type: "object",
  properties: { registros: { type: "array", items: registroSocial }, siguiente: textoONulo },
} as const;

// Reclamos de la comunidad.

const camposDelReclamo = {
  linea: codigo,
  ramal: codigo,
  km,
  reclamante: { ...nombre, description: `Quién reclama: persona, vecinos u organización. ${AYUDA_RESERVADO}` },
  contacto: { type: ["string", "null"], maxLength: LARGO_MAXIMO_DE_NOMBRE, description: AYUDA_RESERVADO },
  canal: { type: "string", enum: CANALES_DE_RECLAMO },
  descripcion: { ...texto, description: AYUDA_RESERVADO },
} as const;

export const nuevoReclamo = {
  type: "object",
  required: ["recibidoEl", "linea", "ramal", "km", "reclamante", "canal", "descripcion"],
  additionalProperties: false,
  properties: { recibidoEl: { ...fecha, description: "El día en que se recibió: no futuro" }, ...camposDelReclamo },
} as const;

export const cambiosDeReclamo = {
  type: "object",
  required: ["version"],
  additionalProperties: false,
  properties: {
    version,
    ...camposDelReclamo,
    estado: {
      type: "string",
      enum: ESTADOS_DE_RECLAMO,
      description: "«en_tratamiento» desde «recibido»; «cerrado» desde «respondido»",
    },
  },
} as const;

export const respuestaAReclamo = {
  type: "object",
  required: ["version", "respuesta", "respondidoEl"],
  additionalProperties: false,
  properties: {
    version,
    respuesta: { ...texto, description: AYUDA_RESERVADO },
    respondidoEl: { ...fecha, description: "No anterior a la recepción ni futura" },
  },
} as const;

export const filtroDeReclamos = {
  type: "object",
  additionalProperties: false,
  properties: {
    linea: codigo,
    ramal: codigo,
    estado: { type: "string", enum: ESTADOS_DE_RECLAMO },
    vencido: { type: "boolean", description: "Solo los que siguen sin respuesta pasado el plazo (o los demás)" },
    desde: { ...fecha, description: "Recibidos desde (inclusive)" },
    hasta: { ...fecha, description: "Recibidos hasta (inclusive)" },
    ...paginado,
  },
} as const;

export const reclamo = {
  type: "object",
  properties: {
    id: { type: "string" },
    empresaId: { type: "string" },
    recibidoEl: { type: "string", format: "date" },
    linea: { type: "string" },
    ramal: { type: "string" },
    km: { type: "number" },
    reclamante: { type: "string" },
    contacto: textoONulo,
    canal: { type: "string", enum: CANALES_DE_RECLAMO },
    descripcion: { type: "string" },
    estado: { type: "string", enum: ESTADOS_DE_RECLAMO },
    plazoDias: { type: "integer" },
    responderAntesDel: { type: "string", format: "date" },
    vencido: { type: "boolean", description: "Sin respuesta pasado el plazo" },
    respuesta: textoONulo,
    respondidoEl: fechaONula,
    respondidoPor: textoONulo,
    respondidoEn: { type: ["string", "null"], format: "date-time" },
    registradoPor: { type: "string" },
    registradoEn: instante,
    actualizadoEn: instante,
    conservarHasta: { type: "string", format: "date" },
    version: { type: "integer" },
  },
} as const;

export const paginaDeReclamos = {
  type: "object",
  properties: { reclamos: { type: "array", items: reclamo }, siguiente: textoONulo },
} as const;
