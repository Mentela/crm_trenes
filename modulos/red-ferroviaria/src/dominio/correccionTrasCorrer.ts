// Corregir un segmento en un ramal donde se corrió algún tramo (T1-517; REQ-RED-003 y REQ-RED-008 a REQ-RED-011). Reglas
// puras, sin base.
//
// Técnico 24.1.3: cambiar las progresivas mueve los números, no la vía. Las versiones de un segmento pueden estar en
// numeraciones distintas, y ahí el mismo número no es el mismo punto. Por eso se llevan todas, con el pedido, a una sola; se
// decide con la función de siempre (`decidirCorreccionDeSegmento`), y lo que cambia vuelve a la numeración de cada día. Queda
// como si se hubiera corregido antes de correr: si no, los días anteriores, que son los que congela el acta (contrato 5.4.2 y
// 9.6.7), dirían la clase de otra vía.
import { ErrorDeDominio } from "@crm/nucleo";
import {
  CAMPOS,
  type Corregida,
  cambian,
  conLaAnteriorEnSentido,
  conLasDeOtrosPuntos,
  conLasIguales,
  type Entera,
  elOtro,
  enterasEn,
  lasQueLoImpiden,
} from "./alcanceDeUnaCorreccion.ts";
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
  extremosEn,
  type KmDeUnosDias,
  type KmLlevados,
  kmDeLaVia,
  kmSeparados,
  llevarKm,
  menos,
  mismoSentido,
  type Numeraciones,
  porQueNoSeLlevan,
  seCorrio,
  seInvirtio,
  soloDeTramos,
  sonIguales,
  traducirSegmento,
  unidos,
} from "./numeraciones.ts";
import { bordesAdentro } from "./particionDeSegmento.ts";
import { type Pedido as PedidoLeido, pasosPara } from "./pasosDeUnaCorreccion.ts";
import { lasQueCambianOQuedanAtras } from "./versionesQueNoSeCorrigen.ts";
import { esFechaCivil, type FechaCivil, rigeEn } from "./vigencia.ts";

/** Lo que se pide, y los pasos con que se puede guardar si de una vez no se puede. En un ensayo no se buscan. */
type Pedido = PedidoLeido & {
  pasos: (base: FechaCivil, que: Parameters<typeof pasosPara>[2]) => string | null;
  /** Qué se dice si no hay pasos: por qué no se puede guardar lo pedido, como el segmento que ya está en esos km, o `siNo`. */
  sinPasos: (corregida: Corregida, siNo?: string) => string;
};

/**
 * Los controles con que se guarda una corrección, sin guardarla: tira el mismo error o dice si pide el acto. Los pasos que se
 * indican pasan por ellos.
 */
export type ControlDelGuardado = (plan: CorreccionDeSegmento) => boolean;

const esCampoDeKm = (campo: string): campo is CampoDeKm => campo === "kmDesde" || campo === "kmHasta";

/**
 * Las versiones después de una corrección, sin guardarla. Cada una sigue siendo la misma que la anterior si lo era y la
 * corrección llegó a las dos o a ninguna, o si las separó la corrección misma.
 */
