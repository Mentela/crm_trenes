// Los dos controles de la conciliación de fotos antes de escribir (T1-393; REQ-BIE-005; contrato 6.1.5 y 6.3.5; ADR
// 0002): `fallida` es un estado final, así que una corrida con el almacén equivocado (otro bucket que la API, sin
// retención COMPLIANCE, o con más días de retención) marcaría como perdidas hasta un lote por hora de fotos que sí se
// subieron.
//   1. `comprobarElAlmacen`: la foto `guardada` más reciente tiene que estar en el almacén de este proceso.
//   2. `mirarElLote`: se consultan todas las pendientes de la corrida, sin escribir nada; si la mayoría falta o no está
//      retenida (`esFallaSistemica`), no se marca ninguna.
// Los errores de este archivo los guarda pg-boss (`pgboss.job.output`): llevan el motivo, el id de la foto y cuentas,
// nunca el error crudo del almacén (su mensaje va al log).
import type { ArchivoConsultado } from "@crm/archivos";
import { esFallaSistemica } from "../dominio/fallaSistemica.ts";
import { retencionSuficiente } from "../dominio/retencionDeLaFoto.ts";
import type { Db } from "./comun.ts";
import type { AlmacenDeLaConciliacionDeFotos, LogDeLaConciliacion } from "./conciliacionDeFotos.ts";

/** El código del error: el SQLSTATE de PostgreSQL, el de Node (`ECONNRESET`) o el de un `ErrorDeDominio`. */
export const codigoDelError = (error: unknown): string | null => {
  const codigo = typeof error === "object" && error !== null ? (error as { code?: unknown; codigo?: unknown }) : {};
  if (typeof codigo.code === "string") return codigo.code;
  if (typeof codigo.codigo === "string") return codigo.codigo;
  return null;
};

/** El código de un error del almacén o, si no tiene, su nombre (`AccessDenied`). */
export const codigoDelErrorDelAlmacen = (error: unknown): string | null =>
  codigoDelError(error) ?? (error instanceof Error ? error.name : null);

/** El detalle de un error del almacén para el log (el mensaje de S3 no trae datos de la fila). */
export const detalleDelError = (error: unknown) =>
  error instanceof Error ? { nombre: error.name, mensaje: error.message } : String(error);

/** Lo que se encontró de la retención de una versión, con la mínima exigida (fechas ISO, para la auditoría y el log). */
export type RetencionDelHallazgo = {
  modo: "COMPLIANCE" | "GOVERNANCE" | null;
  bloqueadoHasta: string | null;
  modificadoEn: string;
  minimaExigida: string;
};

/**
 * La retención de una versión que no alcanza la mínima del almacén de este proceso, con la tolerancia de
 * `retencionSuficiente` (T1-285); `null` si alcanza. La mínima se cuenta desde el `LastModified` de S3.
 */
export function retencionInsuficiente(
  almacen: Pick<AlmacenDeLaConciliacionDeFotos, "retencionMinimaDesde">,
  consultado: ArchivoConsultado,
): RetencionDelHallazgo | null {
  const minimaExigida = almacen.retencionMinimaDesde(consultado.modificadoEn);
  if (retencionSuficiente(consultado, minimaExigida)) return null;
  return {
    modo: consultado.modoBloqueo,
    bloqueadoHasta: consultado.bloqueadoHasta?.toISOString() ?? null,
    modificadoEn: consultado.modificadoEn.toISOString(),
    minimaExigida: minimaExigida.toISOString(),
  };
}

/** Por qué la foto `guardada` de la comprobación previa no confirma el almacén. */
export type MotivoSinComprobar = "archivo-ausente" | "otra-version" | "sin-retencion-compliance" | "error-del-almacen";

/** La foto `guardada` de la comprobación previa no está bien en el almacén de este proceso: no se marca ninguna. */
export class AlmacenSinComprobar extends Error {
  override name = "AlmacenSinComprobar";
  constructor(
    readonly motivo: MotivoSinComprobar,
    readonly fotoId: string,
    /** El código o el nombre del error del almacén, si lo hubo. */
    readonly codigo: string | null = null,
  ) {
    super(
      `La foto guardada ${fotoId} no se pudo comprobar en el almacén (${codigo ? `${motivo}: ${codigo}` : motivo}): la corrida no marcó ninguna foto`,
    );
  }
}

/** La mayoría de las fotos de la corrida falta o no está retenida: no se marcó ninguna (`esFallaSistemica`). */
export class FallaSistemicaDelAlmacen extends Error {
  override name = "FallaSistemicaDelAlmacen";
  constructor(
    readonly ausentes: number,
    readonly sinRetencion: number,
    /** Por cuántas fotos respondió el almacén (las que dieron error no cuentan). */
    readonly respondidas: number,
  ) {
    super(
      `De ${respondidas} foto(s), ${ausentes} no están en el almacén y ${sinRetencion} no tienen la retención COMPLIANCE exigida: la corrida no marcó ninguna`,
    );
  }
}

