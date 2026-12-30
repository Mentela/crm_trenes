// Esquemas JSON de las rutas de la toma de posesión de cada línea (REQ-TRA-001; T2-87): validan la entrada y alimentan
// el OpenAPI. Las reglas de negocio las aplica el dominio.
import { LINEAS_DE_LA_CONCESION } from "../dominio/catalogos.ts";
import {
  ESTADOS_DE_PEDIDO_DE_TOMA,
  LARGO_MAXIMO_DEL_MOTIVO,
  LARGO_MAXIMO_DEL_RESPALDO,
  PATRON_DE_HORA,
} from "../dominio/tomaDePosesion.ts";
import { AYUDA_SIN_PERSONAS, erroresDeEscritura, problema } from "./esquemas.ts";

const SOLO_LA_CONCESIONARIA = "El usuario no es de la concesionaria (separación de funciones)";
const SIN_CONEXION = problema("`acta-de-la-red-sin-conexion`: no está conectada la lectura del acta de la red");

export const erroresAlCargarLaHora = {
  ...erroresDeEscritura,
  403: problema(SOLO_LA_CONCESIONARIA),
  409: problema(
    "`sin-acta-confirmada`, `fecha-distinta-de-la-del-acta`, `toma-de-posesion-pendiente` (hay otra sin confirmar) o " +
      "`circulaciones-propias-antes` (la hora nueva dejaría antes un hecho propio)",
  ),
  503: SIN_CONEXION,
} as const;

export const erroresAlResponderLaHora = {
  ...erroresDeEscritura,
  403: problema(`${SOLO_LA_CONCESIONARIA}, o confirma quien la cargó (\`separacion-de-funciones\`)`),
  404: problema("No existe, o la línea está fuera del alcance del usuario"),
  409: problema("`pedido-ya-respondido` o, al confirmar, `circulaciones-propias-antes`"),
  503: SIN_CONEXION,
} as const;

const linea = { type: "string", enum: LINEAS_DE_LA_CONCESION } as const;

export const filtroDeTomas = { type: "object", additionalProperties: false, properties: { linea } } as const;

export const filtroDePedidosDeToma = {
  type: "object",
  additionalProperties: false,
  properties: {
    linea,
    estado: { type: "string", enum: ESTADOS_DE_PEDIDO_DE_TOMA },
    despuesDe: { type: "string", maxLength: 100, description: "Id del último de la página anterior" },
    limite: { type: "integer", minimum: 1, maximum: 200, default: 50 },
  },
} as const;

export const nuevaHoraDeLaToma = {
  type: "object",
  required: ["linea", "fechaDelActa", "hora", "respaldo"],
  additionalProperties: false,
  properties: {
    linea,
    fechaDelActa: {
      type: "string",
      pattern: "^\\d{4}-\\d{2}-\\d{2}$",
      description: "La fecha del Acta de Toma de Posesión confirmada: con otra, 409",
    },
    hora: {
      type: "string",
      pattern: PATRON_DE_HORA,
      description: "`HH:MM`, en la hora oficial argentina; tiene que haber pasado",
    },
    respaldo: {
      type: "string",
      maxLength: LARGO_MAXIMO_DEL_RESPALDO,
      description: `El documento que respalda la hora: su tipo, número y fecha. ${AYUDA_SIN_PERSONAS}`,
    },
    motivo: {
      type: ["string", "null"],
      maxLength: LARGO_MAXIMO_DEL_MOTIVO,
      description: `Por qué se cambia; obligatorio si la línea ya tiene su hora. ${AYUDA_SIN_PERSONAS}`,
    },
  },
} as const;

export const descarteDeLaHora = {
  type: "object",
  required: ["motivo"],
  additionalProperties: false,
  properties: {
    motivo: {
      type: "string",
      maxLength: LARGO_MAXIMO_DEL_MOTIVO,
      description: `Por qué se descarta. ${AYUDA_SIN_PERSONAS}`,
    },
  },
} as const;

// Respuestas.

const instante = { type: "string", format: "date-time" } as const;
const camposDeLaHora = {
  id: { type: "string" },
  empresaId: { type: "string" },
  linea: { type: "string" },
  version: { type: "integer", description: "1 la primera vez; cada cambio confirmado suma uno" },
  fechaDelActa: { type: "string", format: "date" },
  referenciaDelActa: { type: "string" },
  tomaDePosesion: { ...instante, description: "El instante, en la hora oficial argentina" },
  respaldo: { type: "string" },
  diferenciaConLaConfiguracion: {
    type: ["object", "null"],
    description: "Si la configuración de la concesión dice otra hora: se informa y manda la de la línea",
    properties: {
      configurada: instante,
      segundos: { type: "integer", description: "Negativo si la de la línea es anterior a la configurada" },
    },
  },
} as const;

export const pedidoDeTomaDePosesion = {
  type: "object",
  properties: {
    ...camposDeLaHora,
    motivo: { type: ["string", "null"] },
    estado: { type: "string", enum: ESTADOS_DE_PEDIDO_DE_TOMA },
    cargadoPor: { type: "string" },
    cargadoEn: instante,
    respondidoPor: { type: ["string", "null"] },
    respondidoEn: { type: ["string", "null"], format: "date-time" },
    motivoDelDescarte: { type: ["string", "null"] },
  },
} as const;

export const tomaDePosesion = {
  type: "object",
  properties: {
    ...camposDeLaHora,
    pedidoId: { type: "string" },
    cargadaPor: { type: "string" },
    confirmadaPor: { type: "string" },
    confirmadaEn: instante,
  },
} as const;

export const listaDeTomas = {
  type: "object",
  properties: { tomas: { type: "array", items: tomaDePosesion } },
} as const;

export const paginaDePedidosDeToma = {
  type: "object",
  properties: {
    pedidos: { type: "array", items: pedidoDeTomaDePosesion },
    siguiente: { type: ["string", "null"] },
  },
} as const;