function conCorreccion(versiones: readonly VersionDeSegmento[], plan: CorreccionDeSegmento): VersionDeSegmento[] {
  const quedan = [
    ...versiones
      .filter((v) => !plan.reemplazadas.includes(v.versionId))
      .map((v) => ({
        ...(plan.baja?.versionId === v.versionId ? { ...v, vigenteHasta: plan.baja.vigenteHasta } : v),
        era: v,
        corregida: false,
      })),
    ...plan.nuevas.map((v) => ({
      ...v,
      era: versiones.find((x) => x.versionId === v.versionId) as VersionDeSegmento,
      versionId: `${v.versionId}/${v.vigenteDesde}`,
    })),
  ].sort((a, b) => (a.vigenteDesde < b.vigenteDesde ? -1 : 1));
  return quedan.map(({ era, corregida, ...v }, i) => {
    const anterior = quedan[i - 1];
    const eraLaMisma = anterior?.era === era || era.mismaCarga === true;
    return { ...v, mismaCarga: anterior?.corregida === corregida && eraLaMisma };
  });
}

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
  controlar: ControlDelGuardado = () => false,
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

  const ensayar = (vs: readonly VersionDeSegmento[], otra: typeof pedido) => {
    try {
      const plan = decidirCorreccionEnCadaNumeracion(n, vs, otra, donde, dicho, hoy, controlar, true);
      const pideActo = controlar(plan);
      return { versiones: conCorreccion(vs, plan), pideActo: pideActo || plan.exigeActo !== null };
    } catch (error) {
      if (error instanceof ErrorDeDominio) return null;
      throw error;
    }
  };
  /** Por qué lo pedido no se puede guardar aunque a otra versión no le llegue; `null` si se puede. */
  const porQueNoEntra = ({ desde, era }: Corregida): string | null => {
    const dias = llevarKm(n, km, dia, { vigenteDesde: desde, vigenteHasta: era.vigenteHasta }).partes[0]?.dias ?? [];
    const nuevas = dias.map((d) => ({ ...leida, ...d, corregida: true, campos: [], cambiaKm: true }));
    try {
      controlar({ corregidos: [], baja: null, reemplazadas: [], nuevas, exigeActo: null });
      return null;
    } catch (error) {
      if (error instanceof ErrorDeDominio) return error.message;
      throw error;
    }
  };
  const pide: Pedido = {
    leida,
    km,
    dia,
    pasos: (base, que) =>
      ensayo || porQueNoEntra(que.corregida) ? null : pasosPara(n, base, que, versiones, pedido, pide, ensayar),
    sinPasos: (corregida, siNo = SIN_PASOS) => {
      const porque = ensayo ? null : porQueNoEntra(corregida);
      return porque ? `${SIN_PASOS}: ${porque.charAt(0).toLowerCase()}${porque.slice(1)}` : siNo;
    },
    seLee: (v: VersionDeSegmento) => diaDeLectura(n, v, hoy),
  };
  const { vigenteDesde } = versiones[0] as VersionDeSegmento;
  const bases = comienzos(n, { vigenteDesde, vigenteHasta: null });
  // Con un tramo invertido, primero donde cambian los mismos extremos que se pidieron: en otra pueden parecer más.
  let porque: ErrorDeDominio | null = null;
  for (const soloLosPedidos of seInvirtio(n) ? [true, false] : [false]) {
    for (const base of bases) {
      const plan = decidirEn(n, base, versiones, pedido, pide, donde, dicho, soloLosPedidos);
      if (plan instanceof ErrorDeDominio) porque ??= plan;
      else if (plan) {
        if (seInvirtio(n) && (pedido.kmDesde !== undefined || pedido.kmHasta !== undefined)) {
          for (const otra of bases) exigirQueNoLesLlegue(n, otra, versiones, pedido, pide);
          exigirQueNingunaQuedeMal(n, bases, versiones, pedido, pide, plan);
        }
        return plan;
      }
    }
  }
  throw porque ?? noSeLee(n, versiones, pedido, pide);
}

