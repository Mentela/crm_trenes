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
  type KmLlevados,
  kmSeparados,
  leerEn,
  llevarKm,
  menos,
  mismoSentido,
  type Numeraciones,
  porQueNoSeLlevan,
  seCorrio,
  sonIguales,
  traducirSegmento,
  unidos,
} from "./numeraciones.ts";
import { bordesAdentro } from "./particionDeSegmento.ts";
import { esFechaCivil, type FechaCivil, rigeEn } from "./vigencia.ts";

const CAMPOS = ["kmDesde", "kmHasta"] as const;
const esCampoDeKm = (campo: string): campo is CampoDeKm => campo === "kmDesde" || campo === "kmHasta";
const elOtro = (campo: CampoDeKm): CampoDeKm => (campo === "kmDesde" ? "kmHasta" : "kmDesde");
/** Los extremos que cambian de unos km a otros. */
const cambian = (era: Progresivas, va: Progresivas) => CAMPOS.filter((campo) => era[campo] !== va[campo]);
const soloKm = ({ kmDesde, kmHasta }: Progresivas): Progresivas => ({ kmDesde, kmHasta });

/** Otra corrección del mismo segmento, según cómo lo dejaron las que van antes. */
type OtroPedido = (versiones: readonly VersionDeSegmento[]) => PedidoDeCorreccionDeSegmento;

/** Lo que se pide, en la numeración de `dia`. */
type Pedido = {
  leida: VersionDeSegmento;
  km: Progresivas;
  dia: FechaCivil;
  /**
   * Cómo quedaría el segmento con estas otras correcciones, una después de la otra; `null` si alguna no se puede: un 422 no
   * manda a una que tampoco entra.
   */
  ensayar: (otras: readonly OtroPedido[]) => readonly VersionDeSegmento[] | null;
  /** En la numeración de qué día se leen los km de una versión mal cargada. */
  seLee: (v: VersionDeSegmento) => FechaCivil;
};

/** Las versiones después de una corrección, sin guardarla. */
const conCorreccion = (versiones: readonly VersionDeSegmento[], plan: CorreccionDeSegmento): VersionDeSegmento[] =>
  [
    ...versiones
      .filter((v) => !plan.reemplazadas.includes(v.versionId))
      .map((v) => (plan.baja?.versionId === v.versionId ? { ...v, vigenteHasta: plan.baja.vigenteHasta } : v)),
    ...plan.nuevas.map((v) => ({ ...v, versionId: `${v.versionId}/${v.vigenteDesde}` })),
  ].sort((a, b) => (a.vigenteDesde < b.vigenteDesde ? -1 : 1));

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
  // Donde se juntan dos tramos, el mismo número es un punto antes de invertir uno y otro después. Si se pidió un solo
  // extremo y la misma vía sale cambiando uno solo, es ese: el otro no se pidió.
  const [pedido, otroPedido] = cambian(leida, km);
  if (pedido && !otroPedido && base <= dia) {
    for (const suyos of [van.km, alReves(van.km)]) {
      const [campo, otro] = cambian(era, suyos);
      if (campo && !otro) return { km: suyos, cruzados: campo !== pedido };
    }
  }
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
  /** En un ensayo no se busca cómo seguir después de un 422. */
  ensayo = false,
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

  const ensayar: Pedido["ensayar"] = (otras) => {
    if (ensayo) return null;
    try {
      return otras.reduce<readonly VersionDeSegmento[]>(
        (vs, otra) => conCorreccion(vs, decidirCorreccionEnCadaNumeracion(n, vs, otra(vs), donde, dicho, hoy, true)),
        versiones,
      );
    } catch (error) {
      if (error instanceof ErrorDeDominio) return null;
      throw error;
    }
  };
  const pide = { leida, km, dia, ensayar, seLee: (v: VersionDeSegmento) => diaDeLectura(n, v, hoy) };
  const { vigenteDesde } = versiones[0] as VersionDeSegmento;
  for (const base of comienzos(n, { vigenteDesde, vigenteHasta: null })) {
    const plan = decidirEn(n, base, versiones, pedido, pide, donde, dicho);
    if (plan) return plan;
  }
  throw noSeLee(n, versiones, pedido, pide);
}

