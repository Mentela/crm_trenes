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
  unidos,
} from "./numeraciones.ts";
import { type FechaCivil, rigeEn } from "./vigencia.ts";

/** Unos km de una vía, en las progresivas del día en que empiezan a regir (T1-517). */
export type AlcanceDeDecision = Progresivas & Dias & { via: Via };

const viasDe = (via: Via): readonly Via[] => (via === "unica" ? VIAS_DE_DOBLE_VIA : [via]);
const deLaVia = (n: Numeraciones, km: Progresivas & Dias) => unidos(enLaVia(n, km, km.vigenteDesde));

/** Los km de ese pedazo de vía ese día. Uno que no es de ningún tramo conserva sus números. */
const enSusKm = (n: Numeraciones, metros: Metros, dia: FechaCivil): Progresivas =>
  soloDeTramos([metros]).length > 0
    ? kmDeLaVia(n, metros, dia)
    : { kmDesde: metros[0] / 1000, kmHasta: metros[1] / 1000 };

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
      de.map((metros) => ({ via, ...enSusKm(n, metros, vigenteDesde), vigenteDesde, vigenteHasta })),
    );
  });
}

export type PedazoDecidido<D> = Progresivas & { via: Via; decision: D };

/**
 * Los pedazos de un segmento a una fecha, cada uno con la decisión que hizo regir ahí el valor: `delValor`, la que lo puso,
 * salvo donde llegó después una de `alcances`, que van de la más vieja a la más nueva.
 */
export function porDecision<D>(
  n: Numeraciones,
  segmento: AlcanceDeDecision,
  delValor: D,
  alcances: readonly (AlcanceDeDecision & { decision: D })[],
  fecha: FechaCivil,
): PedazoDecidido<D>[] {
  const { via: suVia, kmDesde, kmHasta } = segmento;
  if (alcances.length === 0) return [{ via: suVia, kmDesde, kmHasta, decision: delValor }];
  const suyos = deLaVia(n, segmento);
  const porVia = viasDe(suVia).map((via) => {
    let de: { metros: Metros[]; decision: D }[] = [{ metros: suyos, decision: delValor }];
    for (const alcance of alcances) {
      if (!viasDe(alcance.via).includes(via)) continue;
      const ahi = deLaVia(n, alcance);
      const comun = menos(suyos, menos(suyos, ahi));
      de = [...de.map((p) => ({ ...p, metros: menos(p.metros, ahi) })), { metros: comun, decision: alcance.decision }];
    }
    return { via, de: de.filter((p) => p.metros.length > 0) };
  });
  return juntas(suVia, porVia).flatMap(({ via, de }) =>
    de.flatMap(({ metros, decision }) => metros.map((m) => ({ via, ...enSusKm(n, m, fecha), decision }))),
  );
}