/** Los pasos que no se pudieron ensayar enteros no se indican. */
const SIN_PASOS =
  "No se guardó nada, y el sistema no encontró pasos seguros para hacer esta corrección sin cambiar los demás días";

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
  const inicios = comienzos(n, { vigenteDesde, vigenteHasta: null });
  const base = inicios.findLast((d) => d <= pide.dia) ?? vigenteDesde;
  const suyas = enterasEn(n, versiones, base, pedido.versionId);
  const era = suyas.find((v) => v.versionId === pedido.versionId) as Entera;
  const van = pedidoEn(n, pide, era, base);
  const corregida = loCorregido(n, era, pedido, pide);
  const enteras = conLasDeOtrosPuntos(n, suyas, pide);
  const pedidos = llevarKm(n, pide.km, pide.dia, { vigenteDesde: corregida.desde, vigenteHasta: era.vigenteHasta });
  if (pedidos.partes.length > 1) return kmSeparados(campoPedido(pedido), pedidos, COMO_SEGUIR);
  // El primer día en que lo que se lee de un lado no se puede leer del otro.
  const leidos = [...versiones.map((v) => ({ km: v, dia: v.vigenteDesde })), pide];
  const seLeeIgual = (d: FechaCivil, i: number) =>
    leidos.every(({ km, dia }) => {
      const [a, b] = dia < d ? [dia, d] : [dia, inicios[i] as FechaCivil];
      return traducirSegmento(n, km, a, b)?.mismosExtremos === true;
    });
  const desde = inicios.slice(1).find((d, i) => !seLeeIgual(d, i)) ?? base;
  const cual = enteras.length > 1 ? "todas las versiones del segmento" : "el segmento y los km pedidos";
  const mensaje =
    `Por las progresivas que rigen desde el ${desde}, en ninguna numeración se puede leer ${cual} como un solo pedazo de ` +
    "vía: no se sabe a qué días llega la corrección. " +
    (pide.sinPasos(corregida, "") ||
      [van && pide.pasos(base, { enteras, corregida, van: van.km }), comoCortarlo(n, pide)]
        .filter((x) => x)
        .join(". "));
  return segmentoInvalido([{ campo: campoPedido(pedido), mensaje }]);
}

/** La versión que se corrige, desde el día en que vale lo pedido. */
const loCorregido = (
  n: Numeraciones,
  era: Entera,
  { caso }: PedidoDeCorreccionDeSegmento,
  { leida, km, dia }: Pedido,
): Corregida => ({
  era,
  desde: caso === "cambio" ? dia : era.vigenteDesde,
  seLeeDesde: caso === "cambio" ? leida.vigenteDesde : era.vigenteDesde,
  pedida: unidos(enLaVia(n, km, dia)),
});

/**
 * Contrato 5.4.2 y 9.6.7: la corrección le llegaría a otra versión y entre las dos se invirtió un tramo, así que no se sabe
 * cuál de sus puntas es cada una. Dice cuáles son, con sus días y sus km, y cómo seguir.
 */
function leLlegaria(
  otras: readonly Entera[],
  pedido: PedidoDeCorreccionDeSegmento,
  corregida: Corregida,
  pasos: string | null,
  sinPasos: Pedido["sinPasos"],
  enElMedio = true,
) {
  const cuales = otras.map(({ partes, vigenteDesde, vigenteHasta }) => {
    const [{ kmDesde, kmHasta }] = partes as [VersionDeSegmento];
    const hasta = vigenteHasta === null ? "" : ` hasta el ${vigenteHasta}`;
    return `la que rige desde el ${vigenteDesde}${hasta}, del km ${kmDesde} al ${kmHasta}`;
  });
  const porque = enElMedio
    ? "Entre sus días y los que se corrigen se invirtió un tramo, y no se sabe cuál de sus extremos es el que se corrige."
    : "Terminan en el mismo km, pero el ramal tiene un tramo invertido y con las progresivas de otros días no terminan en " +
      "el mismo: no se sabe si también se corrige.";
  const mensaje =
    `La corrección también le llegaría a otra versión del segmento: ${cuales.join("; y ")}. ${porque} ` +
    (pasos === null ? sinPasos(corregida) : `${pasos}. Si esos días también estaban mal, se corrigen después, aparte`);
  return segmentoInvalido([{ campo: campoPedido(pedido), mensaje }]);
}

/** Rechaza (422) si, en la numeración de `base`, le llegaría a otra versión con una inversión en el medio. */
function exigirQueNoLesLlegue(
  n: Numeraciones,
  base: FechaCivil,
  versiones: readonly VersionDeSegmento[],
  pedido: PedidoDeCorreccionDeSegmento,
  pide: Pedido,
): void {
  const suyas = enterasEn(n, versiones, base, pedido.versionId);
  const era = suyas.find((v) => v.versionId === pedido.versionId) as Entera;
  const corregida = loCorregido(n, era, pedido, pide);
  const van = pedidoEn(n, pide, era, base);
  if (!van || cambian(era, van.km).length <= cambian(pide.leida, pide.km).length) return;
  const enteras = conLasDeOtrosPuntos(n, suyas, pide);
  const otras = lasQueLoImpiden(n, enteras, corregida, van.km, { soloDespues: pedido.caso === "cambio", deMas: true });
  if (otras.length === 0) return;
  const suyos = llevarKm(n, pide.km, pide.dia, { vigenteDesde: corregida.desde, vigenteHasta: era.vigenteHasta });
  if (suyos.partes.length > 1 || porQueNoSeLlevan(suyos) !== null)
    throw kmSeparados(campoPedido(pedido), suyos, COMO_SEGUIR);
  throw leLlegaria(otras, pedido, corregida, pide.pasos(base, { enteras, corregida, van: van.km }), pide.sinPasos);
}

