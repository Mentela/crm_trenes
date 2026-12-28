// Corregir un segmento en un ramal donde se corrió algún tramo (T1-517; REQ-RED-003 y REQ-RED-008 a REQ-RED-011). Reglas
// puras, sin base.
//
// Técnico 24.1.3: cambiar las progresivas mueve los números, no la vía. Las versiones de un segmento pueden estar en
// numeraciones distintas, y ahí el mismo número no es el mismo punto. Por eso se llevan todas, con el pedido, a una sola; se
// decide con la función de siempre (`decidirCorreccionDeSegmento`), y lo que cambia vuelve a la numeración de cada día. Queda
// como si se hubiera corregido antes de correr: si no, los días anteriores, que son los que congela el acta (contrato 5.4.2 y
// 9.6.7), dirían la clase de otra vía.
import { ErrorDeDominio } from "@crm/nucleo";
import { segmentoInvalido } from "./capas.ts";
import {
  type CapaDelInventario,
  COMO_SEGUIR,
  type CorreccionDeSegmento,
  type DatoDeSegmentoCorregido,
  decidirCorreccionDeSegmento,
  decidirInicioEnCadaNumeracion,
  exigirInicioSolo,
  type LoQueDijo,
  type PedidoDeCorreccionDeSegmento,
  type VersionDeSegmento,
  type VersionNueva,
} from "./correccionDeCapas.ts";
import { mismosKm, type Progresivas } from "./elementosEncima.ts";
import { extremosEnMetros, normalizarKm } from "./km.ts";
import {
  alReves,
  type CampoDeKm,
  comienzos,
  type Dias,
  diaDeLectura,
  enLaVia,
  enSuSentido,
  extremosEn,
  kmSeparados,
  leerEn,
  llevarKm,
  mismoSentido,
  type Numeraciones,
  porQueNoSeLlevan,
  seCorrio,
  sonIguales,
  traducirSegmento,
  unidos,
} from "./numeraciones.ts";
import { esFechaCivil, type FechaCivil, rigeEn } from "./vigencia.ts";

const CAMPOS = ["kmDesde", "kmHasta"] as const;
const esCampoDeKm = (campo: string): campo is CampoDeKm => campo === "kmDesde" || campo === "kmHasta";
const elOtro = (campo: CampoDeKm): CampoDeKm => (campo === "kmDesde" ? "kmHasta" : "kmDesde");
const soloKm = ({ kmDesde, kmHasta }: Progresivas): Progresivas => ({ kmDesde, kmHasta });

/** Lo que se pide, en la numeración de `dia`. */
type Pedido = {
  leida: VersionDeSegmento;
  km: Progresivas;
  dia: FechaCivil;
  /** Si esta otra corrección del mismo segmento se puede hacer: un 422 no manda a una que tampoco entra. */
  entra: (otro: PedidoDeCorreccionDeSegmento) => boolean;
};

/** Todas las versiones en la numeración de `base`, cada una en su sentido. Con `enLaVia`, la que ahí no se puede leer. */
const versionesEn = (n: Numeraciones, versiones: readonly VersionDeSegmento[], base: FechaCivil) =>
  enSuSentido(n, versiones).map((v): VersionDeSegmento => {
    const km = leerEn(n, v, v.vigenteDesde, base);
    return km ? { ...v, ...km, enLaVia: undefined } : { ...v, enLaVia: unidos(enLaVia(n, v, v.vigenteDesde)) };
  });

/** Los km pedidos en la numeración de `base`, y si ahí `kmDesde` es el que se leyó como `kmHasta`; `null` si no se leen. */
function pedidoEn(
  n: Numeraciones,
  { leida, km, dia }: Pedido,
  era: VersionDeSegmento,
  base: FechaCivil,
): { km: Progresivas; cruzados: boolean } | null {
  if (era.enLaVia) return null;
  const [estaba, van] = [traducirSegmento(n, leida, dia, base), traducirSegmento(n, km, dia, base)];
  if (!estaba || !van) return null;
  if (estaba.mismosExtremos && van.mismosExtremos) {
    const cruzados = sonIguales(estaba.km, alReves(era));
    return { km: cruzados ? alReves(van.km) : van.km, cruzados };
  }
  // Es la misma vía, con los tramos en otro orden: los extremos son el menor y el mayor. Si el pedido va para el mismo lado
  // que lo que se leyó, van para el mismo lado que la versión.
  if (base > dia) return null;
  const conserva = mismoSentido(km, leida) === mismoSentido(van.km, era);
  const suyos = conserva ? van.km : alReves(van.km);
  return { km: suyos, cruzados: !mismoSentido(km, suyos) };
}

