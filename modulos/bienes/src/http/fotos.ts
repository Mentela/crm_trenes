// El archivo de las fotos en las rutas de las observaciones (T1-135; REQ-BIE-005): viaja en base64 dentro del JSON,
// como las evidencias de sucesos. Acá solo se decodifica y se acota el cuerpo; la validación del archivo, la huella y
// la carga al almacén son de `../aplicacion/fotos.ts`.
import type { FastifyReply } from "fastify";
import {
  AuditoriaOcupada,
  DemasiadasCargasDeFotos,
  type FotoNueva,
  type NuevaObservacion,
} from "../aplicacion/index.ts";
import { esquemaDeProblema } from "./esquemas.ts";

/** Una foto tal como llega en el cuerpo: el contenido en base64. */
export type FotoEnCuerpo = Omit<FotoNueva, "contenido"> & { contenido?: string | null };

export type ObservacionEnCuerpo = Omit<NuevaObservacion, "fotos"> & { fotos?: FotoEnCuerpo[] | null };

/** Lo que el cuerpo lleva además de los archivos: texto, dato del anexo y los datos de hasta diez fotos. */
export const MARGEN_DEL_CUERPO = 64 * 1024;

/**
 * El `bodyLimit` de las rutas que cargan fotos: base64 ocupa 4/3 de los bytes, más el margen para el resto del cuerpo.
 * El cuerpo entero admite un archivo del tamaño máximo: varias fotos de un pedido suman, juntas, hasta ese tamaño.
 */
export const limiteDelCuerpoConFotos = (tamanoMaximo: number) => Math.ceil(tamanoMaximo / 3) * 4 + MARGEN_DEL_CUERPO;

const BASE64 = /^[A-Za-z0-9+/]*={0,2}$/;

/** Los bytes de un texto en base64 estricto; nulo si no vino o no es base64 (el dominio lo informa en el 422). */
export function desdeBase64(texto: string | null | undefined): Uint8Array | null {
  if (typeof texto !== "string" || texto.length === 0 || texto.length % 4 !== 0 || !BASE64.test(texto)) return null;
  return new Uint8Array(Buffer.from(texto, "base64"));
}

export const fotoDesdeElCuerpo = ({ contenido, ...foto }: FotoEnCuerpo): FotoNueva => ({
  ...foto,
  contenido: desdeBase64(contenido),
});

/** T1-167: un PDF tal como llega en el cuerpo (el acta firmada o la constancia de envío): el contenido en base64. */
export type PdfEnCuerpo = { tipo?: string | null; contenido?: string | null };

/** El pedido con el PDF de `campo` tal como llega en el cuerpo. */
export type PdfsEnCuerpo<Pedido, Campo extends keyof Pedido> = Omit<Pedido, Campo> & {
  [C in Campo]?: PdfEnCuerpo | null;
};

export const pdfDesdeElCuerpo = (pdf: PdfEnCuerpo | null | undefined) =>
  pdf ? { tipo: pdf.tipo ?? null, contenido: desdeBase64(pdf.contenido) } : null;

const problema = (description: string) => ({ description, ...esquemaDeProblema });

/** Las respuestas propias de la carga de fotos (T1-135 y T1-204). */
export const erroresDeCargaDeFotos = {
  409: problema(
    "Al sumar fotos: la misma foto (por la huella) quedó pendiente de carga con otro nombre, autor u hora de captura " +
      "(`foto-pendiente-distinta`). En el alta: la observación quedó registrada y sus fotos sin completar porque ya " +
      "no estaban pendientes o el informe inicial se cerró mientras subían (`fotos-sin-completar`, con `Location` y " +
      "la causa en el detalle).",
  ),
  413: problema("El cuerpo supera el tamaño máximo de un archivo (en base64) más el resto del pedido"),
  502: problema(
    "El almacén no guardó la foto: la carga queda pendiente para conciliar (`foto-no-subida`), o ya la tenía de un " +
      "intento anterior (`foto-pendiente-de-conciliar`). En el alta, la observación ya quedó registrada: el header " +
      "`Location` y el detalle la nombran, para sumarle las fotos ahí.",
  ),
  429: problema(
    "El usuario pasó el tope de fotos que puede cargar en la ventana, contando las de este pedido y las que reintenta " +
      "(`demasiadas-cargas-de-fotos`, T1-273): no se registró ni se subió nada. El header `Retry-After` dice en " +
      "cuántos segundos se libera la ventana.",
  ),
  503: problema("La API no tiene configurado el almacén de las fotos (`almacen-no-configurado`)"),
} as const;

/**
 * Pone el header `Retry-After` si el error dice en cuántos segundos reintentar: el límite de cargas de fotos del usuario
 * (429, T1-273) o la auditoría ocupada (503, T1-363). El problem+json lo arma después el manejador de errores.
 */
export function conReintento(reply: FastifyReply, error: unknown): void {
  if (error instanceof DemasiadasCargasDeFotos || error instanceof AuditoriaOcupada)
    reply.header("retry-after", String(error.reintentarEnSegundos));
}
