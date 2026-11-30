// Envíos a la AC con hora y constancia (T1-79): la comunicación del pasivo preexistente no conocido (REQ-AMB-007;
// contrato 19.5.1: dentro de los 20 días hábiles de detectado, como condición para eximirse de responsabilidad) y la
// respuesta a un pedido de información (REQ-AMB-017; contrato 19.6.8 y 24.1.5; anexo IV 5.5: 1.000 UP por día sin
// presentar). Cada envío registra cuándo salió, por qué medio y con qué constancia de entrega (número de nota o
// expediente), y fija la huella SHA-256 de lo enviado: la del texto y la de cada foto o documento, y una huella del
// conjunto que cambia si cambia cualquiera de ellos.
import { createHash } from "node:crypto";
import { ErrorDeDominio } from "@crm/nucleo";
import type { EstadoReloj } from "@crm/plazos";
import type { ErrorDeCampo } from "./captura.ts";
import { instanteValido } from "./pasivosDetectados.ts";
import { LARGO_MAXIMO_DE_LA_REFERENCIA, MEDIOS_DE_PRESENTACION } from "./presentaciones.ts";
import { jsonCanonico } from "./versiones.ts";

export const LARGO_MAXIMO_DEL_TEXTO = 8000;
/** Fotos que acompañan la comunicación de un pasivo, como en el alta de la línea de base. */
export const MAXIMO_DE_FOTOS = 20;
/** Las fotos de la comunicación: JPEG o PNG. */
export const TIPOS_DE_FOTO = ["image/jpeg", "image/png"] as const;

export type DatosDeEnvio = {
  /** Lo que se le dice a la AC: la nota de la comunicación o de la respuesta. */
  texto: string;
  /** ISO 8601 con zona horaria: cuándo salió hacia la AC. */
  enviadaEn: string;
  medio: string;
  /** La constancia de la entrega: número de nota, de expediente o del registro de mesa de entradas. */
  referencia: string;
};

/** Cómo terminó el reloj con el envío: dentro del plazo o después (contrato 19.5.1; anexo IV 5.5). */
export type Cumplimiento = "cumplido" | "cumplido_tarde";

/**
 * Faltas de un envío: el texto, la hora con zona (no futura ni anterior a `desde`, el hecho que abrió el reloj: la
 * detección del pasivo o la recepción del pedido), el medio del catálogo de las presentaciones y la constancia.
 */
export function erroresDeEnvio(datos: DatosDeEnvio, contexto: { ahora: Date; desde: Date }): ErrorDeCampo[] {
  const errores: ErrorDeCampo[] = [];
  const texto = datos.texto.trim();
  if (texto === "" || texto.length > LARGO_MAXIMO_DEL_TEXTO) {
    errores.push({ campo: "texto", mensaje: `Lo que se envía a la AC, hasta ${LARGO_MAXIMO_DEL_TEXTO} caracteres` });
  }
  const enviada = instanteValido(datos.enviadaEn);
  if (!enviada) {
    errores.push({ campo: "enviadaEn", mensaje: "Fecha y hora del envío, ISO 8601 con zona horaria" });
  } else if (enviada.getTime() > contexto.ahora.getTime()) {
    errores.push({ campo: "enviadaEn", mensaje: "El envío no puede ser futuro" });
  } else if (enviada.getTime() < contexto.desde.getTime()) {
    errores.push({ campo: "enviadaEn", mensaje: "No puede ser anterior al hecho que abrió el plazo" });
  }
  if (!(MEDIOS_DE_PRESENTACION as readonly string[]).includes(datos.medio)) {
    errores.push({ campo: "medio", mensaje: `Uno de: ${MEDIOS_DE_PRESENTACION.join(", ")}` });
  }
  const referencia = datos.referencia.trim();
  if (referencia === "" || referencia.length > LARGO_MAXIMO_DE_LA_REFERENCIA) {
    errores.push({
      campo: "referencia",
      mensaje: `Número de nota o expediente de la entrega, hasta ${LARGO_MAXIMO_DE_LA_REFERENCIA} caracteres`,
    });
  }
  return errores;
}

const sha256 = (texto: string) => createHash("sha256").update(texto, "utf8").digest("hex");

/** SHA-256 (hexadecimal) del texto enviado, en UTF-8. */
export const huellaDeTexto = (texto: string): string => sha256(texto);

/**
 * Contrato 19.5.1 (REQ-AMB-007): la constancia de la comunicación de un pasivo, sobre el pasivo, la huella del texto y
 * la de cada foto en el orden en que se enviaron.
 */
export const huellaDeComunicacion = (datos: {
  pasivoDetectadoId: string;
  textoHuella: string;
  fotos: readonly string[];
}): string => sha256(jsonCanonico({ ...datos, fotos: [...datos.fotos] }));

