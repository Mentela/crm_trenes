// En qué km, vía y días decidió cada RTV la velocidad máxima o la carga por eje (T2-01; REQ-RED-010; técnico 25.3.7.9; anexo
// IV 5.2). Reglas puras. El valor es de quien lo puso; si después una corrección, sin cambiarlo, lo hace regir en km, en una
// vía o en días donde no regía, ahí es de quien decidió esa corrección: llevar 30 km/h a otros dos km es decidir su velocidad.
import { VIAS_DE_DOBLE_VIA, type Via } from "./capas.ts";
import type { Progresivas } from "./elementosEncima.ts";
import {
  type Dias,
  enLaVia,
  kmDeLaVia,
  type Metros,
  menos,
  type Numeraciones,
  soloDeTramos,
  ubicarEnElDia,
  unidos,
  viaDeUnosKm,
} from "./numeraciones.ts";
import { type FechaCivil, rigeEn } from "./vigencia.ts";

/** Unos km de una vía, en las progresivas del día en que empiezan a regir (T1-517). */
export type AlcanceDeDecision = Progresivas & Dias & { via: Via };

const viasDe = (via: Via): readonly Via[] => (via === "unica" ? VIAS_DE_DOBLE_VIA : [via]);
const deLaVia = (n: Numeraciones, km: Progresivas & Dias) => unidos(enLaVia(n, km, km.vigenteDesde));

/**
 * Los km de ese pedazo de vía ese día, en el tramo que rige ahí aunque la vía haya salido y vuelto como otro. Uno que no es de
 * ningún tramo conserva sus números.
 */
function enSusKm(n: Numeraciones, metros: Metros, dia: FechaCivil): Progresivas[] {
  const { estan } = ubicarEnElDia(n, [metros], dia);
  if (estan.length === 0 && soloDeTramos([metros]).length > 0) return [kmDeLaVia(n, metros, dia)];
  return estan.map(([desde, hasta]) => ({ kmDesde: desde / 1000, kmHasta: hasta / 1000 }));
}

type DeUnaVia<T> = { via: Via; de: T };
/** Si las dos vías quedaron igual, va una sola fila con la vía del segmento. */
const juntas = <T>(via: Via, porVia: DeUnaVia<T>[]): DeUnaVia<T>[] => {
  const [una, otra] = porVia.map((p) => JSON.stringify(p.de));
  return via === "unica" && una === otra ? [{ via, de: (porVia[0] as DeUnaVia<T>).de }] : porVia;
};

/** Dónde pasa a regir el valor de `era`, que `nueva` conserva, y antes no regía. */
export function dondeNoRegia(n: Numeraciones, nueva: AlcanceDeDecision, era: AlcanceDeDecision): AlcanceDeDecision[] {
  const [suyos, deEra] = [deLaVia(n, nueva), deLaVia(n, era)];
  const cortes = [era.vigenteDesde, era.vigenteHasta].filter((d): d is FechaCivil => d !== null && rigeEn(nueva, d));
  const dias = [...new Set([nueva.vigenteDesde, ...cortes])].sort();
  return dias.flatMap((vigenteDesde, i) => {
    const vigenteHasta = dias[i + 1] ?? nueva.vigenteHasta;
    const porVia = viasDe(nueva.via).map((via) => {
      const yaRegia = rigeEn(era, vigenteDesde) && viasDe(era.via).includes(via);
      return { via, de: yaRegia ? menos(suyos, deEra) : suyos };
    });
    return juntas(nueva.via, porVia).flatMap(({ via, de }) =>
      de.flatMap((metros) =>
        enSusKm(n, metros, vigenteDesde).map((km) => ({ via, ...km, vigenteDesde, vigenteHasta })),
      ),
    );
  });
}

export type PedazoDecidido<D> = Progresivas & { via: Via; decision: D };

/**
 * Los pedazos de un segmento a una fecha, cada uno con la decisión que hizo regir ahí el valor: `delValor`, la que lo puso,
 * salvo donde llegó después una de `alcances`, que van de la más vieja a la más nueva. Los km de cada alcance van con las
 * progresivas que se conocían al guardarlo (`conocida`).
 */