/**
 * Rechaza (422) si, como quedaría el segmento, con una inversión en el medio otra versión cambia, o termina en el punto que se
 * corrige y queda como estaba (T1-556). También sin una en el medio, si el día en que se juntan es el mismo extremo de las dos.
 */
function exigirQueNingunaQuedeMal(
  n: Numeraciones,
  bases: readonly FechaCivil[],
  versiones: readonly VersionDeSegmento[],
  pedido: PedidoDeCorreccionDeSegmento,
  pide: Pedido,
  plan: CorreccionDeSegmento,
): void {
  const enterasDe = (dia: FechaCivil) => {
    const suyas = enterasEn(n, versiones, dia, pedido.versionId);
    const era = suyas.find((v) => v.versionId === pedido.versionId) as Entera;
    const van = pedidoEn(n, pide, era, dia);
    return { suyas, corregida: loCorregido(n, era, pedido, pide), van: van?.km };
  };
  const enPrimera = enterasDe(bases[0] as FechaCivil);
  const { suyas, corregida } = enPrimera;
  const mal = lasQueCambianOQuedanAtras(n, suyas, corregida, pide, plan.nuevas, {
    soloDespues: pedido.caso === "cambio",
  });
  const [primera] = mal;
  if (!primera) return;
  const suyos = llevarKm(n, pide.km, pide.dia, {
    vigenteDesde: corregida.desde,
    vigenteHasta: corregida.era.vigenteHasta,
  });
  if (suyos.partes.length > 1 || porQueNoSeLlevan(suyos) !== null)
    throw kmSeparados(campoPedido(pedido), suyos, COMO_SEGUIR);
  // Los pasos se buscan en la numeración en que se ve que terminan en el mismo punto o, si ahí no se leen, en la del pedido.
  const impiden = mal.map(({ otra }) => otra.vigenteDesde);
  let pasos: string | null = null;
  for (const dia of new Set([primera.seVe, pide.dia])) {
    const ahi = enterasDe(dia);
    if (!ahi.van || pasos !== null) continue;
    const enteras = conLasDeOtrosPuntos(n, ahi.suyas, pide);
    pasos = pide.pasos(dia, { enteras, corregida: ahi.corregida, van: ahi.van, impiden });
  }
  const otras = mal.map(({ otra }) => otra);
  const enElMedio = mal.some((m) => m.enElMedio);
  throw leLlegaria(otras, pedido, corregida, pasos, pide.sinPasos, enElMedio);
}

/**
 * La corrección, decidida en la numeración de `base`; `null` si ahí no se puede leer, y un error si lo que no va seguido
 * desde ahí es la versión que se corrige: en otra puede ir.
 */