const SEPARARLOS =
  "Terminan en el mismo punto de la vía que la versión que se corrige. Si estaban bien, antes hay que separarlos con un " +
  "«cambio» a un km de paso, desde el día en que empieza la que se corrige y desde el día en que empieza la que sigue";

/** `COMO_SEGUIR`, con los km donde se juntan los tramos, en los de lo que se leyó y se pidió. */
function comoCortarlo(n: Numeraciones, { leida, km, dia }: Pedido): string {
  const suyos = [leida.kmDesde, leida.kmHasta, km.kmDesde, km.kmHasta];
  const bordes = bordesAdentro(n, { kmDesde: Math.min(...suyos), kmHasta: Math.max(...suyos) }, dia);
  return bordes.length === 0 ? COMO_SEGUIR : COMO_SEGUIR.replace("ahí", `en el km ${bordes.join(" o en el ")}`);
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
  const susDias = {
    vigenteDesde: pedido.caso === "cambio" ? pide.dia : era.vigenteDesde,
    vigenteHasta: era.vigenteHasta,
  };
  const pedidos = llevarKm(n, pide.km, pide.dia, susDias);
  if (pedidos.partes.length > 1) return kmSeparados(campoPedido(pedido), pedidos, COMO_SEGUIR);
  const mensaje =
    "El segmento tiene versiones de antes y de después de correr un tramo, y en ninguna numeración se las puede leer " +
    "todas como un solo pedazo de vía: no se sabe a qué días llega la corrección. " +
    [van && comoCambio(n, base, enteras, era, van.km, pedido, pide), comoCortarlo(n, pide)].filter((x) => x).join(". ");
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
  { ensayar, seLee }: Pedido,
): string | null {
  const dia = era.vigenteDesde;
  const anterior = enteras.find((v) => v.vigenteHasta === dia);
  if (caso === "cambio" || !anterior) return null;
  const comparten = CAMPOS.filter((c) => van[c] !== era[c] && (anterior.enLaVia || anterior[c] === era[c]));
  const primero = { ...soloKm(era), ...Object.fromEntries(comparten.map((c) => [c, van[c]])) };
  const cambio = traducirSegmento(n, primero, base, dia)?.km;
  if (comparten.length === 0 || !cambio || !mismoSentido(primero, era)) return null;
  // Con los km para el mismo lado en que está guardada: si no, parecería que cambian los dos extremos.
  const guardada = era.partes[0] as VersionDeSegmento;
  const suyos = (km: Progresivas) => (mismoSentido(km, guardada) ? km : alReves(km));
  const rango = (km: Progresivas) => `del ${suyos(km).kmDesde} al ${suyos(km).kmHasta}`;
  const comoCambia = { versionId: guardada.versionId, caso: "cambio", vigenteDesde: dia, ...suyos(cambio) } as const;
  // El segundo paso se lee en la numeración de la versión que deja el primero, que puede ser la de días más nuevos.
  const cambiada = ensayar([() => comoCambia])?.find((v) => v.vigenteDesde === dia);
  const final = cambiada && traducirSegmento(n, van, base, seLee(cambiada))?.km;
  if (!final) return null;
  return (
    `Si los días de antes estaban bien, va como «cambio», desde el ${dia} y con los km de ese día: ${rango(cambio)}` +
    (sonIguales(primero, van) ? "" : `, y después, como «mal-cargado», ${rango(final)}`)
  );
}

/**
 * Cómo se corrige si los días de otra versión, desde `dia`, estaban bien y terminan en el mismo punto: con un km de paso se
 * los separa, y así la corrección no les llega. Si son los de después, el paso va en ellos y al final vuelven al km que
 * tenían; si son los de antes, va en la versión que se corrige. `null` si así tampoco se puede o si esos días cambian.
 */
