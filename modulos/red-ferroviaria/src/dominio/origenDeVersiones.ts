// Si dos versiones seguidas de un segmento son la misma, partida porque se corrió un tramo (T1-517; REQ-RED-003 y
// REQ-RED-033). Reglas puras, sin base.
//
// Decisión de la sesión de revisión del 2026-12-28 (Interpretación: validar con el asesor): una corrección de km no le llega a
// otra versión si entre las dos se invirtió un tramo, y los días que un corrimiento separó de una misma carga no son otra
// versión (contrato 5.4.2 y 9.6.7). Se sabe por lo que asentó cada cambio, nunca por los km: un segmento de tramo entero
// queda con los mismos números al invertirse.
import type { FechaCivil } from "./vigencia.ts";

/** Una fila de un segmento, valga o no, con el cambio que la respalda. */
export type FilaConOrigen = {
  segmentoId: string;
  versionId: string;
  vigenteDesde: FechaCivil;
  vigenteHasta: FechaCivil | null;
  vale: boolean;
  /** El cambio que la creó o, en una copia sin corregir, el que ya tenía la original. */
  cambioId: number;
  tipo: string;
  recurso: string;
  /**
   * Es la hora en que empezó la transacción: lo que guardó una misma operación tiene la misma, y no dice qué se guardó antes.
   * El orden lo da `cambioId`.
   */
  registradoEn: string;
};

/** Separan los días sin cambiar qué vía es: correr el tramo, desdoblar antes de partir y llevar el inicio para atrás. */
const SOLO_SEPARAN = ["progresivas", "numeracion-de-segmento", "correccion-del-inicio"];

const elPrimero = (filas: readonly FilaConOrigen[]) =>
  filas.reduce<FilaConOrigen | undefined>((a, b) => (a && a.cambioId <= b.cambioId ? a : b), undefined);

/** La partición de la que nació el segmento, y de cuál; `undefined` si se lo cargó. `antesDe`: como en `esLaMisma`. */
function particionDe(filas: readonly FilaConOrigen[], segmentoId: string, antesDe: number) {
  const suyas = filas.filter((f) => f.segmentoId === segmentoId && f.cambioId < antesDe);
  const deOtro = suyas.filter((f) => f.tipo === "particion-de-segmento" && f.recurso !== `segmento/${segmentoId}`);
  const ultimo = deOtro.reduce((max, f) => Math.max(max, f.cambioId), 0);
  const { registradoEn, recurso } = deOtro.find((f) => f.cambioId === ultimo) ?? {};
  const primero = elPrimero(deOtro.filter((f) => f.registradoEn === registradoEn && f.recurso === recurso));
  return primero && { ...primero, de: primero.recurso.slice("segmento/".length) };
}

/**
 * Si los dos cortes los hizo una sola operación. Otra puede haber empezado en el mismo instante: si entre los dos se guardó
 * algo de otra hora en el que se cortó, fueron dos.
 */
const fueronLaMismaOperacion = (
  filas: readonly FilaConOrigen[],
  uno: Pick<FilaConOrigen, "registradoEn" | "cambioId">,
  otro: Pick<FilaConOrigen, "registradoEn" | "cambioId"> & { de: string },
) =>
  uno.registradoEn === otro.registradoEn &&
  !filas.some(
    (f) =>
      f.segmentoId === otro.de &&
      uno.cambioId < f.cambioId &&
      f.cambioId < otro.cambioId &&
      f.registradoEn !== uno.registradoEn,
  );

/**
 * La partición de la que nació el segmento, con el que ya estaba antes de esa operación (`de`) y el primer cambio con que
 * se lo partió (`separo`). Correr un tramo del medio hace dos cortes de una vez, y el tercer pedazo sale del segundo, que
 * solo tiene filas de esa operación: lo que eran antes está en el primero.
 */
