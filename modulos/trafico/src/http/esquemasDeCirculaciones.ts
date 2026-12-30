// Esquemas JSON de las rutas de las circulaciones (REQ-TRA-004 y REQ-TRA-036; T2-05): validan la entrada y alimentan el
// OpenAPI. Las reglas de negocio las aplica el dominio.
import { LINEAS_DE_LA_CONCESION } from "../dominio/catalogos.ts";
import {
  ESTADOS_DE_CIRCULACION,
  ESTADOS_INFORMADOS,
  FUENTES_DE_TRANSICION,
  PATRON_DE_CODIGO,
  PATRON_DE_INSTANTE,
  PATRON_DE_TREN,
  PERTENENCIAS,
} from "../dominio/circulaciones.ts";
import { LARGO_MAXIMO_DEL_MOTIVO } from "../dominio/tomaDePosesion.ts";
import { AYUDA_SIN_PERSONAS, erroresDeEscritura, problema } from "./esquemas.ts";

const { 409: _, ...sinConflicto } = erroresDeEscritura;

export const erroresAlProgramar = {
  ...sinConflicto,
  403: problema("El usuario no es de la concesionaria (separación de funciones)"),
  404: problema("La línea o el ramal están fuera del alcance del usuario"),
} as const;

export const erroresAlTransicionar = {
  ...erroresDeEscritura,
  403: problema("El usuario no informa por esta ruta, o no puede informar ese estado (separación de funciones)"),
  404: problema("No existe, o es de otro operador, empresa, línea o ramal"),
  409: problema("`transicion-no-permitida`: desde el estado de ahora no se pasa a ese; el detalle dice a cuáles sí"),
} as const;

const linea = { type: "string", enum: LINEAS_DE_LA_CONCESION } as const;
const codigo = { type: "string", pattern: PATRON_DE_CODIGO } as const;
const instanteEscrito = { type: "string", pattern: PATRON_DE_INSTANTE } as const;

export const filtroDeCirculaciones = {
  type: "object",
  additionalProperties: false,
  properties: {
    linea,
    estado: { type: "string", enum: ESTADOS_DE_CIRCULACION },
    despuesDe: { type: "string", maxLength: 100, description: "Id del último de la página anterior" },
    limite: { type: "integer", minimum: 1, maximum: 200, default: 50 },
  },
} as const;

export const nuevaCirculacion = {
  type: "object",
  required: ["linea", "ramal", "tren", "operadorEmpresaId", "salidaProgramada"],
  additionalProperties: false,
  properties: {
    linea,
    ramal: { ...codigo, description: "El ramal de donde sale" },
    tren: { type: "string", pattern: PATRON_DE_TREN, description: "El número o la clave del tren" },
    operadorEmpresaId: { ...codigo, description: "La empresa que corre el tren" },
    salidaProgramada: { ...instanteEscrito, description: "Fecha y hora con su huso" },
  },
} as const;

export const nuevaTransicion = {
  type: "object",
  required: ["estado", "horaDelHecho"],
  additionalProperties: false,
  properties: {
    estado: { type: "string", enum: ESTADOS_INFORMADOS, description: "El estado al que pasa" },
    horaDelHecho: {
      ...instanteEscrito,
      description: "Cuándo pasó, con su huso; la hora de carga la pone el sistema (REQ-TRA-036)",
    },
    motivo: {
      type: ["string", "null"],
      maxLength: LARGO_MAXIMO_DEL_MOTIVO,
      description: `Obligatorio para cancelar. ${AYUDA_SIN_PERSONAS}`,
    },
  },
} as const;

// Respuestas.

const instante = { type: "string", format: "date-time" } as const;
const pertenencia = {
  type: ["string", "null"],
  enum: [...PERTENENCIAS, null],
} as const;

const camposDeLaCirculacion = {
  id: { type: "string" },
  empresaId: { type: "string" },
  operadorEmpresaId: { type: "string" },
  linea: { type: "string" },
  ramal: { type: "string" },
  tren: { type: "string" },
  salidaProgramada: instante,
  programadaPor: { type: "string" },
  programadaEn: instante,
  estado: { type: "string", enum: ESTADOS_DE_CIRCULACION },
  pertenencia: {
    ...pertenencia,
    description:
      "La de su primer hecho, por orden y no por hora (contrato 5.5.2): `propia`, `bcyl` (anterior a la toma de posesión) o `pendiente` (la línea todavía no la " +
      "tiene fijada); nulo si solo está programada",
  },
  primerHecho: {
    type: ["object", "null"],
    description:
      "El hecho del que sale `pertenencia`. Si lo informaron con la hora corrida no se rechaza: se ve comparando sus dos " +
      "horas. Nulo si solo está programada",
    properties: {
      hacia: { type: "string", enum: ESTADOS_DE_CIRCULACION },
      fuente: { type: "string", enum: FUENTES_DE_TRANSICION },
      horaDelHecho: { ...instante, description: "La de origen, como la informaron" },
      horaDeRecepcion: { ...instante, description: "La de carga, del reloj del sistema" },
    },
  },
} as const;

export const circulacion = {
  type: "object",
  properties: {
    ...camposDeLaCirculacion,
    transiciones: {
      type: "array",
      items: {
        type: "object",
        properties: {
          id: { type: "string" },
          orden: { type: "integer" },
          desde: { type: ["string", "null"] },
          hacia: { type: "string", enum: ESTADOS_DE_CIRCULACION },
          fuente: { type: "string", enum: FUENTES_DE_TRANSICION, description: "Sale del canal, no del cuerpo" },
          informadaPor: { type: "string" },
          horaDelHecho: { ...instante, description: "La de origen" },
          horaDeRecepcion: { ...instante, description: "La de carga, del reloj del sistema" },
          motivo: { type: ["string", "null"] },
          pertenencia: { ...pertenencia, description: "Por la hora del hecho; nulo en la programación" },
        },
      },
    },
  },
} as const;

export const paginaDeCirculaciones = {
  type: "object",
  properties: {
    circulaciones: { type: "array", items: { type: "object", properties: camposDeLaCirculacion } },
    siguiente: { type: ["string", "null"] },
  },
} as const;
