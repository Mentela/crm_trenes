// El enlace de descarga de cada PDF del inventario inicial y del reclamo (T1-381; REQ-BIE-006 y REQ-BIE-007; contrato
// 5.4.2 y 9.6.7): el acta firmada, el acta de constatación y las constancias de envío. Las lecturas no dicen dónde está
// guardado ninguno (Ley 25.326, art. 9): el concesionario y la CNRT piden el enlace del documento.
//
// Se autoriza primero sobre el registro que nombra el documento (contrato 7.2.10.2): el inventario por empresa y línea, el
// reclamo además por ramal. Después, por el rol (`exigirQueBajeLosPdf`): leer el registro no alcanza para bajar sus PDF.
// Un documento que no es de ese registro da 404, como uno que no existe.
import { auditar } from "@crm/auditoria";
import { enTransaccion } from "@crm/db";
import { exigir, tieneRol, type Usuario } from "@crm/identidad";
import { ErrorDeDominio, noEncontrado, prohibido } from "@crm/nucleo";
import type { TablasDeBienes } from "../db/esquema.ts";
import {
  pruebasDelInventario,
  recursoDeInventario,
  recursoDelInventario,
  TIPO_DEL_INVENTARIO,
} from "./actaDelInventario.ts";
import { actorDe, ahoraDe, type DependenciasDeBienes } from "./bienes.ts";
import { ErrorDelAlmacen } from "./errorDelAlmacen.ts";
import { type ArchivoGuardadoDelActa, almacenDeLasActas } from "./evidencias.ts";
import { leerReclamo, recursoDeReclamo } from "./reclamos.ts";

/** Cuánto vale el enlace: 5 minutos, como los demás del sistema. */
export const SEGUNDOS_DEL_ENLACE = 300;

export type EnlaceDelPdf = { url: string; expiraEnSegundos: number };

type DocumentoConPdf = {
  /** El recurso de la auditoría: el inventario o el reclamo. */
  recurso: string;
  documento: "acta" | "constatacion" | "constancia-de-envio";
  documentoId: string;
  archivo: ArchivoGuardadoDelActa;
};

/**
 * Los PDF nombran a quienes firmaron y pueden mostrar su documento, que T1-499 reservó (Ley 25.326, arts. 4 y 9): los bajan
 * solo el concesionario dueño del registro, como el Acta de TdP en la red, y la CNRT (plan/decisiones.md, 2026-12-22;
 * contrato 5.4.2). El operador y el subcontratista leen el registro y no bajan el PDF, tampoco si suman otro rol
 * (contrato 7.2.10.2). Va antes de mirar qué documentos hay: el 403 no dice si están cargados.
 */
function exigirQueBajeLosPdf(usuario: Usuario, empresaDelRegistro: string): void {
  const esDelConcesionario = tieneRol(usuario, "concesionario") && usuario.empresa === empresaDelRegistro;
  const tieneOtroRol = tieneRol(usuario, "operador") || tieneRol(usuario, "subcontratista");
  if ((esDelConcesionario || tieneRol(usuario, "cnrt")) && !tieneOtroRol) return;
  throw prohibido("Los PDF nombran a quienes firmaron: los bajan solo el concesionario y la CNRT");
}

/** El PDF del acta firmada del inventario inicial o, con `comunicacionId`, el de la constancia de esa comunicación. */
export async function enlaceAlPdfDelInventario(
  deps: DependenciasDeBienes,
  usuario: Usuario,
  inventarioId: string,
  comunicacionId?: string,
): Promise<EnlaceDelPdf> {
  const inventario = await deps.db
    .selectFrom("bienes.inventarios_iniciales")
    .select(["id", "empresa_id as empresaId", "linea"])
    .where("id", "=", inventarioId)
    .executeTakeFirst();
  if (!inventario) throw noEncontrado(TIPO_DEL_INVENTARIO, inventarioId);
  exigir(usuario, "leer", recursoDelInventario(inventario));
  exigirQueBajeLosPdf(usuario, inventario.empresaId);
  const { acta, comunicaciones } = await pruebasDelInventario(deps.db, inventarioId);
  const recurso = recursoDeInventario(inventarioId);
  if (comunicacionId !== undefined) return enlaceALaConstancia(deps, usuario, recurso, comunicaciones, comunicacionId);
  if (!acta) throw noEncontrado("ActaDelInventarioInicial", inventarioId);
  return enlaceAuditado(deps, usuario, { recurso, documento: "acta", documentoId: acta.id, archivo: acta.archivo });
}

