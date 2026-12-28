// Partir un segmento de clase de vía en un km (T1-468; REQ-RED-009 y REQ-RED-022). Reglas puras, sin base.
//
// Partir no cambia lo que se dice de ningún km ningún día: solo pasa a haber dos segmentos donde había uno. Por eso no
// pide un acto de la AC (contrato 9.6.7: la exigida solo la cambia un acto de la AC, y acá no cambia). La clase recibida,
// si ya estaba, la conservan las dos partes con su fundamento: se cargó para todos los km del segmento y partirlo no es
// un relevamiento nuevo (técnico 26.2.6). La de la parte que es otra se corrige después, con su motivo.
import { conflicto } from "@crm/nucleo";
import { segmentoInvalido } from "./capas.ts";
import type { VersionDeSegmento, VersionNueva } from "./correccionDeCapas.ts";
import type { Progresivas } from "./elementosEncima.ts";
import { enMetros, extremosEnMetros } from "./km.ts";
import { type CorteDeUnosDias, cortarEn, diaDeLectura, enSuSentido, type Numeraciones } from "./numeraciones.ts";
import { type FechaCivil, rigeEn } from "./vigencia.ts";

export type ParticionDeSegmento = {
  /** Las versiones que dejan de valer porque su lugar lo ocupan las partes. */
  reemplazadas: string[];
  /** Los km menores: sigue siendo el mismo segmento. */
  primera: VersionNueva[];
  /** Los km mayores: un segmento nuevo, con toda su historia. */
  segunda: VersionNueva[];
};

/** Un km y la numeración en que se lo dice: la que regía ese día. */
export type Corte = { km: number; dia: FechaCivil };

/**
 * Dónde se corta un segmento de clase. El km va en la numeración de hoy si la versión leída rige hoy, y si no, en la de los
 * últimos días en que rigió. Rechaza (422) un km que no esté adentro, sin contar los bordes, de la versión que se leyó y de
 * la última.
 */
export function ubicarCorte(
  versiones: readonly VersionDeSegmento[],
  { versionId, km }: { versionId: string; km: number },
  n: Numeraciones = [],
  hoy?: FechaCivil,
): Corte {
  const leida = versiones.find((v) => v.versionId === versionId);
  if (!leida) throw conflicto("Esa versión del segmento ya no vale: volvé a leerlo");
  const corte = { km, dia: diaDeLectura(n, leida, hoy ?? leida.vigenteDesde) };
  const [desde, hasta] = extremosEnMetros(leida);
  const cabe = desde < enMetros(km) && enMetros(km) < hasta;
  const enLaUltima = cortarEn(n, versiones.at(-1) as VersionDeSegmento, corte);
  for (const [v, adentro] of [
    [leida, cabe],
    [versiones.at(-1) as VersionDeSegmento, enLaUltima === null || "cortes" in enLaUltima],
  ] as const) {
    if (adentro) continue;
    const [a, b] = extremosEnMetros(v);
    const mensaje = `El km ${km} no está adentro del segmento (km ${a / 1000} a ${b / 1000}, sin los bordes)`;
    throw segmentoInvalido([{ campo: "km", mensaje }]);
  }
  return corte;
}

/**
 * Las versiones con que quedan las dos partes. Se parten todas las que tienen el km adentro, también las que ya no rigen,
 * cada una con su vigencia y en el sentido en que estaban sus km. Si el segmento tuvo otros km y una versión quedó entera
 * de un lado, va entera a esa parte. Si el ramal cambió de numeración, el corte cae cada día en el mismo punto de la vía.
 */
export function decidirParticion(
  versiones: readonly VersionDeSegmento[],
  pedido: { versionId: string; km: number },
): ParticionDeSegmento {
  return partirVersiones(versiones, ubicarCorte(versiones, pedido));
}