/**
 * Lo mismo que `decidirCorreccionDeSegmento`, en un ramal que cambió de numeración. Los km del pedido se leen en la de hoy
 * si la versión leída rige hoy, y si no, en la de los últimos días en que rigió; con «cambio», en la del día desde el que
 * vale. Se decide en la primera numeración del segmento y, si ahí no se puede leer, en las que siguen. Rechaza (422) lo que en
 * ninguna se puede leer de una sola manera, y los km que algún día no son un solo pedazo de vía.
 */
export function decidirCorreccionEnCadaNumeracion(
  n: Numeraciones,
  versiones: readonly VersionDeSegmento[],
  pedido: PedidoDeCorreccionDeSegmento,
  donde: { capa: CapaDelInventario; linea: string },
  dicho: readonly LoQueDijo[],
  hoy: FechaCivil,
): CorreccionDeSegmento {
  const comoEstan = () =>
    decidirCorreccionDeSegmento(
      versiones,
      pedido,
      donde,
      dicho.map(({ enLaVia: _enLaVia, ...d }) => d),
    );
  // Si nada se corrió, un número es la misma vía todos los días.
  if (!seCorrio(n)) return comoEstan();
  if (pedido.inicio !== undefined) return decidirInicioEnCadaNumeracion(n, versiones, exigirInicioSolo(pedido));
  const leida = versiones.find((v) => v.versionId === pedido.versionId);
  const dia = pedido.caso === "cambio" ? pedido.vigenteDesde : leida && diaDeLectura(n, leida, hoy);
  // El pedido no vale: el error es el de siempre.
  if (!leida || !esFechaCivil(dia) || !rigeEn(leida, dia)) return comoEstan();
  const km = {
    kmDesde: normalizarKm(pedido.kmDesde ?? leida.kmDesde, "kmDesde"),
    kmHasta: normalizarKm(pedido.kmHasta ?? leida.kmHasta, "kmHasta"),
  };
  // Sin largo no hay nada que llevar: lo rechaza (422) la validación del segmento.
  if (km.kmDesde === km.kmHasta) return comoEstan();

  const entra = (otro: PedidoDeCorreccionDeSegmento) => {
    try {
      return decidirCorreccionEnCadaNumeracion(n, versiones, otro, donde, dicho, hoy) !== null;
    } catch (error) {
      if (error instanceof ErrorDeDominio) return false;
      throw error;
    }
  };
  const pide = { leida, km, dia, entra };
  const { vigenteDesde } = versiones[0] as VersionDeSegmento;
  for (const base of comienzos(n, { vigenteDesde, vigenteHasta: null })) {
    const plan = decidirEn(n, base, versiones, pedido, pide, donde, dicho);
    if (plan) return plan;
  }
  throw noSeLee(n, versiones, pedido, pide);
}

const campoPedido = (pedido: PedidoDeCorreccionDeSegmento) => (pedido.kmDesde === undefined ? "kmHasta" : "kmDesde");

function noSeLee(
  n: Numeraciones,
  versiones: readonly VersionDeSegmento[],
  pedido: PedidoDeCorreccionDeSegmento,
  pide: Pedido,
) {
  // En su propia numeración, la versión y el pedido se leen.
  const vigenteDesde = (versiones[0] as VersionDeSegmento).vigenteDesde;
  const base = comienzos(n, { vigenteDesde, vigenteHasta: null }).findLast((d) => d <= pide.dia) ?? vigenteDesde;
  const enteras = juntar(n, versiones, versionesEn(n, versiones, base), pedido.versionId);
  const era = enteras.find((v) => v.versionId === pedido.versionId) as Entera;
  const van = pedidoEn(n, pide, era, base);
  const mensaje =
    "El segmento tiene versiones de antes y de después de correr un tramo, y en ninguna numeración se las puede leer " +
    "todas como un solo pedazo de vía: no se sabe a qué días llega la corrección. " +
    [van && comoCambio(n, base, enteras, era, van.km, pedido, pide), COMO_SEGUIR].filter((x) => x).join(". ");
  return segmentoInvalido([{ campo: campoPedido(pedido), mensaje }]);
}

