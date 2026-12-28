// Partir un segmento de clase de vía en un km (T1-468; REQ-RED-009 y REQ-RED-022). Reglas puras, sin base.
//
// Partir no cambia lo que se dice de ningún km ningún día: solo pasa a haber dos segmentos donde había uno. Por eso no
// pide un acto de la AC (contrato 9.6.7: la exigida solo la cambia un acto de la AC, y acá no cambia). La clase recibida,
// si ya estaba, la conservan las dos partes con su fundamento: se cargó para todos los km del segmento y partirlo no es
// un relevamiento nuevo (técnico 26.2.6). La de la parte que es otra se corrige después, con su motivo.
import { conflicto } from "@crm/nucleo";
import { segmentoInvalido } from "./capas.ts";
import type { VersionDeSegmento, VersionNueva } from "./correccionDeCapas.ts";
import { enMetros, extremosEnMetros } from "./km.ts";

export type ParticionDeSegmento = {
  /** Las versiones que dejan de valer porque su lugar lo ocupan las partes. */
  reemplazadas: string[];
  /** Los km menores: sigue siendo el mismo segmento. */
  primera: VersionNueva[];
  /** Los km mayores: un segmento nuevo, con toda su historia. */
  segunda: VersionNueva[];
};

/**
 * Las versiones con que quedan las dos partes. Se parten todas las que tienen el km adentro, también las que ya no rigen,
 * cada una con su vigencia y en el sentido en que estaban sus km. Si el segmento tuvo otros km y una versión quedó entera
 * de un lado, va entera a esa parte. Rechaza (422) un km que no esté adentro, sin contar los bordes, de la versión que se
 * leyó y de la última.
 */
export function decidirParticion(
  versiones: readonly VersionDeSegmento[],
  { versionId, km }: { versionId: string; km: number },
): ParticionDeSegmento {
  const leida = versiones.find((v) => v.versionId === versionId);
  if (!leida) throw conflicto("Esa versión del segmento ya no vale: volvé a leerlo");
  const corte = enMetros(km);
  for (const v of [leida, versiones.at(-1) as VersionDeSegmento]) {
    const [desde, hasta] = extremosEnMetros(v);
    if (desde < corte && corte < hasta) continue;
    const mensaje = `El km ${km} no está adentro del segmento (km ${desde / 1000} a ${hasta / 1000}, sin los bordes)`;
    throw segmentoInvalido([{ campo: "km", mensaje }]);
  }

  return partirVersiones(versiones, km);
}

/**
 * Parte en un km todas las versiones de un segmento, sin mirar cuál se leyó. Alguna tiene que tener el km adentro: lo que
 * queda de ese lado sigue en el mismo segmento.
 */
export function partirVersiones(versiones: readonly VersionDeSegmento[], km: number): ParticionDeSegmento {
  const corte = enMetros(km);
  const plan: ParticionDeSegmento = { reemplazadas: [], primera: [], segunda: [] };
  for (const v of versiones) {
    const [desde, hasta] = extremosEnMetros(v);
    // Entera del lado de la primera: sigue como está, en su segmento.
    if (hasta <= corte) continue;
    plan.reemplazadas.push(v.versionId);
    if (corte <= desde) {
      plan.segunda.push({ ...v, corregida: false, campos: [], cambiaKm: false });
      continue;
    }
    const [primera, segunda] =
      v.kmDesde < v.kmHasta ? (["kmHasta", "kmDesde"] as const) : (["kmDesde", "kmHasta"] as const);
    plan.primera.push({ ...v, [primera]: km, corregida: true, campos: [primera], cambiaKm: true });
    plan.segunda.push({ ...v, [segunda]: km, corregida: true, campos: [segunda], cambiaKm: true });
  }
  return plan;
}
