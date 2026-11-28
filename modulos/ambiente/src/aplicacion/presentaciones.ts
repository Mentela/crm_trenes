// Lo común de la presentación a la AC de la línea de base y del SGAS con fecha y constancia (REQ-AMB-003 y REQ-AMB-004;
// contrato 19.1.2, 19.4.1 y 19.6.1; anexo IV 5.5). Los casos de uso están con cada versión (`presentarVersion` en
// versiones.ts y `presentarVersionDelSgas` en sgas.ts); acá, validar el pedido, subir el acuse de recibo, guardar la
// presentación y leerla.
import { nuevoId } from "@crm/nucleo";
import type { DatosPresentacionALaAc } from "../contratos.ts";
import { exigirSinFaltas } from "../dominio/documentos.ts";
import {
  type DatosDePresentacion,
  erroresDePresentacion,
  type MedioDePresentacion,
  presentadaATiempo,
} from "../dominio/presentaciones.ts";
import {
  columnasDeDocumento,
  type Db,
  type DependenciasDeLineaDeBase,
  type Documento,
  type DocumentoNuevo,
  subirDocumento,
  type Trx,
} from "./comun.ts";

export type PedidoDePresentacion = DatosDePresentacion & {
  /** El acuse de recibo de la AC, si se adjunta (PDF o imagen). */
  documento?: DocumentoNuevo | null | undefined;
  /** Versión del registro que se vio: con una vieja, 409. */
  version: number;
};

export type PresentacionALaAc = {
  id: string;
  /** ISO 8601: cuándo se entregó a la AC. */
  presentadaEn: string;
  medio: MedioDePresentacion;
  /** La constancia de la entrega: número de nota o expediente. */
  referencia: string;
  /** Lo que se presentó: la huella del paquete congelado de la línea de base o del documento del SGAS. */
  huella: string;
  /** El acuse de recibo con su huella, si se adjuntó. */
  documento: Documento | null;
  /** Si se presentó antes de la TdP, que cierra la etapa de transición (anexo IV 5.5). */
  aTiempo: boolean;
  registradaPor: string;
  registradaEn: string;
};

export type ObjetoPresentado = "linea_de_base" | "sgas";

const columnaDe = (objeto: ObjetoPresentado) =>
  objeto === "linea_de_base" ? ("version_linea_base_id" as const) : ("version_sgas_id" as const);

/** Normaliza el pedido y devuelve sus faltas en un 422 `presentacion-invalida`. */
export function validarPresentacion(
  pedido: PedidoDePresentacion,
  contexto: { ahora: Date; desde: string | null },
): DatosDePresentacion {
  const datos = { presentadaEn: pedido.presentadaEn, medio: pedido.medio, referencia: pedido.referencia.trim() };
  exigirSinFaltas(
    erroresDePresentacion(datos, contexto),
    "presentacion-invalida",
    "La presentación a la AC no es válida",
  );
  return datos;
}

/** Sube el acuse de recibo antes de abrir la transacción (con huella y bloqueo en modo compliance), si lo hay. */
export const subirAcuse = (
  deps: DependenciasDeLineaDeBase,
  id: string,
  documento: DocumentoNuevo | null | undefined,
) => (documento ? subirDocumento(deps.almacen, `presentaciones/${id}`, documento) : Promise.resolve(null));

/** Guarda la presentación de una versión, en la transacción del caso de uso. */
export async function insertarPresentacion(
  trx: Trx,
  datos: {
    id: string;
    objeto: ObjetoPresentado;
    versionId: string;
    empresaId: string;
    linea: string | null;
    numero: number;
    huella: string;
    presentacion: DatosDePresentacion;
    documento: Documento | null;
    registradaPor: string;
    conservarHasta: string;
  },
): Promise<void> {
  await trx
    .insertInto("ambiente.presentaciones_ac")
    .values({
      id: datos.id,
      empresa_id: datos.empresaId,
      objeto: datos.objeto,
      linea: datos.linea,
      [columnaDe(datos.objeto)]: datos.versionId,
      numero: datos.numero,
      huella: datos.huella,
      presentada_en: new Date(datos.presentacion.presentadaEn),
      medio: datos.presentacion.medio,
      referencia: datos.presentacion.referencia,
      ...(datos.documento ? columnasDeDocumento(datos.documento) : {}),
      registrada_por: datos.registradaPor,
      conservar_hasta: datos.conservarHasta,
    })
    .execute();
}

/** Las presentaciones de unas versiones, por id de la versión. */
export async function presentacionesDe(
  db: Db | Trx,
  objeto: ObjetoPresentado,
  versiones: readonly string[],
  tomaDePosesion: Date,
): Promise<Map<string, PresentacionALaAc>> {
  const resultado = new Map<string, PresentacionALaAc>();
  if (versiones.length === 0) return resultado;
  const columna = columnaDe(objeto);
  const filas = await db
    .selectFrom("ambiente.presentaciones_ac")
    .selectAll()
    .where(columna, "in", [...versiones])
    .execute();
  for (const fila of filas) {
    const presentadaEn = new Date(fila.presentada_en);
    resultado.set(fila[columna] as string, {
      id: fila.id,
      presentadaEn: presentadaEn.toISOString(),
      medio: fila.medio as MedioDePresentacion,
      referencia: fila.referencia,
      huella: fila.huella,
      documento:
        fila.documento_clave === null
          ? null
          : {
              clave: fila.documento_clave,
              version: fila.documento_version as string,
              huella: fila.documento_huella as string,
              tipo: fila.documento_tipo as string,
              tamano: Number(fila.documento_tamano),
            },
      aTiempo: presentadaATiempo(presentadaEn, tomaDePosesion),
      registradaPor: fila.registrada_por,
      registradaEn: new Date(fila.registrada_en).toISOString(),
    });
  }
  return resultado;
}

/** Lo que se publica de la presentación: sin quién la registró ni el acuse, solo su huella. */
export const presentacionPublicada = (p: PresentacionALaAc): DatosPresentacionALaAc => ({
  presentacionId: p.id,
  presentadaEn: p.presentadaEn,
  medio: p.medio,
  referencia: p.referencia,
  huella: p.huella,
  aTiempo: p.aTiempo,
  documentoHuella: p.documento?.huella ?? null,
});

export const nuevoIdDePresentacion = () => nuevoId("pre");