/** Al log de error (o a `warn`, si el log no lo tiene). */
export function alLogDeError(log: LogDeLaConciliacion | undefined, objeto: object, mensaje: string) {
  if (log?.error) log.error(objeto, mensaje);
  else log?.warn(objeto, mensaje);
}

/**
 * Comprueba que el almacén de este proceso es el de las fotos: la `guardada` con el último intento más reciente tiene
 * que estar en su clave, con la versión registrada y retenida en COMPLIANCE hasta la mínima de este almacén. Va en toda
 * corrida, aunque no haya pendientes: una configuración equivocada se ve antes de que haya una foto que marcar. Una
 * sola foto y no varias: si le falta el archivo, es una evidencia perdida y alguien tiene que mirarla.
 *
 * `false` si no hay ninguna `guardada` con archivo (las de antes de T1-135 eran solo metadatos). Si la foto no confirma
 * el almacén, o el almacén da error, lo deja en el log y lanza `AlmacenSinComprobar`.
 */
export async function comprobarElAlmacen({
  db,
  almacen,
  log,
}: {
  db: Db;
  almacen: AlmacenDeLaConciliacionDeFotos;
  log?: LogDeLaConciliacion;
}): Promise<boolean> {
  const guardada = await db
    .selectFrom("bienes.fotos_de_observacion")
    .select(["id", "archivo_clave", "archivo_version"])
    .where("estado", "=", "guardada")
    .where("archivo_version", "is not", null)
    .orderBy("intentada_en", "desc")
    .orderBy("id", "desc")
    .limit(1)
    .executeTakeFirst();
  if (!guardada) return false;
  const clave = String(guardada.archivo_clave);
  const falla = (motivo: MotivoSinComprobar, detalle: object, codigo: string | null = null) => {
    alLogDeError(
      log,
      { motivo, fotoId: guardada.id, clave, ...detalle },
      "La foto guardada más reciente no se pudo comprobar en el almacén: la corrida no marca ninguna foto. Revisá que las ARCHIVOS_* del worker sean las de la API",
    );
    return new AlmacenSinComprobar(motivo, guardada.id, codigo);
  };
  let consultado: ArchivoConsultado | null;
  try {
    consultado = await almacen.consultar(clave);
  } catch (error) {
    const codigo = codigoDelErrorDelAlmacen(error);
    throw falla("error-del-almacen", { codigo, error: detalleDelError(error) }, codigo);
  }
  if (consultado === null) throw falla("archivo-ausente", {});
  if (consultado.version !== guardada.archivo_version) {
    throw falla("otra-version", { registrada: guardada.archivo_version, encontrada: consultado.version });
  }
  const retencion = retencionInsuficiente(almacen, consultado);
  if (retencion) throw falla("sin-retencion-compliance", { retencion });
  return true;
}

/**
 * Consulta las `claves` del lote sin escribir nada y sin ninguna fila ni candado tomados. Devuelve los ids de las
 * sospechosas (ausentes o sin retención COMPLIANCE), las únicas que la corrida puede marcar por esos motivos, o `null`
 * si se abortó a mitad de camino (con el lote a medias no se sabe si la falla es sistémica). Lanza
 * `FallaSistemicaDelAlmacen` si son la mayoría.
 *
 * Solo `consultar`: la huella recalculada (`leer`, que baja el archivo) no hace falta para esto y se mira al conciliar
 * cada foto. Un error al consultar una no cuenta: al conciliarla vuelve a salir y ahí va al log.
 */
export async function mirarElLote(
  { almacen, log, senal }: { almacen: AlmacenDeLaConciliacionDeFotos; log?: LogDeLaConciliacion; senal?: AbortSignal },
  fotos: readonly { id: string; clave: string }[],
): Promise<ReadonlySet<string> | null> {
  const ausentes = new Set<string>();
  const sinRetencion = new Set<string>();
  let respondidas = 0;
  for (const { id, clave } of fotos) {
    if (senal?.aborted) return null;
    try {
      const consultado = await almacen.consultar(clave);
      if (consultado === null) ausentes.add(id);
      else if (retencionInsuficiente(almacen, consultado)) sinRetencion.add(id);
      respondidas++;
    } catch {
      // Sin respuesta: ver arriba.
    }
  }
  if (senal?.aborted) return null;
  const sospechosas = new Set([...ausentes, ...sinRetencion]);
  if (esFallaSistemica({ sospechosas: sospechosas.size, respondidas })) {
    const cuentas = { ausentes: ausentes.size, sinRetencion: sinRetencion.size, respondidas };
    alLogDeError(
      log,
      cuentas,
      "La mayoría de las fotos de la corrida no está en el almacén o no tiene retención COMPLIANCE: no se marca ninguna",
    );
    throw new FallaSistemicaDelAlmacen(ausentes.size, sinRetencion.size, respondidas);
  }
  return sospechosas;
}