function decidirEn(
  n: Numeraciones,
  base: FechaCivil,
  versiones: readonly VersionDeSegmento[],
  pedido: PedidoDeCorreccionDeSegmento,
  pide: Pedido,
  donde: { capa: CapaDelInventario; linea: string },
  dicho: readonly LoQueDijo[],
  soloLosPedidos: boolean,
): CorreccionDeSegmento | ErrorDeDominio | null {
  const laLeida = (de: readonly Entera[]) => de.find((v) => v.versionId === pedido.versionId) as Entera;
  const suyas = enterasEn(n, versiones, base, pedido.versionId);
  const corregida = loCorregido(n, laLeida(suyas), pedido, pide);
  const propias = conLasDeOtrosPuntos(n, suyas, pide);
  const enteras = conLasIguales(n, propias, pedido.versionId);
  const eraLeida = laLeida(enteras);
  const conKm = pedido.kmDesde !== undefined || pedido.kmHasta !== undefined;
  const van = conKm ? pedidoEn(n, pide, eraLeida, base) : null;
  if (conKm && !van) return null;
  if (soloLosPedidos && van && cambian(eraLeida, van.km).length > cambian(pide.leida, pide.km).length) return null;
  const pasos = () => van && pide.pasos(base, { enteras: propias, corregida, van: van.km });
  const plan = decidirCorreccionDeSegmento(
    van && pedido.caso === "cambio" ? conLaAnteriorEnSentido(n, enteras, corregida, van.km, pide) : enteras,
    { ...pedido, ...van?.km },
    donde,
    dicho.map((d) => ({ ...d, enLaVia: unidos(d.enLaVia ?? enLaVia(n, d, d.desde)) })),
    (e) => unidos(enLaVia(n, e, base)),
  );
  if (van) {
    const otras = lasQueLoImpiden(n, propias, corregida, van.km, { soloDespues: pedido.caso === "cambio" });
    if (otras.length > 0) {
      const dias = { vigenteDesde: corregida.desde, vigenteHasta: corregida.era.vigenteHasta };
      const suyos = llevarKm(n, pide.km, pide.dia, dias);
      if (suyos.partes.length > 1 || porQueNoSeLlevan(suyos) !== null)
        throw kmSeparados(campoPedido(pedido), suyos, COMO_SEGUIR);
      throw leLlegaria(otras, pedido, corregida, pasos(), pide.sinPasos);
    }
  }
  const deKm = plan.corregidos.filter((c) => esCampoDeKm(c.campo));
  // Si no se puede leer una a la que le llegaría, no se sabe si le llega.
  if (plan.nuevas.some((v) => v.cambiaKm && v.enLaVia && !v.enOtrosPuntos)) return null;

  let baja: CorreccionDeSegmento["baja"] = null;
  const reemplazadas: string[] = [];
  const nuevas: VersionNueva[] = [];
  const cambios: DatoDeSegmentoCorregido[] = [];
  const seDaVuelta = van !== null && !mismoSentido(eraLeida, van.km);
  /** Si tenía los dos extremos de la que se corrige y le llegan los dos: a una más lejos le puede llegar uno solo. */
  const leLleganLosDos = (estaba: Entera, nueva: Progresivas) =>
    mismosKm(estaba, eraLeida) && van !== null && mismosKm(nueva, van.km);
  // La que se corrige tiene que quedar escrita como las otras iguales, también si `conLasIguales` ya las juntó.
  const llegaAOtraIgual =
    eraLeida.partes.length > laLeida(propias).partes.length ||
    plan.nuevas.some(
      ({ versionId, cambiaKm, ...nueva }) =>
        cambiaKm &&
        versionId !== eraLeida.versionId &&
        leLleganLosDos(enteras.find((v) => v.versionId === versionId) as Entera, nueva),
    );
  // A una versión de antes, o de después, no le tiene que llegar si sus días estaban bien.
  const salida = (v: Entera, siNo?: string) =>
    v === eraLeida ? COMO_SEGUIR : (pasos() ?? pide.sinPasos(corregida, siNo));
  for (const { corregida: _corregida, campos, cambiaKm, ...nueva } of plan.nuevas.filter((p) => p.corregida)) {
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
      const suya = { ...era, via: nueva.via, valor: nueva.valor, vigenteDesde, corregida: true, campos, cambiaKm };
      if (!cambiaKm) {
        nuevas.push(suya);
        continue;
      }
      // Un extremo pasó para el otro lado del que sigue igual: de los km que tenía esos días no queda ninguno.
      const cambiaDeLado = !mismoSentido(estaba, nueva);
      const sinLargo = nueva.kmDesde === nueva.kmHasta;
      if (sinLargo || (cambiaDeLado && !(seDaVuelta && mismosKm(estaba, eraLeida))))
        throw noLeQuedaVia(n, suya, pedido, pide, salida(estaba));
      const llevados = llevarConSusHuecos(n, base, { estaba, nueva }, suya);
      if (llevados.partes.length !== 1 || porQueNoSeLlevan(llevados) !== null) {
        const pedidos = llevarKm(n, pide.km, pide.dia, suya);
        if (era === pide.leida && (pedidos.partes.length > 1 || porQueNoSeLlevan(pedidos) !== null))
          throw kmSeparados(campoPedido(pedido), pedidos, COMO_SEGUIR);
        const separado = quedaSeparado(llevados, pedido, salida(estaba, COMO_SEGUIR));
        // Si su tramo salió de la concesión y volvió, en la numeración de un día en que ya había vuelto se puede.
        if (llevados.reincorporadoDesde !== null || (era === pide.leida && seInvirtio(n))) return separado;
        throw separado;
      }
      exigirSinViaAjena(n, llevados.partes[0]?.dias ?? [], { era, corregida }, pedido, pide);
      const dias = llevados.partes[0]?.dias ?? [];
      const gira = leLleganLosDos(estaba, nueva) ? !mismoSentido(pide.leida, pide.km) : cambiaDeLado;
      const enSuOrden = (estaba === eraLeida && !llegaAOtraIgual) || quedaEnSuOrden(era, dias, gira);
      for (const suyos of dias) {
        const queda = { ...suya, ...suyos, ...(!enSuOrden && alReves(suyos)) };
        nuevas.push(queda);
        const { vigenteDesde: desde, vigenteHasta: hasta } = queda;
        for (const campo of cambian(era, queda))
          cambios.push({ campo, anterior: era[campo], valor: queda[campo], vigenteDesde: desde, vigenteHasta: hasta });
      }
    }
  }
  if (van) exigirSoloLoPedido(n, base, { enteras, eraLeida, va: van.km, nuevas: plan.nuevas }, pedido, pide, salida);
  const conSuCampo = <C extends { campo: string }>(c: C): C =>
    van?.cruzados && esCampoDeKm(c.campo) ? { ...c, campo: elOtro(c.campo) } : c;
  const corregidos = comoSePidio(plan.corregidos.map(conSuCampo), pide);
  const kmPorNumeracion = enOrden(cambios);
  // Quien guarda una copia tiene que saber qué quedó: si `corregidos` no dice los mismos días, km y extremos, van aparte.
  const dicen = enOrden(corregidos.filter((c) => esCampoDeKm(c.campo)));
  const diceOtraCosa = JSON.stringify(dicen) !== JSON.stringify(kmPorNumeracion);
  return {
    corregidos,
    baja,
    reemplazadas,
    nuevas,
    exigeActo: plan.exigeActo,
    ...((diceOtraCosa || deKm.some((c) => comienzos(n, c).length > 1)) && { kmPorNumeracion }),
  };
}

