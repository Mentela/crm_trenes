// Esquemas JSON de las rutas de boletines: validan la entrada y alimentan el OpenAPI que publica `apps/api`.
import AjvCompiler from "@fastify/ajv-compiler";
import {
  FUNCIONES_DESIGNADAS,
  KM_MAXIMO,
  KM_MAXIMO_DE_UN_SUCESO,
  LINEAS_DE_LA_CONCESION,
  PATRON_DEL_CODIGO,
  TIPOS_DE_BOLETIN,
  TIPOS_QUE_EMITE_UNA_PERSONA,
} from "../dominio/catalogos.ts";
import { LARGO_MAXIMO_DEL_TEXTO } from "../dominio/novedades.ts";

/**
 * Valida un cuerpo sin convertir tipos: lo lleva toda ruta que recibe uno. Por omisión Fastify convierte, y un `km: null`
 * quedaba emitido en el km 0, en un boletín que no se corrige. La URL y el query de los listados siguen convirtiéndose:
 * ahí todo llega como texto.
 */
export const validarSinConvertirTipos = AjvCompiler()({}, { customOptions: { coerceTypes: false } });

/** El problem+json (RFC 9457) de toda respuesta de error; igual al de `apps/api/src/problema.ts`. */
const esquemaDeProblema = {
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
  400: problema("Filtro mal formado"),
  401: problema("Sin token o token inválido"),
  403: problema("Ningún rol permite leer, o no es de la concesionaria (designaciones)"),
  404: problema("No existe o es ajeno: la respuesta no lo distingue"),
} as const;

const erroresDeEscritura = {
  400: problema("Entrada mal formada: falta un campo o tiene otro tipo (no se convierte: un nulo no es un cero)"),
  401: problema("Sin token o token inválido"),
  404: problema("No existe, o la línea o el ramal están fuera del alcance"),
  422: problema("Datos inválidos (en `errores`)"),
  503: problema("La auditoría o la numeración están ocupadas: no se guardó nada; `Retry-After` dice cuándo reintentar"),
} as const;
export const erroresAlEmitir = {
  ...erroresDeEscritura,
  403: problema("No es de la concesionaria, o no tiene vigente la designación de Operador de Control en la línea"),
} as const;
export const erroresAlDesignar = {
  ...erroresDeEscritura,
  403: problema("No es de la concesionaria, o la designación es propia (ADR 0012)"),
  409: problema("Se superpone con otra, ya venció o se revocó, o la versión es vieja"),
} as const;

/** La de lo que emite o designa una persona. */
const linea = { type: "string", enum: LINEAS_DE_LA_CONCESION } as const;
const ramal = { type: "string", maxLength: 100, pattern: PATRON_DEL_CODIGO } as const;
const km = { type: "number", minimum: 0, maximum: KM_MAXIMO, description: "Con tres decimales" } as const;
/** Las de un boletín ya emitido: el de incidente lleva las del suceso, aunque no sea de la concesión. */
const lineaDeBoletin = {
  type: "string",
  maxLength: 100,
  pattern: PATRON_DEL_CODIGO,
  description: "En uno de incidente, la del suceso: puede no ser de la concesión",
} as const;
const kmDeBoletin = { ...km, maximum: KM_MAXIMO_DE_UN_SUCESO } as const;
const id = { type: "string" } as const;
const instante = { type: "string", description: "ISO 8601 en UTC" } as const;
const fecha = { type: "string", pattern: "^\\d{4}-\\d{2}-\\d{2}$" } as const;
const fechaOpcional = { type: ["string", "null"], pattern: "^\\d{4}-\\d{2}-\\d{2}$" } as const;
const version = { type: "integer", minimum: 1, description: "La que se vio: si cambió, 409" } as const;
const funcion = { type: "string", enum: FUNCIONES_DESIGNADAS } as const;
const pagina = {
  despuesDe: { type: "string", maxLength: 100, description: "Id del último de la página anterior" },
  limite: { type: "integer", minimum: 1, maximum: 200, default: 50 },
} as const;