/** Contrato 19.6.8 (REQ-AMB-017): la constancia de la respuesta, sobre el pedido, el texto y cada documento. */
export const huellaDeRespuesta = (datos: {
  pedidoId: string;
  textoHuella: string;
  documentos: readonly { documentoId: string; huella: string }[];
}): string =>
  sha256(
    jsonCanonico({
      ...datos,
      documentos: datos.documentos.map((d) => ({ documentoId: d.documentoId, huella: d.huella })),
    }),
  );

/** Enviado hasta el último instante del plazo, cumple; después, «cumplido tarde». */
export const cumplimientoDelEnvio = (enviadaEn: Date, venceEn: Date): Cumplimiento =>
  enviadaEn.getTime() <= venceEn.getTime() ? "cumplido" : "cumplido_tarde";

/**
 * El reloj de un envío a la AC: corre (en curso, por vencer, vencido) hasta que sale el envío, y entonces muestra cómo
 * se cumplió. Enviado fuera de plazo, «cumplido tarde» (contrato 19.5.1; anexo IV 5.5), como en sucesos.
 */
export type EstadoDelRelojDeEnvio = EstadoReloj | Cumplimiento;

/** Con el envío hecho, su cumplimiento; sin él, el estado del reloj que corre. */
export const estadoDelRelojConEnvio = (
  cumplimiento: Cumplimiento | null,
  sinEnvio: EstadoReloj,
): EstadoDelRelojDeEnvio => cumplimiento ?? sinEnvio;

/**
 * Contrato 19.5.1 y 19.6.8: lo enviado a la AC se juzgó contra el vencimiento de ese momento y no cambia después. Si una
 * corrección posterior lo recalcula distinto (por ejemplo, porque se cargó un feriado o un asueto), no sale: responde
 * 409 con su motivo en vez de chocar con la base.
 */
export function exigirVencimientoIntacto(datos: { enviado: boolean; vigente: Date; recalculado: Date }): void {
  if (!datos.enviado || datos.vigente.getTime() === datos.recalculado.getTime()) return;
  throw error(
    "vencimiento-recalculado",
    409,
    "El vencimiento cambiaría después del envío",
    `Con el calendario de hábiles actual el plazo vencería el ${datos.recalculado.toISOString()}, no el ` +
      `${datos.vigente.toISOString()} con el que se juzgó el envío a la AC (contrato 19.5.1 y 19.6.8): la corrección ` +
      "no se guarda",
  );
}

/**
 * Contrato 19.5.1: la eximición del preexistente no conocido depende del aviso a tiempo. Queda «en riesgo» si el aviso
 * salió tarde o si el reloj venció sin aviso. Es una marca: si se pierde o no la decide una persona.
 */
export const eximicionEnRiesgo = (datos: {
  clasificacion: string | null;
  cumplimiento: Cumplimiento | null;
  estado: EstadoDelRelojDeEnvio | null;
}): boolean =>
  datos.clasificacion === "preexistente_no_conocido" &&
  (datos.cumplimiento === "cumplido_tarde" || (datos.cumplimiento === null && datos.estado === "vencido"));

const error = (codigo: string, estado: number, titulo: string, detalle: string) =>
  new ErrorDeDominio({ codigo, titulo, estado, detalle });

/** Contrato 19.5.1: se comunica el pasivo clasificado como preexistente no conocido, una sola vez. */
export function exigirComunicable(datos: { clasificacion: string | null; comunicado: boolean }): void {
  if (datos.clasificacion !== "preexistente_no_conocido") {
    throw error(
      "pasivo-no-preexistente",
      409,
      "El pasivo no es preexistente no conocido",
      "Solo el pasivo clasificado como preexistente no conocido se comunica a la AC (contrato 19.5.1)",
    );
  }
  if (datos.comunicado) {
    throw error("pasivo-ya-comunicado", 409, "El pasivo ya se comunicó a la AC", "La comunicación sale una vez");
  }
}

/** Contrato 19.6.8: la respuesta sale una vez y lleva al menos un documento vinculado al pedido. */
export function exigirRespondible(datos: { respondido: boolean; cantidadDeDocumentos: number }): void {
  if (datos.respondido) {
    throw error("pedido-ya-respondido", 409, "El pedido ya se respondió", "La respuesta a la AC sale una vez");
  }
  if (datos.cantidadDeDocumentos === 0) {
    throw new ErrorDeDominio({
      codigo: "respuesta-sin-documentos",
      titulo: "La respuesta no tiene documentos",
      estado: 422,
      detalle: "Vinculá al pedido los documentos de la respuesta antes de enviarla",
      errores: [{ campo: "documentos", mensaje: "Al menos un documento vinculado al pedido" }],
    });
  }
}
