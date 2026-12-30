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
import { FUENTES_EXTERNAS } from "../dominio/desfases.ts";
import { LARGO_MAXIMO_DEL_MOTIVO } from "../dominio/tomaDePosesion.ts";
import { AYUDA_SIN_PERSONAS, erroresDeEscritura, erroresDeLectura, problema } from "./esquemas.ts";

export const erroresAlProgramar = {
  ...erroresDeEscritura,
  403: problema("El usuario no es de la concesionaria (separación de funciones)"),
  404: problema("La línea o el ramal están fuera del alcance del usuario"),
  409: problema(
    "`circulacion-ya-programada`: hay otro sin cancelar con la misma línea, ramal, número, operador y salida; el " +
      "detalle dice cuál es y si se puede cancelar",
  ),
} as const;

const { 404: _, ...sinRecurso } = erroresDeLectura;
export const erroresAlListarDesfases = {
  400: problema("Filtro mal formado"),
  ...sinRecurso,
  422: problema("`dia-invalido`: esa fecha no existe o todavía no llegó, en la hora argentina"),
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
    primerHechoConDesfase: {
      type: "boolean",
      enum: [true],
      description:
        "Solo las que tienen la hora corrida en su primer hecho, el que decide de quién es el tren (contrato 5.5.2)",
    },
    despuesDe: { type: "string", maxLength: 100, description: "Id del último de la página anterior" },
    limite: { type: "integer", minimum: 1, maximum: 200, default: 50 },
  },
} as const;

export const filtroDeDesfases = {
  type: "object",
  additionalProperties: false,
  properties: {
    dia: {
      type: "string",
      pattern: "^20\\d{2}-\\d{2}-\\d{2}$",
      description: "Día argentino en que se recibieron los datos, hasta hoy; sin él, hoy",
    },
    linea,
  },
} as const;

export const nuevaCirculacion = {
  type: "object",
  required: ["linea", "ramal", "tren", "operadorEmpresaId", "salidaProgramada"],
  additionalProperties: false,
  properties: {
    linea,
    ramal: { ...codigo, description: "El ramal de donde sale" },
    tren: { type: "string", maxLength: 60, pattern: PATRON_DE_TREN, description: "El número o la clave del tren" },
    operadorEmpresaId: { ...codigo, description: "La empresa que corre el tren" },
    salidaProgramada: {
      ...instanteEscrito,
      description: "Fecha y hora con su huso, al segundo: con una fracción distinta de cero, 422",
    },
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
const desfaseSegundos = {
  type: ["number", "null"],
  description:
    "La marca de desfase: segundos entre la hora de origen y la de recepción si pasan de 30. Positivos, la de origen está " +
    "adelantada; negativos, es anterior: un reloj atrasado o un aviso que llegó tarde (REQ-TRA-036)",
} as const;
const horaCorregida = {
  type: ["string", "null"],
  format: "date-time",
  description:
    "La que vale, si la original se corrigió entre dos personas; nula si no. Quién y cuándo, en " +
    "`/trafico/pedidos-de-correccion-de-hora`",
} as const;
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
      "El hecho del que sale `pertenencia`. Si lo informaron con la hora corrida no se rechaza: lleva la marca en " +
      "`desfaseSegundos`. Nulo si solo está programada",
    properties: {
      hacia: { type: "string", enum: ESTADOS_DE_CIRCULACION },
      fuente: { type: "string", enum: FUENTES_DE_TRANSICION },
      horaDelHecho: { ...instante, description: "La de origen, como la informaron" },
      horaDeRecepcion: { ...instante, description: "La de carga, del reloj del sistema" },
      desfaseSegundos,
      horaCorregida,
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
          desfaseSegundos,
          horaCorregida,
          motivo: { type: ["string", "null"] },
          pertenencia: {
            ...pertenencia,
            description: "Por la hora del hecho, la corregida si la hay; nulo en la programación",
          },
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

const cantidad = { type: "integer" } as const;
const diferencia = { type: ["number", "null"] } as const;
export const desfasesDelDia = {
  type: "object",
  properties: {
    dia: { type: "string", format: "date" },
    fuentes: {
      type: "array",
      description: "Las que mandaron al menos un dato con desfase",
      items: {
        type: "object",
        properties: {
          linea: { type: "string" },
          fuente: { type: "string", enum: FUENTES_EXTERNAS },
          operadorEmpresaId: { type: ["string", "null"], description: "El operador que informó; nulo en las demás" },
          informados: { ...cantidad, description: "Todos los datos de esa fuente en el día" },
          adelantados: { ...cantidad, description: "Con la hora de origen posterior a la de recepción" },
          mayorAdelantoSegundos: diferencia,
          atrasados: { ...cantidad, description: "Con la hora de origen anterior a la de recepción" },
          mayorAtrasoSegundos: { ...diferencia, description: "Negativo" },
          primerosHechos: {
            ...cantidad,
            description:
              "Cuántos de los marcados deciden de quién es su tren; cuáles son, en `/trafico/circulaciones` con " +
              "`primerHechoConDesfase`",
          },
        },
      },
    },
    sinDatos: {
      type: "array",
      description:
        "Por línea del alcance del usuario, o solo la pedida, las fuentes de las que ese día no llegó nada de lo que él " +
        "ve: no se sabe si están en hora. La fuente `operador` es por todos los operadores juntos: ninguno informó, sin " +
        "decir que alguno debía hacerlo",
      items: {
        type: "object",
        properties: { linea, fuente: { type: "string", enum: FUENTES_EXTERNAS } },
      },
    },
  },
} as const;