export function porDecision<D>(
  n: Numeraciones,
  segmento: AlcanceDeDecision,
  delValor: D,
  alcances: readonly (AlcanceDeDecision & { decision: D; conocida: Numeraciones })[],
  fecha: FechaCivil,
): PedazoDecidido<D>[] {
  const { via: suVia, kmDesde, kmHasta } = segmento;
  if (alcances.length === 0) return [{ via: suVia, kmDesde, kmHasta, decision: delValor }];
  const suyos = deLaVia(n, segmento);
  const porVia = viasDe(suVia).map((via) => {
    let de: { metros: Metros[]; decision: D }[] = [{ metros: suyos, decision: delValor }];
    for (const alcance of alcances) {
      if (!viasDe(alcance.via).includes(via)) continue;
      const ahi = unidos(viaDeUnosKm(n, alcance.conocida, alcance, alcance.vigenteDesde));
      const comun = menos(suyos, menos(suyos, ahi));
      de = [...de.map((p) => ({ ...p, metros: menos(p.metros, ahi) })), { metros: comun, decision: alcance.decision }];
    }
    return { via, de: de.filter((p) => p.metros.length > 0) };
  });
  return juntas(suVia, porVia).flatMap(({ via, de }) =>
    de.flatMap(({ metros, decision }) =>
      metros.flatMap((m) => enSusKm(n, m, fecha).map((km) => ({ via, ...km, decision }))),
    ),
  );
}

/** Un valor con su decisión en unos km de una vía. `clave` es igual si no cambian ni el valor ni la decisión. */
export type ValorDecidido = Progresivas & { via: Via; clave: string };

/**
 * Desde qué día rige seguido lo de `pedazo`, que es como está en `fecha`. Va para atrás por `dias`, los días en que algo cambió
 * hasta esa fecha, del último al primero, y mira qué regía cada uno (`eseDia`) en la misma vía, aunque tuviera otros números.
 * Corregir un km o correr el tramo empieza una versión nueva del segmento, pero no cambia su valor ni quién lo decidió
 * (REQ-RED-033). Si una parte de los km lo tiene desde antes, el pedazo sale cortado ahí.
 */
export function desdeCuandoRige<P extends ValorDecidido>(
  n: Numeraciones,
  pedazo: P,
  fecha: FechaCivil,
  dias: readonly FechaCivil[],
  eseDia: (dia: FechaCivil) => readonly ValorDecidido[],
): (P & { vigenteDesde: FechaCivil })[] {
  const enLaViaDe = (km: Progresivas, dia: FechaCivil) => unidos(enLaVia(n, km, dia));
  const suyos = enLaViaDe(pedazo, fecha);
  const porVia = viasDe(pedazo.via).map((via) => {
    const de: { metros: Metros[]; vigenteDesde: FechaCivil }[] = [];
    let quedan = suyos;
    let vigenteDesde = dias[0] ?? fecha;
    for (const dia of dias) {
      const iguales = eseDia(dia)
        .filter((p) => p.clave === pedazo.clave && viasDe(p.via).includes(via))
        .flatMap((p) => enLaViaDe(p, dia));
      const empiezan = menos(quedan, iguales);
      if (empiezan.length > 0) de.push({ metros: unidos(empiezan), vigenteDesde });
      quedan = unidos(menos(quedan, empiezan));
      if (quedan.length === 0) break;
      vigenteDesde = dia;
    }
    if (quedan.length > 0) de.push({ metros: quedan, vigenteDesde });
    return { via, de };
  });
  const [primero, ...otros] = porVia.flatMap(({ de }) => de);
  if (primero && otros.every((o) => o.vigenteDesde === primero.vigenteDesde)) {
    return [{ ...pedazo, vigenteDesde: primero.vigenteDesde }];
  }
  return juntas(pedazo.via, porVia).flatMap(({ via, de }) =>
    de
      .flatMap(({ metros, vigenteDesde }) =>
        metros.flatMap((m) => enSusKm(n, m, fecha).map((km) => ({ ...pedazo, via, ...km, vigenteDesde }))),
      )
      .sort((a, b) => a.kmDesde - b.kmDesde),
  );
}