/**
 * Cómo se corrige sin tocar los días de antes de la versión: como «cambio» desde su primer día, que se admite porque el
 * extremo es el que traía la anterior. El que no compartían no es un cambio, y va aparte. `null` si no hay una anterior o si
 * así tampoco se puede.
 */
function comoCambio(
  n: Numeraciones,
  base: FechaCivil,
  enteras: readonly Entera[],
  era: Entera,
  van: Progresivas,
  { caso }: PedidoDeCorreccionDeSegmento,
  { entra }: Pedido,
): string | null {
  const dia = era.vigenteDesde;
  const anterior = enteras.find((v) => v.vigenteHasta === dia);
  if (caso === "cambio" || !anterior) return null;
  const comparten = CAMPOS.filter((c) => van[c] !== era[c] && (anterior.enLaVia || anterior[c] === era[c]));
  const primero = { ...soloKm(era), ...Object.fromEntries(comparten.map((c) => [c, van[c]])) };
  const [cambio, final] = [primero, van].map((km) => traducirSegmento(n, km, base, dia)?.km);
  if (comparten.length === 0 || !cambio || !final || !mismoSentido(primero, era)) return null;
  // Con los km para el mismo lado en que está guardada: si no, parecería que cambian los dos extremos.
  const guardada = era.partes[0] as VersionDeSegmento;
  const suyos = (km: Progresivas) => (mismoSentido(km, guardada) ? km : alReves(km));
  const rango = (km: Progresivas) => `del ${suyos(km).kmDesde} al ${suyos(km).kmHasta}`;
  if (!entra({ versionId: guardada.versionId, caso: "cambio", vigenteDesde: dia, ...suyos(cambio) })) return null;
  return (
    `Si los días de antes estaban bien, va como «cambio», desde el ${dia} y con los km de ese día: ${rango(cambio)}` +
    (sonIguales(primero, van) ? "" : `, y después, como «mal-cargado», ${rango(final)}`)
  );
}

/** Una versión en la numeración de `base`, con las que solo están aparte porque se corrió un tramo. */
type Entera = VersionDeSegmento & { partes: VersionDeSegmento[] };

/** Junta las versiones seguidas que en la misma numeración dicen lo mismo: las separó un corrimiento. */
function juntar(
  n: Numeraciones,
  versiones: readonly VersionDeSegmento[],
  enBase: readonly VersionDeSegmento[],
  versionId: string,
): Entera[] {
  const enteras: Entera[] = [];
  const dice = ({ via, kmDesde, kmHasta, valor }: VersionDeSegmento) => JSON.stringify([via, kmDesde, kmHasta, valor]);
  for (const [i, v] of enBase.entries()) {
    const parte = versiones[i] as VersionDeSegmento;
    const u = enteras.at(-1);
    const seCorrioAhi = n.some((tramo) => tramo.some((t, x) => x > 0 && t.vigenteDesde === v.vigenteDesde));
    if (u && seCorrioAhi && !u.enLaVia && !v.enLaVia && u.vigenteHasta === v.vigenteDesde && dice(u) === dice(v)) {
      u.vigenteHasta = v.vigenteHasta;
      u.partes.push(parte);
      if (v.versionId === versionId) u.versionId = versionId;
    } else enteras.push({ ...v, partes: [parte] });
  }
  return enteras;
}