function conUnKmDePaso(
  n: Numeraciones,
  versiones: readonly VersionDeSegmento[],
  dia: FechaCivil,
  pedido: PedidoDeCorreccionDeSegmento,
  { km, dia: leidoEl, ensayar }: Pedido,
  losDe: "antes" | "despues",
): string | null {
  const v = versiones.find((x) => x.vigenteDesde === dia) as VersionDeSegmento;
  const el = (vs: readonly VersionDeSegmento[], d: FechaCivil) => vs.find((x) => rigeEn(x, d)) as VersionDeSegmento;
  const via = (x: VersionDeSegmento) => unidos(enLaVia(n, x, x.vigenteDesde)).join();
  const bien = (vs: readonly VersionDeSegmento[]) =>
    unidos(enLaVia(n, el(vs, leidoEl), leidoEl)).join() === unidos(enLaVia(n, km, leidoEl)).join() &&
    [...versiones, ...vs]
      .map((x) => x.vigenteDesde)
      .filter((d) => (losDe === "antes" ? d < dia : dia <= d))
      .every((d) => via(el(vs, d)) === via(el(versiones, d)));
  const largo = v.kmHasta - v.kmDesde;
  const paso = normalizarKm(Math.min(1, Math.abs(largo) / 4)) * Math.sign(largo);
  const [masDesde, menosHasta] = [normalizarKm(v.kmDesde + paso), normalizarKm(v.kmHasta - paso)];
  // Un paso de un kilómetro o, si el segmento no queda en un solo pedazo, hasta donde se juntan dos tramos.
  const bordes = bordesAdentro(n, v, dia);
  const pasos = [
    ...[masDesde, ...bordes].map((kmDesde) => ({ ...soloKm(v), kmDesde })),
    ...[menosHasta, ...bordes].map((kmHasta) => ({ ...soloKm(v), kmHasta })),
    { kmDesde: masDesde, kmHasta: menosHasta },
  ];
  for (const dePaso of pasos) {
    const mal = (d: FechaCivil, van: Progresivas) => (vs: readonly VersionDeSegmento[]) =>
      ({ versionId: el(vs, d).versionId, caso: "mal-cargado", ...soloKm(van) }) as const;
    const quedan = ensayar([
      () => ({ versionId: v.versionId, caso: "cambio", vigenteDesde: dia, ...dePaso }),
      ...(losDe === "antes" ? [mal(leidoEl, km)] : [() => pedido, mal(dia, v)]),
    ]);
    if (!quedan || !bien(quedan)) continue;
    const primero = `un «cambio» desde el ${dia}, del ${dePaso.kmDesde} al ${dePaso.kmHasta}, que es solo de paso`;
    return losDe === "antes"
      ? `Si los días de antes estaban bien, va en dos pasos: ${primero}, y después la versión que rige el ${leidoEl}, como ` +
          `«mal-cargado», del ${km.kmDesde} al ${km.kmHasta}`
      : `Si los días desde el ${dia} estaban bien, va en tres pasos: ${primero}; después esta misma corrección, y al final ` +
          `la versión que empieza el ${dia}, como «mal-cargado», del ${v.kmDesde} al ${v.kmHasta}`;
  }
  return null;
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
  // A una versión de antes, o de después, no le tiene que llegar si sus días estaban bien.
  const salida = (v: Entera, siNo = SEPARARLOS) => {
    if (!van || v === eraLeida) return COMO_SEGUIR;
    const { vigenteDesde } = eraLeida;
    const porPaso =
      v.vigenteDesde > vigenteDesde
        ? conUnKmDePaso(n, versiones, v.vigenteDesde, pedido, pide, "despues")
        : (comoCambio(n, base, enteras, eraLeida, van.km, pedido, pide) ??
          (pedido.caso === "cambio" ? null : conUnKmDePaso(n, versiones, vigenteDesde, pedido, pide, "antes")));
    return porPaso ?? siNo;
  };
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
      const alReves = !mismoSentido(estaba, nueva);
      const sinLargo = nueva.kmDesde === nueva.kmHasta;
      if (sinLargo || (alReves && !(seDaVuelta && mismosKm(estaba, eraLeida))))
        throw noLeQuedaVia(n, suya, pedido, pide, salida(estaba));
      const llevados = llevarKm(n, nueva, base, suya);
      if (llevados.partes.length !== 1 || porQueNoSeLlevan(llevados) !== null) {
        const pedidos = llevarKm(n, pide.km, pide.dia, suya);
        throw era === pide.leida && (pedidos.partes.length > 1 || porQueNoSeLlevan(pedidos) !== null)
          ? kmSeparados(campoPedido(pedido), pedidos, COMO_SEGUIR)
          : quedaSeparado(llevados, pedido, salida(estaba, COMO_SEGUIR));
      }
      for (const suyos of llevados.partes[0]?.dias ?? []) {
        nuevas.push({ ...suya, ...suyos });
        cambios.push(...loQueCambio(n, base, estaba, nueva, suyos));
      }
    }
  }
  if (van) exigirSoloLoPedido(n, base, { enteras, eraLeida, va: van.km, nuevas: plan.nuevas }, pedido, pide, salida);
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

