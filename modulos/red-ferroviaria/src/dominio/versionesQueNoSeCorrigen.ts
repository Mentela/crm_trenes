// El control final de una corrección de km en un ramal con un tramo invertido (T1-556; REQ-RED-010 y REQ-RED-033). Reglas
// puras, sin base.
//
// Contrato 5.4.2 y 9.6.7: los días de las otras versiones de un segmento son los que congela el acta. Este control no mira en
// qué numeración ni cómo se decidió la corrección: con el resultado ya ensayado compara, con los números de cada día, qué vía
// tenía cada una de las otras versiones, qué vía le quedaría y si termina en el punto que se corrige. Con una inversión en el
// medio, ninguna puede cambiar ni quedar atrás sin avisar. Sin una en el medio, tampoco puede quedar atrás la que termina en ese
// mismo extremo el día en que las dos se juntan. Y si ese día las dos y el pedido se leen con los mismos números, en la otra
// tiene que quedar lo que daría un ramal sin correr.
import {
  CAMPOS,
  type Corregida,
  cambian,
  type Entera,
  elOtro,
  inversionEntre,
  laDeAlLado,
  viaDe,
} from "./alcanceDeUnaCorreccion.ts";
import type { VersionDeSegmento, VersionNueva } from "./correccionDeCapas.ts";
import type { Progresivas } from "./elementosEncima.ts";
import {
  type CampoDeKm,
  comienzos,
  type Numeraciones,
  puntasEn,
  soloDeTramos,
  sonIguales,
  traducirSegmento,
} from "./numeraciones.ts";
import type { FechaCivil } from "./vigencia.ts";

/** Lo que se leyó y lo que se pide, en la numeración de `dia`. */
type Pedido = { leida: VersionDeSegmento; km: Progresivas; dia: FechaCivil };

const extremos = ({ kmDesde, kmHasta }: Progresivas) => [kmDesde, kmHasta];

/** Una versión que lo impide, el día en que se ve, y si se invirtió un tramo entre sus días y los que se corrigen. */
export type QueLoImpide = { otra: Entera; seVe: FechaCivil; enElMedio: boolean };

/**
 * Las otras versiones que lo impiden, la primera para cada lado, y el día en que se ve. `nuevas` es lo que dejaría la
 * corrección. No cuenta la que cambia porque el día en que se juntan termina en el mismo punto, si entre sus días y los que se
 * corrigen no se invirtió nada y queda en los km que se pidieron: es la corrección de siempre.
 */
