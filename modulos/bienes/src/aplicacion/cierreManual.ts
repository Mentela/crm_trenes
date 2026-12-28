// Lo que comparten el cierre manual de las fotos perdidas (T1-398, `cierreDeFotos.ts`) y el de los PDF del acta (T1-534,
// `cierreDePdf.ts`): el 503 si el almacén no se pudo comprobar y la espera de los candados.
import { sql } from "@crm/db";
import { ErrorDeDominio } from "@crm/nucleo";
import type { DependenciasDeBienes } from "./bienes.ts";
import type { Trx } from "./comun.ts";
import { esCandadoVencido, esperaDelCandado } from "./reclamos.ts";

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