/** La corrección, decidida en la numeración de `base`; `null` si ahí no se puede leer. */
function decidirEn(
  n: Numeraciones,
  base: FechaCivil,
  versiones: readonly VersionDeSegmento[],
  pedido: PedidoDeCorreccionDeSegmento,
  pide: Pedido,
  donde: { capa: CapaDelInventario; linea: string },
  dicho: readonly LoQueDijo[],
): CorreccionDeSegmento | null {
  const enteras = juntar(n, versiones, versionesEn(n, versiones, base), pedido.versionId);
  const eraLeida = enteras.find((v) => v.versionId === pedido.versionId) as Entera;
  const conKm = pedido.kmDesde !== undefined || pedido.kmHasta !== undefined;
  const van = conKm ? pedidoEn(n, pide, eraLeida, base) : null;
  if (conKm && !van) return null;
  const plan = decidirCorreccionDeSegmento(
    enteras,
    { ...pedido, ...van?.km },
    donde,
    dicho.map((d) => ({ ...d, enLaVia: unidos(d.enLaVia ?? enLaVia(n, d, d.desde)) })),
    (e) => unidos(enLaVia(n, e, base)),
  );
  const deKm = plan.corregidos.filter((c) => esCampoDeKm(c.campo));
  // Si no se puede leer una a la que le llegaría, no se sabe si le llega.
  if (plan.nuevas.some((v) => v.cambiaKm && v.enLaVia)) return null;

  let baja: CorreccionDeSegmento["baja"] = null;
  const reemplazadas: string[] = [];
  const nuevas: VersionNueva[] = [];
  const cambios: DatoDeSegmentoCorregido[] = [];
  const seDaVuelta = van !== null && !mismoSentido(eraLeida, van.km);
  // A una versión de antes no le tiene que llegar si sus días estaban bien.
  const salida = (v: Entera) =>
    (van && v.vigenteDesde < eraLeida.vigenteDesde && comoCambio(n, base, enteras, eraLeida, van.km, pedido, pide)) ||
    COMO_SEGUIR;
  for (const { corregida, campos, cambiaKm, ...nueva } of plan.nuevas.filter((p) => p.corregida)) {
    const estaba = enteras.find((v) => v.versionId === nueva.versionId) as Entera;
    for (const era of estaba.partes.filter((v) => v.vigenteHasta === null || nueva.vigenteDesde < v.vigenteHasta)) {
      const { versionId, vigenteHasta } = era;
      const vigenteDesde = [nueva.vigenteDesde, era.vigenteDesde].sort()[1] as FechaCivil;
      const corta = vigenteDesde > era.vigenteDesde;
      if (corta && vigenteHasta === null) baja = { versionId, vigenteHasta: vigenteDesde };
      else reemplazadas.push(versionId);
      if (corta && vigenteHasta !== null) {
        nuevas.push({ ...era, vigenteHasta: vigenteDesde, corregida: false, campos: [], cambiaKm: false });
      }
      const suya = { ...era, via: nueva.via, valor: nueva.valor, vigenteDesde, corregida, campos, cambiaKm };
      if (!cambiaKm) {
        nuevas.push(suya);
        continue;
      }
      // Un extremo pasó para el otro lado del que sigue igual: de los km que tenía esos días no queda ninguno.
      const alReves = nueva.kmDesde === nueva.kmHasta || !mismoSentido(estaba, nueva);
      if (alReves && !(seDaVuelta && mismosKm(estaba, eraLeida)))
        throw noLeQuedaVia(n, suya, pedido, pide, salida(estaba));
      const llevados = llevarKm(n, nueva, base, suya);
      if (llevados.partes.length !== 1 || porQueNoSeLlevan(llevados) !== null) {
        const pedidos = llevarKm(n, pide.km, pide.dia, suya);
        throw era === pide.leida && (pedidos.partes.length > 1 || porQueNoSeLlevan(pedidos) !== null)
          ? kmSeparados(campoPedido(pedido), pedidos, COMO_SEGUIR)
          : noLeQuedaVia(n, suya, pedido, pide, salida(estaba));
      }
      for (const suyos of llevados.partes[0]?.dias ?? []) {
        nuevas.push({ ...suya, ...suyos });
        cambios.push(...loQueCambio(n, base, estaba, nueva, suyos));
      }
    }
  }
  const conSuCampo = <C extends { campo: string }>(c: C): C =>
    van?.cruzados && esCampoDeKm(c.campo) ? { ...c, campo: elOtro(c.campo) } : c;
  return {
    corregidos: comoSePidio(plan.corregidos.map(conSuCampo), pide),
    baja,
    reemplazadas,
    nuevas,
    exigeActo: plan.exigeActo,
    ...(deKm.some((c) => comienzos(n, c).length > 1) && { kmPorNumeracion: enOrden(cambios.map(conSuCampo)) }),
  };
}

