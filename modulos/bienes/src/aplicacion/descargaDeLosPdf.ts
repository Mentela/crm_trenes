// La descarga de cada PDF del inventario inicial y del reclamo (T1-381; REQ-BIE-006 y REQ-BIE-007; contrato 5.4.2 y
// 9.6.7): el acta firmada, el acta de constatación y las constancias de envío. Las lecturas no dicen dónde está guardado
// ninguno (Ley 25.326, art. 9); el documento lo entrega la API, con la sesión de siempre, y nadie necesita llegar al
// almacén.
//
// El orden importa: (1) el alcance, sobre el registro que nombra el documento (contrato 7.2.10.2): el inventario por
// empresa y línea, el reclamo además por ramal; (2) el rol, según el documento; (3) se lee la versión registrada; (4) se
// compara con la huella de la fila; (5) se audita, y recién ahí se devuelve. Si algo falla, no sale ni un byte.
// Un documento que no es de ese registro da 404, como uno que no existe.
import { auditar } from "@crm/auditoria";
import { enTransaccion } from "@crm/db";
import { exigir, rolesDelConcesionarioValidos, tieneRol, type Usuario } from "@crm/identidad";
import { ErrorDeDominio, noEncontrado, prohibido } from "@crm/nucleo";
import type { TablasDeBienes } from "../db/esquema.ts";
import {
  pruebasDelInventario,
  recursoDeInventario,
  recursoDelInventario,
  TIPO_DEL_INVENTARIO,
} from "./actaDelInventario.ts";
import { actorDe, type DependenciasDeBienes } from "./bienes.ts";
import { detalleDelError } from "./errorDelAlmacen.ts";
import { type ArchivoGuardadoDelActa, almacenDeLasActas } from "./evidencias.ts";
import type { LogDeLaVerificacion } from "./historialDeLosPdfDelActa.ts";
import { leerReclamo, recursoDeReclamo } from "./reclamos.ts";

export type PdfParaDescargar = {
  /** Fijo por tipo de documento: no lleva datos de personas ni el id. */
  nombre: string;
  contenido: Uint8Array;
};

type TipoDeDocumento = "acta" | "constatacion" | "constancia-de-envio";

const NOMBRES: Readonly<Record<TipoDeDocumento, string>> = {
  acta: "acta-del-inventario-inicial.pdf",
  constatacion: "acta-de-constatacion.pdf",
  "constancia-de-envio": "constancia-de-envio.pdf",
};

type DocumentoConPdf = {
  /** El recurso de la auditoría: el inventario o el reclamo. */
  recurso: string;
  documento: TipoDeDocumento;
  documentoId: string;
  archivo: ArchivoGuardadoDelActa;
};

const esDelConcesionario = (usuario: Usuario, empresaDelRegistro: string) =>
  tieneRol(usuario, "concesionario") && rolesDelConcesionarioValidos(usuario) && usuario.empresa === empresaDelRegistro;

/**
 * Las actas las bajan el concesionario de la empresa del registro y la CNRT. Nombran a quienes firmaron y pueden mostrar su
 * documento, que T1-499 reservó: la CNRT lo ve porque es la prueba firmada, no se puede tapar sin cambiar su huella y la
 * necesita para controlar (contrato 5.4.2 y 9.6.7); la cesión a un organismo en ejercicio de sus funciones no pide
 * consentimiento (Ley 25.326, art. 11 inc. 3 b, con el 5 inc. 2 b). El operador y el subcontratista leen el registro y no
 * bajan el PDF, tampoco si suman otro rol (contrato 7.2.10.2).
 */
function exigirQueBajeLasActas(usuario: Usuario, empresaDelRegistro: string): void {
  if (esDelConcesionario(usuario, empresaDelRegistro)) return;
  if (tieneRol(usuario, "cnrt") && !tieneRol(usuario, "operador") && !tieneRol(usuario, "subcontratista")) return;
  throw prohibido("El PDF nombra a quienes firmaron: lo bajan solo el concesionario y la CNRT (Ley 25.326)");
}

/**
 * Las constancias de envío pueden nombrar a personas de cualquiera de los destinatarios: las baja solo el concesionario de
 * la empresa, como en sucesos (Ley 25.326, arts. 4 y 9). La CNRT ve en la lectura que la comunicación existe, con su fecha
 * y su huella.
 */
function exigirQueBajeLasConstancias(usuario: Usuario, empresaDelRegistro: string): void {
  if (esDelConcesionario(usuario, empresaDelRegistro)) return;
  throw prohibido("La constancia de envío puede nombrar a personas: la baja solo el concesionario (Ley 25.326)");
}

/** El rol se mira antes que qué documentos hay: el 403 no dice si están cargados. */
const exigirQueBaje = (usuario: Usuario, empresaDelRegistro: string, comunicacionId: string | undefined) =>
  comunicacionId === undefined
    ? exigirQueBajeLasActas(usuario, empresaDelRegistro)
    : exigirQueBajeLasConstancias(usuario, empresaDelRegistro);

/** El PDF del acta firmada del inventario inicial o, con `comunicacionId`, el de la constancia de esa comunicación. */
export async function pdfDelInventario(
  deps: DependenciasDeBienes,
  usuario: Usuario,
  inventarioId: string,
  comunicacionId?: string,
  log?: LogDeLaVerificacion,
): Promise<PdfParaDescargar> {
  const inventario = await deps.db
    .selectFrom("bienes.inventarios_iniciales")
    .select(["id", "empresa_id as empresaId", "linea"])
    .where("id", "=", inventarioId)
    .executeTakeFirst();
  if (!inventario) throw noEncontrado(TIPO_DEL_INVENTARIO, inventarioId);
  exigir(usuario, "leer", recursoDelInventario(inventario));
  exigirQueBaje(usuario, inventario.empresaId, comunicacionId);
  const { acta, comunicaciones } = await pruebasDelInventario(deps.db, inventarioId);
  const recurso = recursoDeInventario(inventarioId);
  if (comunicacionId !== undefined) {
    return entregarAuditado(deps, usuario, laConstancia(recurso, comunicaciones, comunicacionId), log);
  }
  if (!acta) throw noEncontrado("ActaDelInventarioInicial", inventarioId);
  const { id: documentoId, archivo } = acta;
  return entregarAuditado(deps, usuario, { recurso, documento: "acta", documentoId, archivo }, log);
}