/** El corte de una versión, un día; rechaza (422) el que ese día no deja dos partes seguidas. */
function cortesDe(n: Numeraciones, v: VersionDeSegmento, corte: Corte) {
  const cortes = cortarEn(n, v, corte);
  if (cortes !== null) return cortes;
  const mensaje =
    `El km ${corte.km} no parte el segmento en dos entre el ${v.vigenteDesde} y ${v.vigenteHasta ?? "hoy"}: con las ` +
    "progresivas de esos días, una de las partes quedaría en pedazos separados. Primero partilo donde se juntan los dos " +
    `tramos${bordes(n, v, corte.dia)}`;
  throw segmentoInvalido([{ campo: "km", mensaje }]);
}
/** Los km donde empieza o termina un tramo adentro de esos, con los números de ese día. */
export function bordesAdentro(n: Numeraciones, km: Progresivas, dia: FechaCivil): number[] {
  const [desde, hasta] = extremosEnMetros(km);
  const adentro = n
    .flat()
    .filter((t) => rigeEn(t, dia))
    .flatMap(extremosEnMetros)
    .filter((m) => desde < m && m < hasta);
  return [...new Set(adentro)].sort((a, b) => a - b).map((m) => m / 1000);
}
const bordes = (n: Numeraciones, v: VersionDeSegmento, dia: FechaCivil) => {
  const adentro = bordesAdentro(n, v, dia);
  return adentro.length === 0 ? "" : ` (km ${adentro.join(", ")})`;
};

/**
 * Las versiones que hay que desdoblar antes de partir: las que rigen a los dos lados de un corrimiento que las dejó en los
 * mismos km (un tramo que se invirtió) y que se cortan en un km distinto en cada numeración.
 */
export function versionesADesdoblar(
  n: Numeraciones,
  versiones: readonly VersionDeSegmento[],
  corte: Corte,
): { version: VersionDeSegmento; dias: VersionNueva[] }[] {
  return versiones.flatMap((v) => {
    const donde = cortesDe(n, v, corte);
    if (!("cortes" in donde) || donde.cortes.length < 2) return [];
    const dias = donde.cortes.map(({ vigenteDesde, vigenteHasta }, i) => ({
      ...v,
      vigenteDesde,
      vigenteHasta,
      corregida: i > 0,
      campos: [],
      cambiaKm: false,
    }));
    return [{ version: v, dias }];
  });
}

/**
 * Parte todas las versiones de un segmento, ya desdobladas, sin mirar cuál se leyó. Alguna tiene que tener el corte adentro:
 * los km menores, en la numeración en que se dice el corte, siguen en el mismo segmento.
 */
export function partirVersiones(
  versiones: readonly VersionDeSegmento[],
  corte: Corte,
  n: Numeraciones = [],
): ParticionDeSegmento {
  const plan: ParticionDeSegmento = { reemplazadas: [], primera: [], segunda: [] };
  for (const v of enSuSentido(n, versiones)) {
    const donde = cortesDe(n, v, corte);
    // Entera del lado de la primera: sigue como está, en su segmento.
    if ("entera" in donde && donde.entera === "menores") continue;
    plan.reemplazadas.push(v.versionId);
    if ("entera" in donde) {
      plan.segunda.push({ ...v, corregida: false, campos: [], cambiaKm: false });
      continue;
    }
    const { km, menoresPrimero } = donde.cortes[0] as CorteDeUnosDias;
    const [abajo, arriba] =
      v.kmDesde < v.kmHasta ? (["kmHasta", "kmDesde"] as const) : (["kmDesde", "kmHasta"] as const);
    const deAbajo = { ...v, [abajo]: km, corregida: true, campos: [abajo], cambiaKm: true };
    const deArriba = { ...v, [arriba]: km, corregida: true, campos: [arriba], cambiaKm: true };
    plan.primera.push(menoresPrimero ? deAbajo : deArriba);
    plan.segunda.push(menoresPrimero ? deArriba : deAbajo);
  }
  return plan;
}