function noLeQuedaVia(
  n: Numeraciones,
  era: VersionDeSegmento,
  pedido: PedidoDeCorreccionDeSegmento,
  { km, dia }: Pedido,
  salida: string,
): ErrorDeDominio {
  const [desde, hasta] = extremosEnMetros(extremosEn(n, km, dia, era.vigenteDesde)).map((m) => m / 1000);
  const mensaje =
    `La corrección también llega a los días desde el ${era.vigenteDesde}, cuando el segmento iba del km ${era.kmDesde} al ` +
    `${era.kmHasta}. Con las progresivas de ese día los km pedidos son del ${desde} al ${hasta}, y el segmento no quedaría ` +
    `en un solo pedazo de vía. ${salida}`;
  return segmentoInvalido([{ campo: campoPedido(pedido), mensaje }]);
}

/** Los datos corregidos, con los km en la numeración y con los extremos del pedido. */
function comoSePidio(corregidos: DatoDeSegmentoCorregido[], { leida, km }: Pedido): DatoDeSegmentoCorregido[] {
  const deKm = corregidos.filter((c) => esCampoDeKm(c.campo));
  if (deKm.length === 0) return corregidos;
  const suyos = CAMPOS.filter((campo) => km[campo] !== leida[campo]).map((campo) => ({
    // Donde se juntan dos tramos, un extremo puede cambiar de número hoy y no en la numeración en que se decidió.
    ...(deKm.find((c) => c.campo === campo) ?? (deKm[0] as DatoDeSegmentoCorregido)),
    campo,
    anterior: leida[campo],
    valor: km[campo],
  }));
  const antes = corregidos.indexOf(deKm[0] as DatoDeSegmentoCorregido);
  return [...corregidos.slice(0, antes), ...suyos, ...corregidos.slice(antes + deKm.length)];
}

/** Los extremos que cambian en unos días, con los números de cada numeración. */
function loQueCambio(
  n: Numeraciones,
  base: FechaCivil,
  estaba: Progresivas,
  queda: Progresivas,
  dias: Progresivas & Dias,
): DatoDeSegmentoCorregido[] {
  const inicios = comienzos(n, dias);
  return inicios.flatMap((vigenteDesde, i) => {
    const antes = traducirSegmento(n, estaba, base, vigenteDesde);
    const despues = traducirSegmento(n, queda, base, vigenteDesde);
    const siguen = antes?.mismosExtremos && despues?.mismosExtremos;
    // Si cambia el orden de los tramos, se comparan el menor con el menor y el mayor con el mayor.
    const enSentido = (km: Progresivas) => (mismoSentido(km, queda) ? km : alReves(km));
    const era = siguen ? antes.km : enSentido(antes?.km ?? estaba);
    const va = siguen ? despues.km : enSentido(dias);
    return CAMPOS.filter((campo) => era[campo] !== va[campo]).map((campo) => ({
      ...{ campo, anterior: era[campo], valor: va[campo] },
      ...{ vigenteDesde, vigenteHasta: inicios[i + 1] ?? dias.vigenteHasta },
    }));
  });
}

/** Por extremo y por día, juntando los días seguidos en que dice lo mismo. */
function enOrden(cambios: readonly DatoDeSegmentoCorregido[]): DatoDeSegmentoCorregido[] {
  const juntos: DatoDeSegmentoCorregido[] = [];
  for (const c of CAMPOS.flatMap((campo) => cambios.filter((x) => x.campo === campo))) {
    const u = juntos.at(-1);
    const sigue = u?.campo === c.campo && u.vigenteHasta === c.vigenteDesde;
    if (u && sigue && u.anterior === c.anterior && u.valor === c.valor) u.vigenteHasta = c.vigenteHasta;
    else juntos.push({ ...c });
  }
  return juntos;
}
