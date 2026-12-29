// Lo que comparten el cierre manual de las fotos perdidas (T1-398, `cierreDeFotos.ts`) y el de los PDF del acta (T1-534,
// `cierreDePdf.ts`): el 503 si el almacén no se pudo comprobar, el plazo para leer lo que hay y la espera de los candados.
import type { Almacen, AlmacenS3 } from "@crm/archivos";
import { sql } from "@crm/db";
import { ErrorDeDominio } from "@crm/nucleo";
import type { DependenciasDeBienes } from "./bienes.ts";
import type { Trx } from "./comun.ts";
import { conRetencionMinima } from "./conciliacionDeFotos.ts";
import type { AlmacenDeLaConciliacionDePdfs } from "./conciliacionDePdfsDelActa.ts";
import { esCandadoVencido, esperaDelCandado } from "./reclamos.ts";

/**
 * Plazo para leer lo que hay en el almacén y recalcular su huella al pedir o confirmar: 30 s por pedido, porque hay una
 * persona esperando la respuesta. Vencido, 503 y no se cierra nada, salvo que el archivo que se estaba leyendo haya
 * declarado más bytes que los registrados: ya se sabe que es otro (T1-565).
 */
export const PLAZO_DE_LA_LECTURA_AL_CERRAR_MS = 30_000;

/** Con lo que hace falta para mirar una clave, su retención y sus versiones (`buscarEnElAlmacen`). */
export const conHistorial = (almacen: Almacen): almacen is AlmacenDeLaConciliacionDePdfs =>
  conRetencionMinima(almacen) && typeof (almacen as Partial<AlmacenS3>).versionesDe === "function";

/** 503 `almacen-sin-comprobar`. El detalle no dice qué guardado de control falló: puede ser de otra empresa (7.2.10.2). */
export function errorDeAlmacenSinComprobar(que: string, detalle: string, causa?: unknown): ErrorDeDominio {
  const error = new ErrorDeDominio({
    codigo: "almacen-sin-comprobar",
    titulo: `No se pudo comprobar el almacén de ${que}`,
    estado: 503,
    detalle,
  });
  error.cause = causa;
  return error;
}

/**
 * Toma filas esperando a lo sumo `esperaDelCandado` (`lock_timeout` local, solo para esta toma). Si vence, el error que da
 * `ocupado`, con el de la base como causa.
 */
export async function conEsperaDelCandado(
  trx: Trx,
  deps: DependenciasDeBienes,
  tomar: () => Promise<unknown>,
  ocupado: () => ErrorDeDominio,
): Promise<void> {
  const { rows } = await sql<{ previo: string }>`select current_setting('lock_timeout') as previo`.execute(trx);
  await sql`select set_config('lock_timeout', ${`${esperaDelCandado(deps)}ms`}, true)`.execute(trx);
  try {
    await tomar();
  } catch (error) {
    if (!esCandadoVencido(error)) throw error;
    const vencido = ocupado();
    vencido.cause = error;
    throw vencido;
  }
  await sql`select set_config('lock_timeout', ${rows[0]?.previo ?? "0"}, true)`.execute(trx);
}