/** El PDF del acta de constatación del reclamo o, con `comunicacionId`, el de la constancia de esa comunicación. */
export async function enlaceAlPdfDelReclamo(
  deps: DependenciasDeBienes,
  usuario: Usuario,
  reclamoId: string,
  comunicacionId?: string,
): Promise<EnlaceDelPdf> {
  const { constatacion, empresaId } = await leerReclamo(deps, usuario, reclamoId);
  exigirQueBajeLosPdf(usuario, empresaId);
  const recurso = recursoDeReclamo(reclamoId);
  if (comunicacionId !== undefined) {
    return enlaceALaConstancia(deps, usuario, recurso, constatacion?.comunicaciones ?? [], comunicacionId);
  }
  if (!constatacion) throw noEncontrado("ActaDeConstatacion", reclamoId);
  const { id: documentoId, archivo } = constatacion;
  return enlaceAuditado(deps, usuario, { recurso, documento: "constatacion", documentoId, archivo });
}

function enlaceALaConstancia(
  deps: DependenciasDeBienes,
  usuario: Usuario,
  recurso: string,
  comunicaciones: readonly { id: string; constanciaDeEnvio: ArchivoGuardadoDelActa }[],
  id: string,
): Promise<EnlaceDelPdf> {
  const comunicacion = comunicaciones.find((c) => c.id === id);
  if (!comunicacion) throw noEncontrado("ComunicacionDeLaHuella", id);
  const { constanciaDeEnvio: archivo } = comunicacion;
  return enlaceAuditado(deps, usuario, { recurso, documento: "constancia-de-envio", documentoId: id, archivo });
}

/**
 * Firma el enlace a la versión registrada y audita el pedido antes de entregarlo: quién, qué documento y hasta cuándo
 * vale, nunca la URL, que abre el PDF a quien la tenga. Si la auditoría falla, no se entrega (contrato 5.4.2).
 */
async function enlaceAuditado(
  deps: DependenciasDeBienes,
  usuario: Usuario,
  { recurso, documento, documentoId, archivo }: DocumentoConPdf,
): Promise<EnlaceDelPdf> {
  const { clave, version } = archivo;
  const almacen = almacenDeLasActas(deps);
  let url: string;
  try {
    url = await almacen.urlFirmada({ clave, version, expiraEnSegundos: SEGUNDOS_DEL_ENLACE });
  } catch (causa) {
    // Una clave o una versión reescritas en la fila: el mensaje de `@crm/archivos` nombra la clave y no sale.
    const error = new ErrorDeDominio({
      codigo: "enlace-no-disponible",
      titulo: "No se pudo armar el enlace al PDF",
      estado: 502,
      detalle: "El almacén no aceptó lo que guarda el registro: verificá el inventario o el reclamo",
    });
    error.cause = new ErrorDelAlmacen(causa, clave);
    throw error;
  }
  const urlVenceEn = new Date(ahoraDe(deps).getTime() + SEGUNDOS_DEL_ENLACE * 1000).toISOString();
  await enTransaccion(deps.db, (trx) =>
    auditar<TablasDeBienes>(trx, {
      actor: actorDe(usuario),
      accion: "pedir-enlace-al-pdf",
      recurso,
      despues: { documento, documentoId, clave, version, urlVenceEn },
    }),
  );
  return { url, expiraEnSegundos: SEGUNDOS_DEL_ENLACE };
}