/** El PDF del acta de constatación del reclamo o, con `comunicacionId`, el de la constancia de esa comunicación. */
export async function pdfDelReclamo(
  deps: DependenciasDeBienes,
  usuario: Usuario,
  reclamoId: string,
  comunicacionId?: string,
  log?: LogDeLaVerificacion,
): Promise<PdfParaDescargar> {
  const { constatacion, empresaId } = await leerReclamo(deps, usuario, reclamoId);
  exigirQueBaje(usuario, empresaId, comunicacionId);
  const recurso = recursoDeReclamo(reclamoId);
  if (comunicacionId !== undefined) {
    const comunicaciones = constatacion?.comunicaciones ?? [];
    return entregarAuditado(deps, usuario, laConstancia(recurso, comunicaciones, comunicacionId), log);
  }
  if (!constatacion) throw noEncontrado("ActaDeConstatacion", reclamoId);
  const { id: documentoId, archivo } = constatacion;
  return entregarAuditado(deps, usuario, { recurso, documento: "constatacion", documentoId, archivo }, log);
}

function laConstancia(
  recurso: string,
  comunicaciones: readonly { id: string; constanciaDeEnvio: ArchivoGuardadoDelActa }[],
  id: string,
): DocumentoConPdf {
  const comunicacion = comunicaciones.find((c) => c.id === id);
  if (!comunicacion) throw noEncontrado("ComunicacionDeLaHuella", id);
  const { constanciaDeEnvio: archivo } = comunicacion;
  return { recurso, documento: "constancia-de-envio", documentoId: id, archivo };
}

/**
 * Lee la versión registrada, la compara con la huella de la fila y audita la entrega antes de devolverla: quién, qué
 * documento y su huella (contrato 5.4.2; Ley 25.326, art. 9). Dice que lo entregó la API: que el usuario lo recibió no se
 * puede saber. Si la auditoría falla, el error sale y el PDF no.
 */
async function entregarAuditado(
  deps: DependenciasDeBienes,
  usuario: Usuario,
  documento: DocumentoConPdf,
  log: LogDeLaVerificacion | undefined,
): Promise<PdfParaDescargar> {
  const { recurso, documento: tipo, documentoId, archivo } = documento;
  const contenido = await contenidoRegistrado(deps, documento, log);
  await enTransaccion(deps.db, (trx) =>
    auditar<TablasDeBienes>(trx, {
      actor: actorDe(usuario),
      accion: "descargar-pdf",
      recurso,
      despues: { documento: tipo, documentoId, huella: archivo.huella, entrega: "entregado por la API" },
    }),
  );
  return { nombre: NOMBRES[tipo], contenido };
}

/**
 * Los bytes de la versión registrada, si son los de la fila. `leer` comprueba el contenido contra el metadato del
 * almacén, que se escribe con el archivo; acá se compara además con la huella de la fila. Los errores no dicen la clave,
 * la versión ni el bucket, tampoco en el log: los mensajes de `@crm/archivos` y del cliente S3 los nombran y no se copian.
 */
async function contenidoRegistrado(
  deps: DependenciasDeBienes,
  { recurso, documento, documentoId, archivo }: DocumentoConPdf,
  log: LogDeLaVerificacion | undefined,
): Promise<Uint8Array> {
  const { clave, version, huella } = archivo;
  const almacen = almacenDeLasActas(deps);
  const leido = await almacen.leer({ clave, version }).catch((error: unknown) => {
    const falla = detalleDelError(error);
    log?.error({ recurso, documento, documentoId, falla }, "No se pudo leer un PDF registrado: no se entregó");
    // `leer` da el mismo 404 si falta el archivo, su versión o el bucket: no prueba que alguien lo haya cambiado.
    if (error instanceof ErrorDeDominio && error.codigo === "no-encontrado") {
      throw new ErrorDeDominio({
        codigo: "pdf-no-encontrado",
        titulo: "No se encontró el PDF registrado",
        estado: 502,
        detalle: "El almacén no lo tiene o está mal configurado: avisale a quien administra el sistema",
      });
    }
    // Los otros de `@crm/archivos` hablan del archivo o de la fila (otra huella, clave de otro almacén).
    if (error instanceof ErrorDeDominio) throw noCoincide("El almacén no tiene el archivo que dice el registro");
    throw new ErrorDeDominio({
      codigo: "pdf-no-disponible",
      titulo: "No se pudo leer el PDF",
      estado: 502,
      detalle: "El almacén no respondió: volvé a intentarlo",
    });
  });
  if (leido.huella === huella) return leido.contenido;
  log?.error(
    { recurso, documento, documentoId },
    "La huella de un PDF no es la de su fila: posible alteración del almacén o de la fila. No se entregó",
  );
  throw noCoincide("El almacén tiene otro archivo, con otra huella que la registrada");
}

const noCoincide = (detalle: string) =>
  new ErrorDeDominio({
    codigo: "pdf-no-coincide",
    titulo: "El PDF guardado no es el registrado",
    estado: 502,
    detalle,
  });
