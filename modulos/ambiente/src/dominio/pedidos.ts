// Pedidos de información adicional de la AC sobre la gestión ambiental y social (REQ-AMB-017; contrato 19.6.8: mapas,
// fotos, convenios, permisos de paso, actas de reuniones, minutas y otros; 24.1.5: la información que pida la AC, en el
// plazo que fije). El incumplimiento cuesta 1.000 UP por día (anexo IV 5.5): por eso cada pedido abre un reloj. Lo
// cumple el envío de la respuesta con hora y constancia (`comunicaciones.ts`).
import {
  type Calendario,
  crearReloj,
  type EstadoReloj,
  evaluarReloj,
  type FechaCivil,
  fechaCivilAR,
  inicioDelDiaAR,
  sumarDias,
} from "@crm/plazos";
import type { ErrorDeCampo } from "./captura.ts";
import { CALENDARIO_ADMINISTRATIVO_POR_DEFECTO, instanteValido } from "./pasivosDetectados.ts";

/** Contrato 19.6.8: lo que la respuesta puede llevar. */
export const CLASES_DE_DOCUMENTO_DE_PEDIDO = ["mapa", "foto", "convenio", "permiso", "acta", "minuta", "otro"] as const;
export type ClaseDeDocumentoDePedido = (typeof CLASES_DE_DOCUMENTO_DE_PEDIDO)[number];

/**
 * De dónde sale el documento: subido para el pedido o tomado del repositorio del módulo (una foto de la línea de base,
 * el documento de una reunión, un convenio o un permiso de paso, o el de una licencia).
 */
export const ORIGENES_DE_DOCUMENTO = ["subido", "foto_linea_base", "registro_social", "licencia"] as const;
export type OrigenDeDocumento = (typeof ORIGENES_DE_DOCUMENTO)[number];

/** El plazo que fija la AC: en días hábiles administrativos (lo habitual) o corridos. */
export const UNIDADES_DE_PLAZO = ["dias_habiles", "dias_corridos"] as const;
export type UnidadDePlazo = (typeof UNIDADES_DE_PLAZO)[number];
export type PlazoDelPedido = { cantidad: number; unidad: UnidadDePlazo };

export const PLAZO_MAXIMO_DIAS = 365;
export const LARGO_MAXIMO_DEL_REQUIRENTE = 200;
export const LARGO_MAXIMO_DE_LA_REFERENCIA = 100;
export const LARGO_MAXIMO_DEL_ASUNTO = 4000;
export const LARGO_MAXIMO_DE_LA_DESCRIPCION = 500;

export type DatosDePedido = {
  /** ISO 8601 con zona horaria: cuándo llegó el pedido. Desde ahí corre el plazo. */
  recibidoEn: string;
  /** Quién lo pide en la AC (área o funcionario). */
  requirente: string;
  /** Nota, expediente o acta de la AC. */
  referencia: string | null;
  asunto: string;
  plazo: PlazoDelPedido;
  /** Un pedido sobre toda la empresa no lleva línea ni ramal. */
  linea: string | null;
  ramal: string | null;
};

const incluido = <T extends string>(lista: readonly T[], valor: string): valor is T =>
  (lista as readonly string[]).includes(valor);

const textoValido = (texto: string, largo: number) => texto.trim() !== "" && texto.length <= largo;

/** Faltas de los datos de un pedido: para el alta y para cada edición. */
export function erroresDePedido(datos: DatosDePedido, ahora: Date): ErrorDeCampo[] {
  const errores: ErrorDeCampo[] = [];
  const recibido = instanteValido(datos.recibidoEn);
  if (!recibido) {
    errores.push({ campo: "recibidoEn", mensaje: "Fecha y hora de recepción, ISO 8601 con zona horaria" });
  } else if (recibido.getTime() > ahora.getTime()) {
    errores.push({ campo: "recibidoEn", mensaje: "La recepción no puede ser futura" });
  }
  if (!textoValido(datos.requirente, LARGO_MAXIMO_DEL_REQUIRENTE)) {
    errores.push({ campo: "requirente", mensaje: `Quién lo pide, hasta ${LARGO_MAXIMO_DEL_REQUIRENTE} caracteres` });
  }
  if (datos.referencia !== null && !textoValido(datos.referencia, LARGO_MAXIMO_DE_LA_REFERENCIA)) {
    errores.push({ campo: "referencia", mensaje: `Hasta ${LARGO_MAXIMO_DE_LA_REFERENCIA} caracteres, o nada` });
  }
  if (!textoValido(datos.asunto, LARGO_MAXIMO_DEL_ASUNTO)) {
    errores.push({ campo: "asunto", mensaje: `Qué se pide, hasta ${LARGO_MAXIMO_DEL_ASUNTO} caracteres` });
  }
  const { cantidad, unidad } = datos.plazo;
  if (!Number.isInteger(cantidad) || cantidad < 1 || cantidad > PLAZO_MAXIMO_DIAS) {
    errores.push({ campo: "plazo.cantidad", mensaje: `Días enteros, de 1 a ${PLAZO_MAXIMO_DIAS}` });
  }
  if (!incluido(UNIDADES_DE_PLAZO, unidad)) {
    errores.push({ campo: "plazo.unidad", mensaje: `Uno de: ${UNIDADES_DE_PLAZO.join(", ")}` });
  }
  if (datos.ramal !== null && datos.linea === null) {
    errores.push({ campo: "linea", mensaje: "Un pedido sobre un ramal indica también su línea" });
  }
  return errores;
}

/**
 * Hábiles administrativos del calendario que recibe (por omisión, lunes a viernes salvo feriados nacionales). En días
 * corridos, si el último cae en un inhábil, el plazo pasa al hábil siguiente (contrato 1.2.1.15).
 */