function nacimiento(filas: readonly FilaConOrigen[], segmentoId: string, antesDe: number) {
  const nacio = particionDe(filas, segmentoId, antesDe);
  if (!nacio) return undefined;
  let entero = nacio;
  for (;;) {
    const suya = particionDe(filas, entero.de, entero.cambioId);
    if (!suya || !fueronLaMismaOperacion(filas, suya, entero))
      return { ...nacio, de: entero.de, separo: entero.cambioId };
    entero = suya;
  }
}

/**
 * Si lo que termina ese día y lo que empieza ese día salieron de una misma carga, y todo lo que se corrigió después de
 * separarse se corrigió en los dos a la vez. `antesDe` es el cambio hasta el que se mira.
 */
function esLaMisma(filas: readonly FilaConOrigen[], segmentoId: string, dia: FechaCivil, antesDe: number): boolean {
  const suyas = filas.filter((f) => f.segmentoId === segmentoId && f.cambioId < antesDe);
  const [antes, despues] = [suyas.filter((f) => f.vigenteHasta === dia), suyas.filter((f) => f.vigenteDesde === dia)];
  const nacio = nacimiento(filas, segmentoId, antesDe);
  const carga = nacio ? undefined : suyas.find((f) => f.versionId === segmentoId);
  // Con el tipo: una corrección y una partición de la misma hora son dos operaciones.
  const corrigio = (de: readonly FilaConOrigen[], desde: number, sin?: string) =>
    [
      ...new Set(
        de
          .filter((f) => !SOLO_SEPARAN.includes(f.tipo) && f.cambioId !== carga?.cambioId)
          .filter((f) => f.cambioId >= desde && f.registradoEn !== sin)
          .map((f) => `${f.registradoEn} ${f.tipo}`),
      ),
    ]
      .sort()
      .join();
  const siguenIguales = (desde: number, sin?: string) => corrigio(antes, desde, sin) === corrigio(despues, desde, sin);

  // Al partir ya eran dos: vale lo que eran en el segmento entero. El orden es el del número, que sale con el segmento ya
  // tomado; la hora solo dice qué separó la misma operación en que se partió, y una corrección nunca es de esa operación.
  const alPartir = (f: FilaConOrigen) =>
    nacio !== undefined &&
    [...SOLO_SEPARAN, nacio.tipo].includes(f.tipo) &&
    fueronLaMismaOperacion(filas, f, { ...nacio, cambioId: nacio.separo });
  const delEntero =
    nacio &&
    filas.some((f) => f.segmentoId === nacio.de && f.vigenteDesde === dia && f.cambioId < nacio.separo && !alPartir(f));
  if (nacio && delEntero) {
    return esLaMisma(filas, nacio.de, dia, nacio.separo) && siguenIguales(nacio.cambioId, nacio.registradoEn);
  }
  const primera = elPrimero(despues);
  if (!primera) return false;
  if (SOLO_SEPARAN.includes(primera.tipo) || primera.cambioId === carga?.cambioId) {
    // Si se cargó desde antes de un corrimiento ya registrado, se separaron al cargarlo.
    const separo = carga && carga.cambioId > primera.cambioId ? carga : primera;
    return siguenIguales(separo.cambioId, separo.registradoEn);
  }
  // Las separó una corrección: la misma, y no una partición de la misma hora, tiene que haber dejado lo de antes y lo de
  // después.
  const { cambioId, registradoEn, tipo } = primera;
  return antes.some((f) => f.registradoEn === registradoEn && f.tipo === tipo) && siguenIguales(cambioId, registradoEn);
}

/** Las versiones que valen y que son la misma que la que termina el día en que empiezan. */
export function siguenLaMismaCarga(filas: readonly FilaConOrigen[], segmentoId: string): Set<string> {
  const valen = filas.filter((f) => f.vale && f.segmentoId === segmentoId);
  const siguen = valen.filter(
    (f) =>
      valen.some((a) => a.vigenteHasta === f.vigenteDesde) &&
      esLaMisma(filas, segmentoId, f.vigenteDesde, Number.POSITIVE_INFINITY),
  );
  return new Set(siguen.map((f) => f.versionId));
}
