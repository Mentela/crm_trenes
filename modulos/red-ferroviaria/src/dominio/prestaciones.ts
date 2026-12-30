// La velocidad máxima y la carga por eje permanentes de unos km, por segmento (T2-01; REQ-RED-010; técnico anexo III y
// 25.3.7.9). Reglas puras: arma con los segmentos de las dos capas, que se cortan en km distintos, pedazos en los que cada una
// vale lo mismo. Donde una capa tiene un hueco va «sin dato», nunca el valor de al lado (REQ-RED-008).
import { SIN_DATO, type ValoresDeCapa, type Via } from "./capas.ts";
import type { Progresivas } from "./elementosEncima.ts";
import { enMetros, extremosEnMetros } from "./km.ts";
import type { FechaCivil } from "./vigencia.ts";

/** El valor permanente de una de las dos capas, con el segmento del que sale. */
export type Prestacion<V> = {
  segmentoId: string;
  /** Los km del segmento entero, que pueden ser más que los pedidos. */
  kmDesde: number;
  kmHasta: number;
  valor: V;
  vigenteDesde: FechaCivil;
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
  const vias: Via[] = enDos ? ["ascendente", "descendente"] : ["unica"];
  const deLa = <V>(segmentos: readonly DeUnaCapa<V>[], via: Via) => {
    const suyo = segmentos.find((s) => s.via === via) ?? segmentos.find((s) => s.via === "unica");
    return suyo ? sinVia(suyo) : SIN_DATO;
  };
  return vias.map((via) => ({ via, velocidad: deLa(aca.velocidad, via), cargaPorEje: deLa(aca.cargaPorEje, via) }));
}

/** De lo que hay en un km, el pedazo que lo tiene en cada vía: en el km que comparten dos, el que empieza ahí. */
export function pedazosDelKm<P extends { via: Via; pedazo: Progresivas }>(pedazos: readonly P[], km: number): P[] {
  const m = enMetros(km);
  return [...new Set(pedazos.map((p) => p.via))].flatMap((via) => {
    const suyos = pedazos.filter((p) => p.via === via);
    const empieza = suyos.find(({ pedazo }) => extremosEnMetros(pedazo)[0] <= m && m < extremosEnMetros(pedazo)[1]);
    const termina = suyos.find(({ pedazo }) => extremosEnMetros(pedazo)[1] === m);
    return empieza ?? termina ?? [];
  });
}

/** Los km pedidos que son de algún tramo, cortados donde cambia alguna de las dos capas o su decisión, de menor a mayor. */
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
  p === SIN_DATO ? SIN_DATO : `${p.segmentoId}/${p.decisionDelRtvId}`;
const valenLoMismo = (a: Valores, b: Valores) =>
  idDe(a.velocidad) === idDe(b.velocidad) && idDe(a.cargaPorEje) === idDe(b.cargaPorEje);