/**
 * Contrato 5.4.2 y 9.6.7: otra versión, a la que solo le llega la corrección, no puede quedar con `kmDesde` y `kmHasta`
 * cambiados, porque el acta los congela y nadie lo pidió. Al decidir en otra numeración puede pasar: el que cubre un tramo
 * entero conserva los números al invertirlo. Se mira el primer día de cada registro, y desde ahí se lleva como siempre.
 * `gira` si la corrección la da vuelta: le llegan los dos extremos y el pedido los da vuelta, o le llega uno y pasa para el
 * otro lado del que no cambia.
 */
function quedaEnSuOrden(era: VersionDeSegmento, [primero]: readonly KmDeUnosDias[], gira: boolean): boolean {
  return !primero || mismoSentido(era, primero) !== gira;
}

/** Los km de tramos que abarcan unos km, sin lo que en las puntas no tiene tramo; `null` si no hay ninguno. */
function sinHuecosEnLasPuntas(n: Numeraciones, km: Progresivas, dia: FechaCivil): Progresivas | null {
  const suyos = soloDeTramos(unidos(enLaVia(n, km, dia))).flatMap((m) => extremosEnMetros(kmDeLaVia(n, m, dia)));
  if (suyos.length === 0) return null;
  const [kmDesde, kmHasta] = [Math.min(...suyos) / 1000, Math.max(...suyos) / 1000];
  return km.kmDesde < km.kmHasta ? { kmDesde, kmHasta } : { kmDesde: kmHasta, kmHasta: kmDesde };
}