const relojDelPedido = (recibidoEn: Date, { cantidad, unidad }: PlazoDelPedido, calendario: Calendario) =>
  crearReloj({ inicio: recibidoEn, plazo: { unidad, cantidad, calendario } });

/** Último instante dentro del plazo: el final del último día (hora argentina). */
export const vencimientoDelPedido = (
  recibidoEn: Date,
  plazo: PlazoDelPedido,
  calendario: Calendario = CALENDARIO_ADMINISTRATIVO_POR_DEFECTO,
): Date => relojDelPedido(recibidoEn, plazo, calendario).vencimiento;

/** Estado del reloj a una hora: en curso, por vencer (último cuarto del plazo) o vencido. */
export const estadoDelPedido = (
  recibidoEn: Date,
  plazo: PlazoDelPedido,
  ahora: Date,
  calendario: Calendario = CALENDARIO_ADMINISTRATIVO_POR_DEFECTO,
): EstadoReloj => evaluarReloj(relojDelPedido(recibidoEn, plazo, calendario), ahora).estado;

const DIA_MS = 86_400_000;
const diasEntre = (desde: FechaCivil, hasta: FechaCivil) =>
  Math.round((Date.parse(`${hasta}T12:00:00Z`) - Date.parse(`${desde}T12:00:00Z`)) / DIA_MS);

/**
 * Desde qué instante de recepción un pedido con ese plazo todavía no venció a la hora `ahora`, con el calendario dado:
 * recibido antes, está vencido; desde ahí, no. Sirve para filtrar vencidos en la consulta con el mismo cálculo que el
 * reloj, sin usar el vencimiento guardado. El plazo en días se cuenta desde la fecha civil argentina de la recepción
 * (contrato 1.2.1.15) y el vencimiento no retrocede si la recepción es posterior, así que el límite es la medianoche
 * argentina del primer día cuyo vencimiento todavía no pasó.
 */
export function recibidoSinVencerDesde(
  plazo: PlazoDelPedido,
  ahora: Date,
  calendario: Calendario = CALENDARIO_ADMINISTRATIVO_POR_DEFECTO,
): Date {
  const vencidoSiSeRecibioEl = (fecha: FechaCivil) =>
    vencimientoDelPedido(inicioDelDiaAR(fecha), plazo, calendario).getTime() < ahora.getTime();
  // Recibido hoy no venció: el plazo termina, como pronto, al final de mañana. Hacia atrás, con saltos que se duplican,
  // hasta un día vencido; después, búsqueda binaria entre ese día (vencido) y el último no vencido.
  let enPlazo = fechaCivilAR(ahora);
  let salto = 1;
  let vencida = sumarDias(enPlazo, -salto);
  while (!vencidoSiSeRecibioEl(vencida)) {
    enPlazo = vencida;
    salto *= 2;
    vencida = sumarDias(enPlazo, -salto);
  }
  while (diasEntre(vencida, enPlazo) > 1) {
    const medio = sumarDias(vencida, Math.floor(diasEntre(vencida, enPlazo) / 2));
    if (vencidoSiSeRecibioEl(medio)) vencida = medio;
    else enPlazo = medio;
  }
  return inicioDelDiaAR(enPlazo);
}

/** La clase de un documento tomado del repositorio del módulo sale de su origen. */
export function claseDelOrigen(
  origen: Exclude<OrigenDeDocumento, "subido">,
  claseDelRegistro: string | null,
): ClaseDeDocumentoDePedido {
  if (origen === "foto_linea_base") return "foto";
  if (origen === "licencia") return "permiso";
  const clase = claseDelRegistro ?? "";
  return incluido(CLASES_DE_DOCUMENTO_DE_PEDIDO, clase) ? clase : "otro";
}

/** Faltas de un documento que se agrega a la respuesta: uno subido trae clase y archivo; uno del módulo, su registro. */
export function erroresDeDocumentoDePedido(datos: {
  origen: string;
  clase?: string | undefined;
  origenId?: string | undefined;
  conArchivo: boolean;
  descripcion: string;
}): ErrorDeCampo[] {
  const errores: ErrorDeCampo[] = [];
  if (!incluido(ORIGENES_DE_DOCUMENTO, datos.origen)) {
    errores.push({ campo: "origen", mensaje: `Uno de: ${ORIGENES_DE_DOCUMENTO.join(", ")}` });
  } else if (datos.origen === "subido") {
    if (!incluido(CLASES_DE_DOCUMENTO_DE_PEDIDO, datos.clase ?? "")) {
      errores.push({ campo: "clase", mensaje: `Uno de: ${CLASES_DE_DOCUMENTO_DE_PEDIDO.join(", ")}` });
    }
    if (!datos.conArchivo) errores.push({ campo: "documento", mensaje: "El archivo subido para el pedido" });
    if (datos.origenId !== undefined) errores.push({ campo: "origenId", mensaje: "Solo para un documento del módulo" });
  } else {
    if (!datos.origenId?.trim()) errores.push({ campo: "origenId", mensaje: "El registro de donde sale el documento" });
    if (datos.clase !== undefined) errores.push({ campo: "clase", mensaje: "La clase sale del registro de origen" });
    if (datos.conArchivo) errores.push({ campo: "documento", mensaje: "Solo para un documento subido" });
  }
  if (!textoValido(datos.descripcion, LARGO_MAXIMO_DE_LA_DESCRIPCION)) {
    errores.push({
      campo: "descripcion",
      mensaje: `Qué es y por qué responde al pedido, hasta ${LARGO_MAXIMO_DE_LA_DESCRIPCION} caracteres`,
    });
  }
  return errores;
}