/** El segmento quedaría en pedazos separados: desde qué día y de qué km a qué km va cada uno, que es donde se corta. */
function quedaSeparado(llevados: KmLlevados, pedido: PedidoDeCorreccionDeSegmento, salida: string): ErrorDeDominio {
  const { partes, separadosDesde } = llevados;
  const pedazos = partes.map(({ dias }) => {
    const ese = dias.findLast((d) => d.vigenteDesde <= (separadosDesde ?? d.vigenteDesde)) ?? dias[0];
    const [desde, hasta] = extremosEnMetros(ese as Progresivas).map((m) => m / 1000);
    return `del ${desde} al ${hasta}`;
  });
  const mensaje =
    porQueNoSeLlevan(llevados) ??
    `La corrección también llega a los días desde el ${separadosDesde}. Con las progresivas de ese día, el segmento ` +
      `quedaría en pedazos separados: ${pedazos.join(" y ")}`;
  return segmentoInvalido([{ campo: campoPedido(pedido), mensaje: `${mensaje}. ${salida}` }]);
}

/**
 * Contrato 5.4.2 y 9.6.7: a los días de otra versión no les puede llegar un km que nadie pidió, porque el acta los congela.
 * Si se pidió un solo extremo, a las demás versiones solo se les agrega vía que el pedido agrega, y solo se les saca la que
 * el pedido saca. No pasa si en la numeración en que se decide cambian los dos y la otra comparte solo uno (422).
 */
function exigirSoloLoPedido(
  n: Numeraciones,
  base: FechaCivil,
  que: { enteras: readonly Entera[]; eraLeida: Entera; va: Progresivas; nuevas: readonly VersionNueva[] },
  pedido: PedidoDeCorreccionDeSegmento,
  { leida, km }: Pedido,
  salida: (v: Entera) => string,
): void {
  if (cambian(leida, km).length !== 1 || cambian(que.eraLeida, que.va).length !== 2) return;
  const via = (k: Progresivas) => unidos(enLaVia(n, k, base));
  const [era, va] = [via(que.eraLeida), via(que.va)];
  for (const nueva of que.nuevas.filter((v) => v.cambiaKm && v.versionId !== que.eraLeida.versionId)) {
    const otra = que.enteras.find((v) => v.versionId === nueva.versionId) as Entera;
    const [suya, queda] = [via(otra), via(nueva)];
    const deMas = [...menos(menos(queda, suya), menos(va, era)), ...menos(menos(suya, queda), menos(era, va))];
    if (deMas.length === 0) continue;
    const desde = nueva.vigenteDesde;
    const enSusKm = (k: Progresivas) => {
      const [a, b] = extremosEnMetros(extremosEn(n, k, base, desde)).map((m) => m / 1000);
      return `del ${a} al ${b}`;
    };
    const mensaje =
      `Se pidió un solo extremo, pero con las progresivas del ${base} cambian los dos, y a los días desde el ${desde} les ` +
      `llegarían km que no se pidieron: irían ${enSusKm(nueva)} y no ${enSusKm(otra)}. `;
    throw segmentoInvalido([{ campo: campoPedido(pedido), mensaje: mensaje + salida(otra) }]);
  }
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
    const enPuntos = siguen ? despues.km : enSentido(dias);
    // Si en el borde de dos tramos cambian los dos números y la misma vía sale cambiando uno, es ese, como está guardada.
    const va =
      cambian(era, enPuntos).length === 2 && cambian(era, alReves(enPuntos)).length === 1
        ? alReves(enPuntos)
        : enPuntos;
    return cambian(era, va).map((campo) => ({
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
