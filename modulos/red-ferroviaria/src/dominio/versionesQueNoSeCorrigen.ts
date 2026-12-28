// El control final de una corrección de km en un ramal con un tramo invertido (T1-556; REQ-RED-010 y REQ-RED-033). Reglas
// puras, sin base.
//
// Contrato 5.4.2 y 9.6.7: los días de las otras versiones de un segmento son los que congela el acta. Este control no mira en
// qué numeración ni cómo se decidió la corrección: con el resultado ya ensayado compara, con los números de cada día, qué vía
// tenía cada una de las otras versiones, qué vía le quedaría y si termina en el punto que se corrige. Con una inversión en el
// medio, ninguna puede cambiar ni quedar atrás sin avisar.
import { CAMPOS, type Corregida, type Entera, inversionEntre, laDeAlLado, viaDe } from "./alcanceDeUnaCorreccion.ts";
import type { VersionDeSegmento, VersionNueva } from "./correccionDeCapas.ts";
import type { Progresivas } from "./elementosEncima.ts";
import { comienzos, type Numeraciones, soloDeTramos, traducirSegmento } from "./numeraciones.ts";
import type { FechaCivil } from "./vigencia.ts";

/** Lo que se leyó y lo que se pide, en la numeración de `dia`. */
type Pedido = { leida: VersionDeSegmento; km: Progresivas; dia: FechaCivil };

const extremos = ({ kmDesde, kmHasta }: Progresivas) => [kmDesde, kmHasta];

/**
 * Las otras versiones que lo impiden, la primera para cada lado, y el día en que se ve. `nuevas` es lo que dejaría la
 * corrección. No cuenta la que cambia porque el día en que se juntan termina en el mismo punto, si entre sus días y los que se
 * corrigen no se invirtió nada: es la corrección de siempre.
 */
export function lasQueCambianOQuedanAtras(
  n: Numeraciones,
  enteras: readonly Entera[],
  corregida: Corregida,
  { leida, km, dia }: Pedido,
  nuevas: readonly VersionNueva[],
  { soloDespues }: { soloDespues: boolean },
): { otra: Entera; seVe: FechaCivil }[] {
  const via = (v: VersionDeSegmento) => soloDeTramos(viaDe(n, v)).join();
  const cambia = ({ partes }: Entera) =>
    partes.some((p) => nuevas.some((v) => v.versionId === p.versionId && v.cambiaKm && via(v) !== via(p)));
  const { era } = corregida;
  // Los días que un corrimiento separó de la misma carga son una sola versión: la inversión cuenta desde el primero.
  const deTodaLaCarga = { ...corregida, seLeeDesde: era.vigenteDesde };
  /** Los puntos que se corrigen, con los números de ese día; `null` si ese día no se pueden leer. */
  const puntos = new Map<FechaCivil, number[] | null>();
  const puntosEn = (d: FechaCivil) => {
    if (!puntos.has(d)) {
      const [estaba, va] = [traducirSegmento(n, leida, dia, d)?.km, traducirSegmento(n, km, dia, d)?.km];
      puntos.set(d, estaba && va ? extremos(estaba).filter((m) => !extremos(va).includes(m)) : null);
    }
    return puntos.get(d) ?? null;
  };
  const primero = (enteras[0] as Entera).vigenteDesde;
  // Donde cambian menos extremos se ve cuál es el punto que se corrige: en los demás días el otro solo cambia de número.
  const menos = Math.min(
    ...comienzos(n, { vigenteDesde: primero, vigenteHasta: null }).map((d) => puntosEn(d)?.length ?? CAMPOS.length),
  );
  const terminaAhi = ({ partes: [parte] }: Entera, d: FechaCivil): boolean => {
    const suyos = puntosEn(d);
    if (!suyos || !parte || suyos.length > menos) return false;
    const deOtra = traducirSegmento(n, parte, parte.vigenteDesde, d)?.km;
    return !!deOtra && extremos(deOtra).some((m) => suyos.includes(m));
  };

  /**
   * Si lo que se corrige es `kmDesde` de una y `kmHasta` de la otra: con los números de ese día no le llegaría, y cambió por
   * cómo se leen en otra numeración.
   */
  const seCruzanAhi = ({ partes: [parte] }: Entera, d: FechaCivil): boolean => {
    const suya = traducirSegmento(n, leida, dia, d)?.km;
    const deOtra = parte && traducirSegmento(n, parte, parte.vigenteDesde, d)?.km;
    const suyos = puntosEn(d);
    if (!suya || !deOtra || !suyos) return false;
    const comparten = (campo: "kmDesde" | "kmHasta", el: "kmDesde" | "kmHasta") =>
      suyos.includes(suya[campo]) && suya[campo] === deOtra[el];
    return (
      (comparten("kmDesde", "kmHasta") || comparten("kmHasta", "kmDesde")) &&
      !comparten("kmDesde", "kmDesde") &&
      !comparten("kmHasta", "kmHasta")
    );
  };

  return ([-1, 1] as const).flatMap((paso) => {
    let seguidas = paso === 1 || !soloDespues;
    for (let i = enteras.indexOf(era) + paso; enteras[i]; i += paso) {
      const otra = enteras[i] as Entera;
      seguidas &&= laDeAlLado(enteras, i - paso, paso) !== undefined;
      const cambio = cambia(otra);
      if (!cambio && !seguidas) continue;
      const seJuntan = (paso === 1 ? otra : era).vigenteDesde;
      const enElMedio = inversionEntre(n, deTodaLaCarga, otra);
      if (cambio) {
        if (enElMedio && (inversionEntre(n, corregida, otra) || !terminaAhi(otra, seJuntan)))
          return [{ otra, seVe: seJuntan }];
        if (seCruzanAhi(otra, seJuntan)) return [{ otra, seVe: seJuntan }];
        continue;
      }
      const seVe = enElMedio && comienzos(n, otra).find((d) => terminaAhi(otra, d));
      if (seVe) return [{ otra, seVe }];
      seguidas = false;
    }
    return [];
  });
}
