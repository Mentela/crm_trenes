// Esquemas JSON de las rutas de la corrección de la hora de un paso (REQ-TRA-001; T2-101): validan la entrada y alimentan
// el OpenAPI. Las reglas de negocio las aplica el dominio.
import { LINEAS_DE_LA_CONCESION } from "../dominio/catalogos.ts";
import { ESTADOS_DE_CIRCULACION, PATRON_DE_INSTANTE, PERTENENCIAS } from "../dominio/circulaciones.ts";
import { PATRON_DE_ID_DE_CIRCULACION, PATRON_DE_ID_DE_PASO } from "../dominio/correcciones.ts";
import {
  ESTADOS_DE_PEDIDO_DE_TOMA,
  LARGO_MAXIMO_DEL_MOTIVO,
  LARGO_MAXIMO_DEL_RESPALDO,
} from "../dominio/tomaDePosesion.ts";
import { AYUDA_SIN_PERSONAS, erroresDeEscritura, problema } from "./esquemas.ts";

const SOLO_LA_CONCESIONARIA =
  "El usuario no es de la concesionaria (separación de funciones), tampoco el operador que corre el tren";

export const erroresAlPedirCorreccion = {
  ...erroresDeEscritura,
  403: problema(SOLO_LA_CONCESIONARIA),
  404: problema("El paso no existe, o es de un tren de otro operador, empresa, línea o ramal"),
  409: problema("`correccion-pendiente`: el paso ya tiene otra sin confirmar"),
} as const;

export const erroresAlResponderCorreccion = {
  ...erroresDeEscritura,
  403: problema(`${SOLO_LA_CONCESIONARIA}, o confirma quien la pidió (\`separacion-de-funciones\`)`),
  404: problema("No existe, o es de un tren de otro operador, empresa, línea o ramal"),
  409: problema(
    "`pedido-ya-respondido` o, al confirmar, `cambio-de-lado-distinto` (cambió la hora de la toma de posesión y el hecho " +
      "ya no pasa de lado como decía el pedido: se descarta y se pide de nuevo)",
  ),
} as const;

/** Contrato 7.2.10.2: los textos libres no le llegan a un operador. */
const QUIEN_LO_LEE = "Lo leen todos los que ven el tren, también el subcontratista y la CNRT; un operador, no";
const NO_SE_MUESTRA = "Para un operador es siempre nulo, que quiere decir «no se muestra» y no «no hay»";

const linea = { type: "string", enum: LINEAS_DE_LA_CONCESION } as const;

export const filtroDeCorrecciones = {
  type: "object",
  additionalProperties: false,
  properties: {
    linea,
    estado: { type: "string", enum: ESTADOS_DE_PEDIDO_DE_TOMA },
    circulacionId: { type: "string", pattern: PATRON_DE_ID_DE_CIRCULACION, description: "Las de un solo tren" },
    despuesDe: { type: "string", maxLength: 100, description: "Id del último de la página anterior" },
    limite: { type: "integer", minimum: 1, maximum: 200, default: 50 },
  },
} as const;

export const nuevaCorreccion = {
  type: "object",
  required: ["linea", "transicionId", "horaCorregida", "motivo", "respaldo"],
  additionalProperties: false,
  properties: {
    linea: { ...linea, description: "La del tren: con otra, 422" },
    transicionId: {
      type: "string",
      pattern: PATRON_DE_ID_DE_PASO,
      description: "El paso que se corrige, cualquiera menos la programación: `transiciones[].id` de la circulación",
    },
    horaCorregida: {
      type: "string",
      pattern: PATRON_DE_INSTANTE,
      description: "Cuándo pasó de verdad, con su huso y al segundo; tiene que haber pasado",
    },
    motivo: {
      type: "string",
      maxLength: LARGO_MAXIMO_DEL_MOTIVO,
      description: `Por qué se corrige. ${QUIEN_LO_LEE}. ${AYUDA_SIN_PERSONAS}`,
    },
    respaldo: {
      type: "string",
      maxLength: LARGO_MAXIMO_DEL_RESPALDO,
      description: `El documento que dice la hora buena: su tipo, número y fecha. ${QUIEN_LO_LEE}. ${AYUDA_SIN_PERSONAS}`,
    },
  },
} as const;

export const descarteDeLaCorreccion = {
  type: "object",
  required: ["motivo"],
  additionalProperties: false,
  properties: {
    motivo: {
      type: "string",
      maxLength: LARGO_MAXIMO_DEL_MOTIVO,
      description: `Por qué se descarta. ${QUIEN_LO_LEE}. ${AYUDA_SIN_PERSONAS}`,
    },
  },
} as const;

// Respuestas.

const instante = { type: "string", format: "date-time" } as const;
const lado = { type: "string", enum: PERTENENCIAS } as const;
export const correccionDeHora = {
  type: "object",
  properties: {
    id: { type: "string" },
    empresaId: { type: "string" },
    operadorEmpresaId: { type: "string" },
    linea: { type: "string" },
    ramal: { type: "string" },
    circulacionId: { type: "string" },
    tren: { type: "string" },
    transicionId: { type: "string" },
    orden: { type: "integer", description: "El del paso; el 2 es el primer hecho, del que sale de quién es el tren" },
    hacia: { type: "string", enum: ESTADOS_DE_CIRCULACION },
    version: { type: "integer", description: "1 la primera corrección del paso; vale la confirmada de mayor versión" },
    horaDelHecho: { ...instante, description: "La original, como la informaron: no cambia" },
    horaAnterior: { ...instante, description: "La que valía al pedirla: la original o la de la corrección anterior" },
    horaCorregida: { ...instante, description: "Vale desde que otra persona la confirma" },
    cambioDeLado: {
      type: "object",
      description:
        "De quién es el hecho con la hora anterior y con la corregida (contrato 5.5.2), según la toma de posesión que regía " +
        "al pedirla. Si cambió, no se puede confirmar",
      properties: {
        de: lado,
        a: lado,
        cambiaElHecho: { type: "boolean" },
        cambiaElTren: { type: "boolean", description: "El tren es de quien sea su primer hecho: solo cambia con él" },
      },
    },
    motivo: { type: ["string", "null"], description: `Por qué se corrige. ${NO_SE_MUESTRA}` },
    respaldo: { type: ["string", "null"], description: `El documento que dice la hora buena. ${NO_SE_MUESTRA}` },
    estado: { type: "string", enum: ESTADOS_DE_PEDIDO_DE_TOMA },
    pedidoPor: { type: "string" },
    pedidoEn: instante,
    respondidoPor: { type: ["string", "null"] },
    respondidoEn: { type: ["string", "null"], format: "date-time" },
    motivoDelDescarte: {
      type: ["string", "null"],
      description: `Por qué se descartó; para los demás, nulo si no está descartada. ${NO_SE_MUESTRA}`,
    },
  },
} as const;

export const paginaDeCorrecciones = {
  type: "object",
  properties: {
    correcciones: { type: "array", items: correccionDeHora },
    siguiente: { type: ["string", "null"] },
  },
} as const;