/**
 * `llevarKm`, para un segmento que termina en km sin tramo. Esos km no son vía y no se llevan de un día a otro: si no son el
 * extremo que se corrige, cada versión conserva los que tenía (T1-556). Vale solo si ya terminaba ahí en km sin tramo: si es
 * lo pedido lo que la deja terminando en un hueco, llevarla recortaría una punta que nadie pidió corregir.
 */
function llevarConSusHuecos(
  n: Numeraciones,
  base: FechaCivil,
  { estaba, nueva }: { estaba: Progresivas; nueva: Progresivas },
  suya: VersionDeSegmento,
): KmLlevados {
  const llevados = llevarKm(n, nueva, base, suya);
  if (llevados.partes.length === 1 && porQueNoSeLlevan(llevados) === null) return llevados;
  const [enLaBase, deAntes] = [sinHuecosEnLasPuntas(n, nueva, base), sinHuecosEnLasPuntas(n, suya, suya.vigenteDesde)];
  const enUnHueco = enLaBase ? cambian(nueva, enLaBase) : [];
  if (!enLaBase || !deAntes || enUnHueco.length === 0) return llevados;
  if (enUnHueco.some((campo) => nueva[campo] !== estaba[campo])) return llevados;
  const estabaEnTramos = sinHuecosEnLasPuntas(n, estaba, base);
  if (!estabaEnTramos || enUnHueco.some((campo) => estabaEnTramos[campo] === estaba[campo])) return llevados;
  const deTramos = llevarKm(n, enLaBase, base, suya);
  const conLosSuyos = (km: number) =>
    CAMPOS.map((c) => (deAntes[c] === km ? suya[c] : null)).find((x) => x !== null) ?? km;
  return {
    ...deTramos,
    partes: deTramos.partes.map((parte) => ({
      ...parte,
      dias: parte.dias.map((d) => ({ ...d, kmDesde: conLosSuyos(d.kmDesde), kmHasta: conLosSuyos(d.kmHasta) })),
    })),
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

/**
 * Contrato 5.4.2 y 9.6.7: si el pedido abarca km sin tramo, que pueden ser el hueco que dejó uno al correrse, ningún día
 * puede quedar con vía que ni tenía, ni se leyó, ni se pide: antes de correrlo, en esos km estaba ese tramo (422).
 */
function exigirSinViaAjena(
  n: Numeraciones,
  dias: readonly (Progresivas & Dias)[],
  { era, corregida }: { era: VersionDeSegmento; corregida: Corregida },
  pedido: PedidoDeCorreccionDeSegmento,
  { leida, km, sinPasos }: Pedido,
): void {
  const largo = soloDeTramos(corregida.pedida).reduce((suma, [a, b]) => suma + b - a, 0);
  const [inicio, fin] = extremosEnMetros(km);
  if (largo === fin - inicio) return;
  const suya = [...[era, leida].flatMap((v) => enLaVia(n, v, v.vigenteDesde)), ...corregida.pedida];
  for (const { vigenteDesde, kmDesde, kmHasta } of dias) {
    const ajena = soloDeTramos(menos(enLaVia(n, { kmDesde, kmHasta }, vigenteDesde), suya));
    if (ajena.length === 0) continue;
    const [desde, hasta] = extremosEnMetros({ kmDesde, kmHasta }).map((m) => m / 1000);
    const cual = ajena.map((m) => kmDeLaVia(n, m, vigenteDesde)).map((x) => `del ${x.kmDesde} al ${x.kmHasta}`);
    const mensaje =
      `Los km pedidos abarcan una parte sin tramo, y la corrección también llega a los días desde el ${vigenteDesde}, en ` +
      `que ahí había otra vía: el segmento quedaría del km ${desde} al ${hasta}, y ${cual.join(" y ")} no se pidió. ` +
      sinPasos(corregida);
    throw segmentoInvalido([{ campo: campoPedido(pedido), mensaje }]);
  }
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
