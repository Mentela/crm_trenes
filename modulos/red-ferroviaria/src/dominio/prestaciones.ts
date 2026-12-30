// La velocidad máxima y la carga por eje permanentes de unos km, por segmento (T2-01; REQ-RED-010; técnico anexo III y
// 25.3.7.9). Reglas puras: arma con los segmentos de las dos capas, que se cortan en km distintos, pedazos en los que cada una
// vale lo mismo. Donde una capa tiene un hueco va «sin dato», nunca el valor de al lado (REQ-RED-008).
import { SIN_DATO, type ValoresDeCapa, VIAS_DE_DOBLE_VIA, type Via } from "./capas.ts";
import type { Progresivas } from "./elementosEncima.ts";
import { enMetros, extremosEnMetros } from "./km.ts";
import type { FechaCivil } from "./vigencia.ts";

/** El valor permanente de una de las dos capas, con el segmento del que sale. */
export type Prestacion<V> = {
  segmentoId: string;
  /** Los km del segmento entero, que pueden ser más que los pedidos, en las progresivas de la fecha consultada. */
  kmDesde: number;
  kmHasta: number;
  valor: V;
  /**
   * Desde qué día rigen seguidos este valor y esta decisión en estos km. No es el inicio de la versión del segmento, que
   * cambia al corregirle un km o al correr el tramo (`desdeCuandoRige`, `alcancesDelRtv.ts`).
   */
  vigenteDesde: FechaCivil;
  /** La baja de la versión del segmento que rige a la fecha: después puede seguir el mismo valor con otros km. */
  vigenteHasta: FechaCivil | null;
  /**
   * La decisión del RTV por la que el valor rige en estos km (`alcancesDelRtv.ts`); `null` si no tiene (viene del pliego, o
   * es anterior a T2-01). No dice quién es.
   */
  decisionDelRtvId: string | null;
};

export type PrestacionesDeUnSegmento = Progresivas & {
  /** En doble vía salen las dos, cada una con la suya. */
  via: Via;
  velocidad: Prestacion<ValoresDeCapa["velocidad"]> | typeof SIN_DATO;
  cargaPorEje: Prestacion<ValoresDeCapa["carga-por-eje"]> | typeof SIN_DATO;
};

/** `pedazo`: los km del segmento en los que vale esa decisión. */
type DeUnaCapa<V> = Prestacion<V> & { via: Via; pedazo: Progresivas };
export type CapasDePrestaciones = {
  velocidad: readonly DeUnaCapa<ValoresDeCapa["velocidad"]>[];
  cargaPorEje: readonly DeUnaCapa<ValoresDeCapa["carga-por-eje"]>[];
};

const sinVia = <V>({ via: _via, pedazo: _pedazo, ...prestacion }: DeUnaCapa<V>): Prestacion<V> => prestacion;

/**
 * Los valores de unos km en los que cada capa no cambia: uno, o uno por vía si alguna de las dos capas las distingue. El
 * segmento de vía única vale para las dos vías.
 */
export function porVia(aca: CapasDePrestaciones): Omit<PrestacionesDeUnSegmento, "kmDesde" | "kmHasta">[] {
  const enDos = [...aca.velocidad, ...aca.cargaPorEje].some((s) => s.via !== "unica");
  const vias: readonly Via[] = enDos ? VIAS_DE_DOBLE_VIA : ["unica"];
  const deLa = <V>(segmentos: readonly DeUnaCapa<V>[], via: Via) => {
    const suyo = segmentos.find((s) => s.via === via) ?? segmentos.find((s) => s.via === "unica");
    return suyo ? sinVia(suyo) : SIN_DATO;
  };
  return vias.map((via) => ({ via, velocidad: deLa(aca.velocidad, via), cargaPorEje: deLa(aca.cargaPorEje, via) }));
}