export function lasQueCambianOQuedanAtras(
  n: Numeraciones,
  enteras: readonly Entera[],
  corregida: Corregida,
  { leida, km, dia }: Pedido,
  nuevas: readonly VersionNueva[],
  { soloDespues }: { soloDespues: boolean },
): QueLoImpide[] {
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
  /** En qué extremos se juntan ese día la que se corrige y la otra, entre los puntos que cambian: el mismo de las dos o no. */
  const seTocanEn = ({ partes: [parte] }: Entera, d: FechaCivil): { mismo: boolean; cruzado: boolean } => {
    const suya = traducirSegmento(n, leida, dia, d)?.km;
    const deOtra = parte && traducirSegmento(n, parte, parte.vigenteDesde, d)?.km;
    const comparten = (cruzados: boolean) =>
      !!suya &&
      !!deOtra &&
      CAMPOS.some((c) => puntosEn(d)?.includes(suya[c]) && suya[c] === deOtra[cruzados ? elOtro(c) : c]);
    return { mismo: comparten(false), cruzado: comparten(true) };
  };
  const terminaAhi = (otra: Entera, d: FechaCivil): boolean => {
    const { mismo, cruzado } = seTocanEn(otra, d);
    return (mismo || cruzado) && (puntosEn(d)?.length ?? 0) <= menos;
  };
  /**
   * Si la otra termina en un punto de la vía que se corrige, y no solo en su número: al invertirse un tramo del medio de un
   * segmento, su punta pasa a tener el número de un punto que está adentro.
   */
  const esElMismoPunto = ({ partes: [parte] }: Entera, d: FechaCivil): boolean => {
    const suyos = puntasEn(n, leida, dia, d);
    const deOtra = parte ? extremos(puntasEn(n, parte, parte.vigenteDesde, d)) : [];
    return cambian(leida, km).some((c) => deOtra.includes(suyos[c]));
  };
  /**
   * Si lo que se corrige es `kmDesde` de una y `kmHasta` de la otra: con los números de ese día no le llegaría, y cambió por
   * cómo se leen en otra numeración.
   */
  const seCruzanAhi = (otra: Entera, d: FechaCivil): boolean => {
    const { mismo, cruzado } = seTocanEn(otra, d);
    return cruzado && !mismo;
  };
  /**
   * De `campos`, los que se pidió corregir y en que termina la otra el día en que se juntan, que se lee con los mismos números:
   * cuentan todos, sean uno o dos. `atras` son los que seguiría teniendo. Si es el mismo extremo de las dos, la corrección le
   * llegaba; si es el otro, no se sabe solo con una inversión en el medio.
   */
  const alJuntarse = (otra: Entera, d: FechaCivil, campos: readonly CampoDeKm[], enElMedio: boolean) => {
    const [parte] = otra.partes;
    const suya = traducirSegmento(n, leida, dia, d);
    // Pasa por los números de su último día hasta ese: si ya eran los mismos, son los que tenía a la vista quien la leyó.
    const suUltimo = comienzos(n, otra).findLast((x) => x <= d) ?? otra.vigenteDesde;
    const enSusKm = (v: Progresivas) => {
      const ahi = parte && traducirSegmento(n, v, parte.vigenteDesde, suUltimo);
      return ahi && traducirSegmento(n, ahi.km, suUltimo, d);
    };
    const deOtra = parte && enSusKm(parte);
    // Si nunca tuvo esos números y cubre la misma vía con los tramos en otro orden, no son los de los puntos en que termina.
    if (!suya || !deOtra?.mismosExtremos) return { terminan: [], atras: [] };
    const terminan = (suya.mismosExtremos ? cambian(leida, km) : CAMPOS).filter(
      (c) => campos.includes(c) && puntosEn(d)?.includes(suya.km[c]) && extremos(deOtra.km).includes(suya.km[c]),
    );
    const nueva = nuevas.find((v) => v.versionId === parte?.versionId && v.cambiaKm);
    const quedan = extremos((nueva && enSusKm(nueva)?.km) || deOtra.km);
    const atras = terminan.filter((c) => quedan.includes(suya.km[c]) && (enElMedio || suya.km[c] === deOtra.km[c]));
    return { terminan, atras };
  };

  /**
   * Si el día en que se juntan las dos y el pedido se leen con los mismos números que tienen, en la otra tiene que quedar lo que
   * da la regla de siempre: cada extremo de `llegan` que dice lo mismo que el que se corrige pasa al km pedido, y el otro no se
   * mueve. `siguen` son los que le llegan a la versión siguiente; `null` si con esos números no se puede comparar.
   */
  const comoSiempre = (otra: Entera, d: FechaCivil, llegan: readonly CampoDeKm[]) => {
    // La de los días que tocan ese.
    const parte = (d > otra.vigenteDesde ? otra.partes.at(-1) : otra.partes[0]) as VersionDeSegmento;
    const seLeeIgual = (v: Progresivas, de: FechaCivil) => {
      const ese = traducirSegmento(n, v, de, d);
      return !!ese?.mismosExtremos && sonIguales(ese.km, v);
    };
    if (!seLeeIgual(leida, dia) || !seLeeIgual(km, dia) || !seLeeIgual(parte, parte.vigenteDesde)) return null;
    const siguen = cambian(leida, km).filter((c) => llegan.includes(c) && parte[c] === leida[c]);
    const daria = CAMPOS.map((c) => (siguen.includes(c) ? km : parte)[c]);
    const nueva = nuevas.find((v) => v.versionId === parte.versionId && v.cambiaKm);
    const queda = nueva ? traducirSegmento(n, nueva, nueva.vigenteDesde, d)?.km : parte;
    // Puede quedar guardada para el otro lado: la vía es la misma.
    return { siguen, igual: !!queda && extremos(queda).sort().join() === daria.sort().join() };
  };

  return ([-1, 1] as const).flatMap((paso) => {
    let seguidas = paso === 1 || !soloDespues;
    // Los extremos en que terminan todas las que hay en el medio.
    let campos: readonly CampoDeKm[] = CAMPOS;
    // A los que les llega la corrección con la regla de siempre; `null` desde que no se puede comparar.
    let llegan: readonly CampoDeKm[] | null = soloDespues && paso === -1 ? null : CAMPOS;
    let sinDiasEnElMedio = true;
    for (let i = enteras.indexOf(era) + paso; enteras[i]; i += paso) {
      const otra = enteras[i] as Entera;
      sinDiasEnElMedio &&= laDeAlLado(enteras, i - paso, paso) !== undefined;
      seguidas &&= sinDiasEnElMedio;
      const cambio = cambia(otra);
      const seJuntan = (paso === 1 ? otra : era).vigenteDesde;
      const deSiempre: ReturnType<typeof comoSiempre> =
        llegan && comoSiempre(otra, seJuntan, sinDiasEnElMedio ? llegan : []);
      const noEsLaDeSiempre = deSiempre?.igual === false;
      llegan = deSiempre?.siguen ?? null;
      if (!cambio && !seguidas && !noEsLaDeSiempre) continue;
      const enElMedio = inversionEntre(n, deTodaLaCarga, otra);
      const { terminan, atras } = alJuntarse(otra, seJuntan, campos, enElMedio);
      campos = terminan;
      const quedaAtras = seguidas && atras.length > 0;
      if (cambio) {
        if (quedaAtras || noEsLaDeSiempre || seCruzanAhi(otra, seJuntan)) return [{ otra, seVe: seJuntan, enElMedio }];
        continue;
      }
      const seVe =
        (enElMedio && comienzos(n, otra).find((d) => terminaAhi(otra, d) && esElMismoPunto(otra, d))) ||
        (quedaAtras || noEsLaDeSiempre ? seJuntan : undefined);
      if (seVe) return [{ otra, seVe, enElMedio }];
      seguidas = false;
    }
    return [];
  });
}