export const parametroId = {
  type: "object",
  required: ["id"],
  properties: { id: { type: "string", maxLength: 100 } },
} as const;

export const nuevaNovedad = {
  type: "object",
  additionalProperties: false,
  required: ["tipo", "linea", "ramal", "km", "texto"],
  properties: {
    tipo: {
      type: "string",
      enum: TIPOS_QUE_EMITE_UNA_PERSONA,
      description: "El de incidente lo emite el sistema al registrarse el suceso",
    },
    linea,
    ramal,
    km,
    texto: {
      type: "string",
      minLength: 1,
      maxLength: LARGO_MAXIMO_DEL_TEXTO,
      description: "No escribas nombres ni datos de personas: un boletín emitido no se edita ni se borra (Ley 25.326)",
    },
  },
} as const;

export const boletin = {
  type: "object",
  properties: {
    id,
    numero: { type: "integer", description: "Correlativo de la línea" },
    tipo: { type: "string", enum: TIPOS_DE_BOLETIN },
    empresaId: { type: "string" },
    linea: lineaDeBoletin,
    ramal,
    km: kmDeBoletin,
    texto: { type: "string" },
    autor: { type: "string", description: "`usuario:<id>` o `sistema:<proceso>`" },
    emitidoEn: instante,
    sucesoId: { type: ["string", "null"], description: "Solo en uno de incidente" },
    sucesoNumero: { type: ["string", "null"] },
  },
} as const;

const listaDe = (nombre: string, items: object) => ({
  type: "object",
  properties: { [nombre]: { type: "array", items }, siguiente: { type: ["string", "null"] } },
});
export const paginaDeBoletines = listaDe("boletines", boletin);

export const filtroDeBoletines = {
  type: "object",
  additionalProperties: false,
  properties: {
    linea: lineaDeBoletin,
    ramal,
    tipo: { type: "string", enum: TIPOS_DE_BOLETIN },
    numero: { type: "integer", minimum: 1, maximum: 2_147_483_647 },
    ...pagina,
  },
} as const;

/** El id del usuario en la identidad (`sub` del token). */
const usuarioId = { type: "string", minLength: 1, maxLength: 200, pattern: "^\\S+$" } as const;

export const nuevaDesignacion = {
  type: "object",
  additionalProperties: false,
  required: ["usuarioId", "linea", "funcion", "vigenteDesde"],
  properties: {
    usuarioId: { ...usuarioId, description: "El id del usuario en la identidad, nunca su nombre" },
    linea,
    funcion,
    vigenteDesde: { ...fecha, description: "Desde hoy (hora argentina)" },
    vigenteHasta: { ...fechaOpcional, description: "Último día, incluido; sin él, hasta que se revoca" },
  },
} as const;
export const cambioDeVigencia = {
  type: "object",
  additionalProperties: false,
  required: ["version"],
  properties: { version, vigenteDesde: fecha, vigenteHasta: fechaOpcional },
} as const;
export const revocacion = {
  type: "object",
  additionalProperties: false,
  required: ["version"],
  properties: { version },
} as const;

export const designacion = {
  type: "object",
  properties: {
    id,
    empresaId: { type: "string" },
    linea,
    funcion,
    usuarioId: { type: "string" },
    vigenteDesde: { type: "string" },
    vigenteHasta: { type: ["string", "null"] },
    revocadaEn: { type: ["string", "null"] },
    designadoPor: { type: "string" },
    designadoEn: instante,
    actualizadaPor: { type: "string", description: "Quien hizo el último cambio, también la revocación" },
    actualizadaEn: instante,
    version: { type: "integer" },
    vigente: { type: "boolean", description: "Al momento de la respuesta" },
  },
} as const;
export const paginaDeDesignaciones = listaDe("designaciones", designacion);
export const filtroDeDesignaciones = {
  type: "object",
  additionalProperties: false,
  properties: {
    linea,
    funcion,
    usuarioId: { ...usuarioId, description: "Sin distinguir mayúsculas: es la misma persona" },
    ...pagina,
  },
} as const;
