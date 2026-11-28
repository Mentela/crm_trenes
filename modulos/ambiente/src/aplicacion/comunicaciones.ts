// Lo común de los envíos a la AC con hora y constancia (T1-79): validar el envío, subir las fotos de la comunicación
// del pasivo preexistente no conocido y leer las comunicaciones y las respuestas a los pedidos. Los casos de uso están
// con cada registro: `comunicarPasivoALaAc` en pasivosDetectados.ts (REQ-AMB-007) y `responderPedido` en pedidos.ts
// (REQ-AMB-017).

import type { Almacen } from "@crm/archivos";
import type { ErrorDeCampo } from "../dominio/captura.ts";
import {
  type Cumplimiento,
  cumplimientoDelEnvio,
  type DatosDeEnvio,
  erroresDeEnvio,
  MAXIMO_DE_FOTOS,
  TIPOS_DE_FOTO,
} from "../dominio/comunicaciones.ts";
import { exigirSinFaltas } from "../dominio/documentos.ts";
import type { ClaseDeDocumentoDePedido } from "../dominio/pedidos.ts";
import type { MedioDePresentacion } from "../dominio/presentaciones.ts";
import { type Db, type Documento, type DocumentoNuevo, subirDocumento, type Trx } from "./comun.ts";

/** Lo que llega para enviar: el texto, la hora, el medio y la constancia, con la versión del registro que se vio. */
export type PedidoDeEnvio = DatosDeEnvio & { version: number };

/** La constancia de un envío a la AC, como se lee. */
type ConstanciaLeida = {
  id: string;
  texto: string;
  /** SHA-256 del texto enviado. */
  textoHuella: string;
  /** SHA-256 del conjunto enviado. */
  huella: string;
  /** ISO 8601: cuándo salió hacia la AC. */
  enviadaEn: string;
  medio: MedioDePresentacion;
  referencia: string;
  cumplimiento: Cumplimiento;
  registradaPor: string;
  registradaEn: string;
};

/** La comunicación a la AC de un pasivo preexistente no conocido (REQ-AMB-007), con sus fotos. */
export type ComunicacionALaAc = ConstanciaLeida & {
  fotos: Documento[];
  /** ISO 8601: el vencimiento del aviso a la hora del envío. */
  avisoVenceEn: string;
};

/** Un documento que salió con la respuesta: el vinculado al pedido, con su huella. */
export type DocumentoEnviado = { documentoId: string; clase: ClaseDeDocumentoDePedido; huella: string };

/** La respuesta a un pedido de información de la AC (REQ-AMB-017). */
export type RespuestaALaAc = ConstanciaLeida & {
  documentos: DocumentoEnviado[];
  /** ISO 8601: el vencimiento del plazo a la hora del envío. */
  venceEn: string;
};

/** Una foto de la comunicación tal como llega: JPEG o PNG. */
export type FotoDeComunicacion = DocumentoNuevo;

const iso = (instante: Date | string) => new Date(instante).toISOString();

/** Normaliza el envío y devuelve sus faltas en un 422 `envio-invalido`, junto con las de las fotos si las hay. */
export function validarEnvio(
  pedido: PedidoDeEnvio,
  contexto: { ahora: Date; desde: Date },
  fotos: readonly FotoDeComunicacion[] = [],
): DatosDeEnvio {
  const datos = {
    texto: pedido.texto.trim(),
    enviadaEn: pedido.enviadaEn,
    medio: pedido.medio,
    referencia: pedido.referencia.trim(),
  };
  const errores: ErrorDeCampo[] = erroresDeEnvio(datos, contexto);
  if (fotos.length > MAXIMO_DE_FOTOS) errores.push({ campo: "fotos", mensaje: `Hasta ${MAXIMO_DE_FOTOS} fotos` });
  fotos.forEach((foto, i) => {
    if (!(TIPOS_DE_FOTO as readonly string[]).includes(foto.tipo)) {
      errores.push({ campo: `fotos[${i}].tipo`, mensaje: `Uno de: ${TIPOS_DE_FOTO.join(", ")}` });
    }
  });
  exigirSinFaltas(errores, "envio-invalido", "El envío a la AC no es válido");
  return datos;
}

/** Sube las fotos de la comunicación antes de abrir la transacción, con huella y bloqueo en modo compliance. */
export async function subirFotosDeComunicacion(
  almacen: Almacen,
  comunicacionId: string,
  fotos: readonly FotoDeComunicacion[],
): Promise<Documento[]> {
  const subidas: Documento[] = [];
  for (const [i, foto] of fotos.entries()) {
    subidas.push(await subirDocumento(almacen, `comunicaciones/${comunicacionId}/${i + 1}`, foto));
  }
  return subidas;
}

const constanciaDe = (fila: {
  id: string;
  texto: string;
  texto_huella: string;
  huella: string;
  enviada_en: Date | string;
  medio: string;
  referencia: string;
  a_tiempo: boolean;
  registrada_por: string;
  registrada_en: Date | string;
}): ConstanciaLeida => ({
  id: fila.id,
  texto: fila.texto,
  textoHuella: fila.texto_huella,
  huella: fila.huella,
  enviadaEn: iso(fila.enviada_en),
  medio: fila.medio as MedioDePresentacion,
  referencia: fila.referencia,
  cumplimiento: fila.a_tiempo ? "cumplido" : "cumplido_tarde",
  registradaPor: fila.registrada_por,
  registradaEn: iso(fila.registrada_en),
});

/** Las comunicaciones de unos pasivos detectados, por id del pasivo. */
export async function comunicacionesDe(
  db: Db | Trx,
  pasivos: readonly string[],
): Promise<Map<string, ComunicacionALaAc>> {
  const resultado = new Map<string, ComunicacionALaAc>();
  if (pasivos.length === 0) return resultado;
  const filas = await db
    .selectFrom("ambiente.comunicaciones_pasivo")
    .selectAll()
    .where("pasivo_detectado_id", "in", [...pasivos])
    .execute();
  for (const fila of filas) {
    resultado.set(fila.pasivo_detectado_id, {
      ...constanciaDe(fila),
      fotos: fila.fotos as Documento[],
      avisoVenceEn: iso(fila.aviso_vence_en),
    });
  }
  return resultado;
}

/** Las respuestas de unos pedidos, por id del pedido. */
export async function respuestasDe(db: Db | Trx, pedidos: readonly string[]): Promise<Map<string, RespuestaALaAc>> {
  const resultado = new Map<string, RespuestaALaAc>();
  if (pedidos.length === 0) return resultado;
  const filas = await db
    .selectFrom("ambiente.respuestas_pedido_informacion")
    .selectAll()
    .where("pedido_id", "in", [...pedidos])
    .execute();
  for (const fila of filas) {
    resultado.set(fila.pedido_id, {
      ...constanciaDe(fila),
      documentos: fila.documentos as DocumentoEnviado[],
      venceEn: iso(fila.vence_en),
    });
  }
  return resultado;
}

/** Si el envío salió dentro del plazo, para la columna `a_tiempo`. */
export const salioATiempo = (enviadaEn: string, venceEn: Date) =>
  cumplimientoDelEnvio(new Date(enviadaEn), venceEn) === "cumplido";