/**
 * De los pedazos de una capa, los que rigen en un km. En el que comparten dos segmentos va, en cada vía, el menor de los dos,
 * que es el que no deja pasar de más (anexo IV 5.2); si uno no tiene dato, el que tiene, y si valen lo mismo, el que empieza
 * ahí. Cada lado del km cuenta solo si es de uno de `tramos`, los que rigen ese día: donde termina la concesión, lo cargado del
 * otro lado ya no es de ella (contrato 6.3.6).
 */
export function pedazosDelKm<V>(
  pedazos: readonly DeUnaCapa<V>[],
  tramos: readonly Progresivas[],
  km: number,
  medida: (valor: V) => number,
): DeUnaCapa<V>[] {
  const m = enMetros(km);
  const cubre = (s: Progresivas, metro: number) => {
    const [desde, hasta] = extremosEnMetros(s);
    return desde <= metro && metro < hasta;
  };
  // El metro que empieza en el km va primero: gana si valen lo mismo.
  const lados = [m, m - 1].filter((metro) => tramos.some((t) => cubre(t, metro)));
  const deCadaVia = VIAS_DE_DOBLE_VIA.flatMap((via) => {
    const suyos = pedazos.filter((p) => p.via === via || p.via === "unica");
    const [uno, otro] = lados.flatMap((metro) => suyos.find(({ pedazo }) => cubre(pedazo, metro)) ?? []);
    if (uno === undefined || otro === undefined) return uno ?? [];
    return medida(otro.valor) < medida(uno.valor) ? otro : uno;
  });
  return [...new Set(deCadaVia)];
}

/** Los km pedidos que son de algún tramo, cortados donde cambia una de las dos capas, su decisión o su fecha, de menor a mayor. */
export function prestacionesDe(
  tramos: readonly Progresivas[],
  capas: CapasDePrestaciones,
  pedido: Progresivas,
): PrestacionesDeUnSegmento[] {
  const [desde, hasta] = extremosEnMetros(pedido);
  const deLasCapas = [...capas.velocidad, ...capas.cargaPorEje].map((s) => s.pedazo);
  const todos = [...tramos, ...deLasCapas].flatMap((s) => extremosEnMetros(s));
  const cortes = [...new Set([desde, hasta, ...todos])].filter((m) => desde <= m && m <= hasta).sort((a, b) => a - b);
  const cubre = (s: Progresivas, a: number, b: number) => {
    const [x, y] = extremosEnMetros(s);
    return x <= a && b <= y;
  };
  const pedazos: PrestacionesDeUnSegmento[] = [];
  for (const [i, a] of cortes.slice(0, -1).entries()) {
    const b = cortes[i + 1] as number;
    if (!tramos.some((t) => cubre(t, a, b))) continue;
    const aca = porVia({
      velocidad: capas.velocidad.filter((s) => cubre(s.pedazo, a, b)),
      cargaPorEje: capas.cargaPorEje.filter((s) => cubre(s.pedazo, a, b)),
    });
    for (const fila of aca) {
      // Donde solo cambia el tramo, o la otra vía, el pedazo sigue.
      const anterior = pedazos.find((p) => p.via === fila.via && p.kmHasta === a / 1000 && valenLoMismo(p, fila));
      if (anterior) anterior.kmHasta = b / 1000;
      else pedazos.push({ ...fila, kmDesde: a / 1000, kmHasta: b / 1000 });
    }
  }
  return pedazos;
}

type Valores = Pick<PrestacionesDeUnSegmento, "velocidad" | "cargaPorEje">;
const idDe = (p: Prestacion<unknown> | typeof SIN_DATO) =>
  p === SIN_DATO ? SIN_DATO : `${p.segmentoId}/${p.decisionDelRtvId}/${p.vigenteDesde}`;
const valenLoMismo = (a: Valores, b: Valores) =>
  idDe(a.velocidad) === idDe(b.velocidad) && idDe(a.cargaPorEje) === idDe(b.cargaPorEje);
