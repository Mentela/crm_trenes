// Llevar los km de una numeración a otra (T1-517; REQ-RED-003 y REQ-RED-008 a REQ-RED-011). Reglas puras, sin base.
//
// Técnico 24.1.3: cambiar las progresivas mueve los números, no la vía. Desde que un tramo se corre, el mismo número es otra
// vía antes y después, y un segmento de una capa tiene versiones en las dos numeraciones. Todo lo que compara o copia km
// entre días distintos pasa por acá: si no, unos días quedarían con la clase de otra vía y el acta la congelaría (contrato
// 5.4.2 y 9.6.7). Lo que se compara dentro de un mismo día va por el número, que ese día es uno solo.
//
// La regla para leer un dato guardado: sus km están en la numeración del día en que empieza. Un dato que rige a los dos lados
// de un corrimiento es el de un tramo que se invirtió y que cubre entero: sus extremos son los mismos.
import { ErrorDeDominio } from "@crm/nucleo";
import type { Progresivas } from "./elementosEncima.ts";
import { enMetros, extremosEnMetros } from "./km.ts";
import { formatearKm } from "./listadoDeRamales.ts";
import { traducirKm } from "./progresivas.ts";
import { type ErrorDeCampo, type FechaCivil, rigeEn } from "./vigencia.ts";

/** Unos días, del primero al que ya no cuenta; `null` es sin fin. */
export type Dias = { vigenteDesde: FechaCivil; vigenteHasta: FechaCivil | null };
export type VersionDeProgresivas = Progresivas & Dias & { tramoId: string };

/** Las versiones de cada tramo de un ramal, de la primera a la última. Sin los que se sacaron por mal incorporados. */
export type Numeraciones = readonly (readonly VersionDeProgresivas[])[];

export function numeracionesDe(versiones: readonly VersionDeProgresivas[]): Numeraciones {
  const porTramo = new Map<string, VersionDeProgresivas[]>();
  for (const v of versiones) porTramo.set(v.tramoId, [...(porTramo.get(v.tramoId) ?? []), v]);
  // Por id, y no en el orden en que llegan: el lugar de cada tramo en el eje de `enLaVia` no puede depender de la lectura.
  return [...porTramo]
    .sort(([a], [b]) => a.length - b.length || (a < b ? -1 : 1))
    .map(([, suyas]) => suyas.sort((a, b) => (a.vigenteDesde < b.vigenteDesde ? -1 : 1)));
}

type Tramo = Numeraciones[number];

/** Si algún tramo tuvo otras progresivas: si no, el mismo número es la misma vía todos los días. */
export const seCorrio = (n: Numeraciones): boolean =>
  n.some((tramo) => tramo.some((v) => v.kmDesde !== tramo[0]?.kmDesde || v.kmHasta !== tramo[0]?.kmHasta));
export type Metros = readonly [desde: number, hasta: number];
/** Una parte de unos km que es toda de un tramo, o de ninguno. En metros y de menor a mayor. */
type Pedazo = { tramo: Tramo | null; metros: Metros };

/** La que regía ese día; antes de incorporarse el tramo, la primera, y después de su baja, la última. */
const versionEn = (tramo: Tramo, dia: FechaCivil) =>
  (tramo.findLast((v) => v.vigenteDesde <= dia) ?? tramo[0]) as VersionDeProgresivas;

/** Los tramos que rigen ese día, con sus km. */
export const tramosEn = (n: Numeraciones, dia: FechaCivil): VersionDeProgresivas[] =>
  n.flat().filter((v) => rigeEn(v, dia));

const enKm = ([desde, hasta]: Metros): Progresivas => ({ kmDesde: desde / 1000, kmHasta: hasta / 1000 });
const seTocan = (a: Metros, b: Metros) => Math.max(a[0], b[0]) < Math.min(a[1], b[1]);

/** De qué tramo es cada parte de unos km, ese día. Si no rige ninguno, el que va a regir ahí o el que rigió. */
function pedazosDe(n: Numeraciones, km: Progresivas, dia: FechaCivil): Pedazo[] {
  const todo = extremosEnMetros(km);
  const candidatos = n
    .map((tramo) => ({ tramo, version: versionEn(tramo, dia) }))
    .map((c) => ({ ...c, metros: extremosEnMetros(c.version), rige: rigeEn(c.version, dia) }))
    .filter((c) => seTocan(c.metros, todo))
    .sort((a, b) => Number(b.rige) - Number(a.rige) || (a.version.vigenteDesde > b.version.vigenteDesde ? -1 : 1));
  const cortes = [...new Set([...todo, ...candidatos.flatMap((c) => c.metros)])]
    .filter((m) => todo[0] <= m && m <= todo[1])
    .sort((a, b) => a - b);
  const pedazos: Pedazo[] = [];
  for (const [i, desde] of cortes.slice(0, -1).entries()) {
    const hasta = cortes[i + 1] as number;
    const tramo = candidatos.find((c) => c.metros[0] <= desde && hasta <= c.metros[1])?.tramo ?? null;
    const anterior = pedazos.at(-1);
    if (anterior?.tramo === tramo) anterior.metros = [anterior.metros[0], hasta];
    else pedazos.push({ tramo, metros: [desde, hasta] });
  }
  // Un hueco entre dos tramos no es vía: los km que lo cruzan son los de los tramos de los dos lados.
  return pedazos.filter((p, i) => p.tramo !== null || i === 0 || i === pedazos.length - 1);
}

/** Un punto del pedazo, de la numeración de un día a la de otro. */
function puntoEn(tramo: Tramo | null, metros: number, de: FechaCivil, a: FechaCivil): number {
  if (tramo === null) return metros;
  const [antes, despues] = [versionEn(tramo, de), versionEn(tramo, a)];
  return antes === despues ? metros : enMetros(traducirKm(antes, despues, metros / 1000));
}
function imagen({ tramo, metros }: Pedazo, de: FechaCivil, a: FechaCivil): Metros {
  const [x, y] = metros.map((m) => puntoEn(tramo, m, de, a)) as [number, number];
  return x < y ? [x, y] : [y, x];
}

const abarcan = (partes: readonly Metros[]): Metros => [
  Math.min(...partes.map((p) => p[0])),
  Math.max(...partes.map((p) => p[1])),
];
const iguales = (a: Metros, b: Metros) => a[0] === b[0] && a[1] === b[1];

/** De menor a mayor, y en uno solo los que se tocan. */
export function unidos(partes: readonly Metros[]): Metros[] {
  const juntos: Metros[] = [];
  for (const [desde, hasta] of [...partes].sort((a, b) => a[0] - b[0])) {
    const ultimo = juntos.at(-1);
    if (ultimo && desde <= ultimo[1]) juntos[juntos.length - 1] = [ultimo[0], Math.max(ultimo[1], hasta)];
    else juntos.push([desde, hasta]);
  }
  return juntos;
}
/** Lo de `partes` que no está en `sin`. */
export const menos = (partes: readonly Metros[], sin: readonly Metros[]): Metros[] =>
  sin.reduce<Metros[]>(
    (quedan, [desde, hasta]) =>
      quedan
        .flatMap(([a, b]): Metros[] => [
          [a, Math.min(b, desde)],
          [Math.max(a, hasta), b],
        ])
        .filter(([a, b]) => a < b),
    [...partes],
  );

/** Los días en que empieza a regir cada numeración entre esos: el primero, y cada uno en que algo del ramal cambia. */
export function comienzos(n: Numeraciones, { vigenteDesde, vigenteHasta }: Dias): FechaCivil[] {
  const cambian = n
    .flat()
    .flatMap((v) => [v.vigenteDesde, v.vigenteHasta])
    .filter((d): d is FechaCivil => d !== null && vigenteDesde < d && (vigenteHasta === null || d < vigenteHasta));
  return [vigenteDesde, ...[...new Set(cambian)].sort()];
}

/** Los días en que un tramo se da vuelta. */
const inversionesDe = (tramo: Tramo): VersionDeProgresivas[] =>
  tramo.filter((v, i) => {
    const antes = tramo[i - 1];
    return antes !== undefined && antes.kmDesde < antes.kmHasta !== v.kmDesde < v.kmHasta;
  });
export const seInvirtio = (n: Numeraciones): boolean => n.some((tramo) => inversionesDe(tramo).length > 0);

/** Si esos días se da vuelta algún tramo de esa vía (`enLaVia`). Uno solo alcanza, aunque después se dé vuelta de nuevo. */
export const hayInversion = (n: Numeraciones, via: readonly Metros[], dias: Dias): boolean =>
  n.some((tramo) =>
    inversionesDe(tramo).some(
      (v) =>
        dias.vigenteDesde < v.vigenteDesde &&
        (dias.vigenteHasta === null || v.vigenteDesde < dias.vigenteHasta) &&
        enLaVia(n, v, v.vigenteDesde).some((suya) => via.some((otra) => seTocan(suya, otra))),
    ),
  );

/** Las numeraciones por las que se pasa para ir de la de un día a la de otro, para adelante o para atrás. */
function camino(n: Numeraciones, dia: FechaCivil, aDia: FechaCivil): FechaCivil[] {
  const [vigenteDesde, vigenteHasta] = [dia, aDia].sort() as [FechaCivil, FechaCivil];
  const dias = [...comienzos(n, { vigenteDesde, vigenteHasta }), vigenteHasta];
  return dia <= aDia ? dias : dias.reverse();
}

/**
 * El día en cuya numeración se leen los km de una versión: hoy si rige, y si ya terminó, el comienzo de la última que vio.
 * Es la que tiene a la vista quien la corrige.
 */
export const diaDeLectura = (n: Numeraciones, v: Dias, hoy: FechaCivil): FechaCivil =>
  rigeEn(v, hoy) ? hoy : v.vigenteDesde > hoy ? v.vigenteDesde : (comienzos(n, v).at(-1) as FechaCivil);

/** Los mismos km de vía en la numeración de unos días. */
export type KmDeUnosDias = Progresivas & Dias;
/** Una parte que es un solo pedazo de vía seguido todos los días. */
export type ParteSeguida = {
  /** En la numeración en que se dieron. */
  km: Progresivas;
  /** De la primera numeración a la última. */
  dias: KmDeUnosDias[];
};
export type KmLlevados = {
  /** Más de una si algún día lo que hoy va seguido estaba, o queda, separado. */
  partes: ParteSeguida[];
  /** El primer día en que otro tramo pasó a ocupar parte de esos km sin que se movieran con él; `null` si ninguno. */
  ajenoDesde: FechaCivil | null;
  /** El primer día en que se separan, si hay más de una parte. */
  separadosDesde: FechaCivil | null;
  /** El primer día en que esa vía es de un tramo vuelto a incorporar y con otros km (`perdioLaVia`); `null` si ninguno. */
  reincorporadoDesde: FechaCivil | null;
};

/**
 * La vía salió de la concesión y volvió como otro tramo, y uno de los dos se corrió: los números de un tramo no dicen dónde
 * está en los días del otro. Se rechaza en vez de guardar km que son de otra vía o de ninguna (contrato 5.4.2 y 9.6.7).
 */
function perdioLaVia(n: Numeraciones, p: Pedazo, dia: FechaCivil, aDia: FechaCivil): boolean {
  if (p.tramo === null || !n.some((t) => (t.at(-1) as VersionDeProgresivas).vigenteHasta !== null)) return false;
  const via = enLaVia(n, enKm(p.metros), dia);
  const [desde, hasta] = imagen(p, dia, aDia);
  return n.some((tramo) => {
    const version = versionEn(tramo, aDia);
    if (tramo === p.tramo || !rigeEn(version, aDia)) return false;
    const suyos = extremosEnMetros(version);
    const comun = menos(via, menos(via, enLaVia(n, version, aDia)));
    const ahi: Metros = [Math.max(desde, suyos[0]), Math.min(hasta, suyos[1])];
    return menos(comun, ahi[0] < ahi[1] ? enLaVia(n, enKm(ahi), aDia) : []).length > 0;
  });
}

/**
 * **La cuenta que usan todas las operaciones.** Lleva unos km, dados en la numeración de `dia`, a la de cada uno de esos
 * días. Lo que un día no queda seguido sale en partes separadas; lo que queda en los mismos extremos no cambia de versión.
 */
export function llevarKm(n: Numeraciones, km: Progresivas, dia: FechaCivil, dias: Dias): KmLlevados {
  const pedazos = pedazosDe(n, km, dia);
  const dondeVan = comienzos(n, dias).map((desde) => ({
    desde,
    partes: pedazos.map((p) => imagen(p, dia, desde)),
    // Un tramo que se incorporó después en los km de otro ya desafectado es la misma vía: solo cuenta el que se movió.
    movidos: n
      .map((tramo) => ({ tramo, version: versionEn(tramo, desde) }))
      .filter(({ version }) => rigeEn(version, desde))
      .map((t) => ({
        ...t,
        metros: extremosEnMetros(t.version),
        seMovio: !iguales(extremosEnMetros(t.version), extremosEnMetros(t.tramo[0] as VersionDeProgresivas)),
      })),
  }));

  let ajenoDesde: FechaCivil | null = null;
  let separadosDesde: FechaCivil | null = null;
  const grupos: number[][] = [];
  for (const [i, pedazo] of pedazos.entries()) {
    const invadido = dondeVan.find(({ partes, movidos }) =>
      movidos.some((t) => t.tramo !== pedazo.tramo && t.seMovio && seTocan(t.metros, partes[i] as Metros)),
    );
    if (invadido && (ajenoDesde === null || invadido.desde < ajenoDesde)) ajenoDesde = invadido.desde;
    const anterior = pedazos[i - 1];
    const distancia = anterior && pedazo.metros[0] - anterior.metros[1];
    const separa = dondeVan.find(({ partes, movidos }) => {
      if (!anterior) return true;
      const [a, b] = [partes[i - 1] as Metros, partes[i] as Metros];
      const hueco: Metros = [Math.min(a[1], b[1]), Math.max(a[0], b[0])];
      const largo = hueco[1] - hueco[0];
      return !(largo === 0 || (largo === distancia && !movidos.some((t) => seTocan(t.metros, hueco))));
    });
    if (anterior && separa && (separadosDesde === null || separa.desde < separadosDesde)) separadosDesde = separa.desde;
    if (separa) grupos.push([i]);
    else grupos.at(-1)?.push(i);
  }

  const descendente = km.kmDesde > km.kmHasta;
  const partes = grupos.map((grupo): ParteSeguida => {
    const [primero, ultimo] = [grupo[0], grupo.at(-1)] as [number, number];
    const suyos = abarcan(grupo.map((i) => (pedazos[i] as Pedazo).metros));
    const enOrden = ([desde, hasta]: Metros, invertido: boolean): Progresivas =>
      enKm(descendente !== invertido ? [hasta, desde] : [desde, hasta]);
    // Como en `correrVersiones`, un corrimiento por vez: el que queda en los mismos km conserva los números, y si no, cada
    // extremo sigue a su punto de la vía. Si cambia el orden de los tramos, van del menor al mayor, como se dieron.
    const seInvierte = (hasta: FechaCivil): boolean => {
      let invertido = false;
      let antes = suyos;
      for (const paso of camino(n, dia, hasta)) {
        const [abajo, arriba] = abarcan(grupo.map((i) => imagen(pedazos[i] as Pedazo, dia, paso)));
        const ahi: Metros = [
          puntoEn((pedazos[primero] as Pedazo).tramo, suyos[0], dia, paso),
          puntoEn((pedazos[ultimo] as Pedazo).tramo, suyos[1], dia, paso),
        ];
        if (!ahi.includes(abajo) || !ahi.includes(arriba)) {
          invertido = false;
          antes = [abajo, arriba];
          continue;
        }
        const seDaVuelta = ahi[0] < ahi[1] !== antes[0] < antes[1];
        if (seDaVuelta && !iguales([ahi[1], ahi[0]], antes)) invertido = !invertido;
        antes = ahi;
      }
      return invertido;
    };
    const suyas: KmDeUnosDias[] = [];
    for (const [i, { desde, partes: van }] of dondeVan.entries()) {
      const metros = abarcan(grupo.map((x) => van[x] as Metros));
      const vigenteHasta = dondeVan[i + 1]?.desde ?? dias.vigenteHasta;
      const anterior = suyas.at(-1);
      if (anterior && iguales(extremosEnMetros(anterior), metros)) anterior.vigenteHasta = vigenteHasta;
      else suyas.push({ ...enOrden(metros, seInvierte(desde)), vigenteDesde: desde, vigenteHasta });
    }
    return { km: enOrden(suyos, false), dias: suyas };
  });
  const reincorporadoDesde =
    dondeVan.find(({ desde }) => pedazos.some((p) => perdioLaVia(n, p, dia, desde)))?.desde ?? null;
  return { partes, ajenoDesde, separadosDesde, reincorporadoDesde };
}

/** Por qué no se puede cargar nada en esos km, ni por partes; `null` si se puede. */
export function porQueNoSeLlevan({ ajenoDesde, reincorporadoDesde }: KmLlevados): string | null {
  if (reincorporadoDesde !== null) {
    return (
      `Con las progresivas que rigen desde el ${reincorporadoDesde}, parte de esa vía tiene otros km: su tramo se ` +
      "desafectó, se volvió a incorporar y se corrió. El segmento no puede regir a los dos lados"
    );
  }
  return ajenoDesde && `Desde el ${ajenoDesde}, parte de esos km es de otro tramo que se corrió hasta ahí`;
}

/** Los km no son un solo pedazo de vía todos los días (422): dice desde cuándo y en qué km cortarlo. */
export function kmSeparados(campo: string, llevados: KmLlevados, comoSeguir: string) {
  const { partes, separadosDesde } = llevados;
  const cortes = partes.slice(1).map(({ km }) => formatearKm(Math.min(km.kmDesde, km.kmHasta)));
  const mensaje =
    porQueNoSeLlevan(llevados) ??
    `Esos km no son un solo pedazo de vía todos los días: por las progresivas que rigen desde el ${separadosDesde}, se ` +
      `separan en el km ${cortes.join(" y en el ")}. ${comoSeguir}`;
  return new ErrorDeDominio({
    codigo: "segmento-invalido",
    titulo: "El segmento no se puede cargar",
    estado: 422,
    detalle: mensaje,
    errores: [{ campo, mensaje }] satisfies ErrorDeCampo[],
  });
}

/** Como `llevarKm`, para un segmento que no se puede partir solo: si algún día no va seguido, 422. */
export function llevarSeguido(
  n: Numeraciones,
  km: Progresivas,
  dia: FechaCivil,
  dias: Dias,
  siSeSepara: { campo: string; comoSeguir: string },
): KmDeUnosDias[] {
  const llevados = llevarKm(n, km, dia, dias);
  const [unica, otra] = llevados.partes;
  if (!unica || otra || porQueNoSeLlevan(llevados) !== null) {
    throw kmSeparados(siSeSepara.campo, llevados, siSeSepara.comoSeguir);
  }
  return unica.dias;
}

/**
 * Los extremos de unos km en la numeración de otro día, para mostrarlos: de menor a mayor, o al revés según `sentido`. No
 * dicen qué punta de la vía es cada uno: para eso va `traducirSegmento`.
 */
export function extremosEn(
  n: Numeraciones,
  km: Progresivas,
  dia: FechaCivil,
  aDia: FechaCivil,
  sentido: Progresivas = km,
): Progresivas {
  const pedazos = pedazosDe(n, km, dia);
  const partes = pedazos.map((p) => imagen(p, dia, aDia));
  const [primero, ultimo] = [pedazos[0], pedazos.at(-1)] as [Pedazo, Pedazo];
  const seguidos = llevarKm(n, km, dia, { vigenteDesde: aDia, vigenteHasta: aDia }).partes.length === 1;
  const puntas = [
    puntoEn(primero.tramo, primero.metros[0], dia, aDia),
    puntoEn(ultimo.tramo, ultimo.metros[1], dia, aDia),
  ].sort((a, b) => a - b) as [number, number];
  const metros = seguidos || puntas[0] === puntas[1] ? abarcan(partes) : puntas;
  return enKm(sentido.kmDesde > sentido.kmHasta ? [metros[1], metros[0]] : metros);
}

/** El punto de la vía donde empieza y donde termina, con los números de otro día: aunque ese día no sea un solo pedazo. */
export function puntasEn(n: Numeraciones, km: Progresivas, dia: FechaCivil, aDia: FechaCivil): Progresivas {
  const pedazos = pedazosDe(n, km, dia);
  const [primero, ultimo] = [pedazos[0], pedazos.at(-1)] as [Pedazo, Pedazo];
  const puntas = enKm([
    puntoEn(primero.tramo, primero.metros[0], dia, aDia),
    puntoEn(ultimo.tramo, ultimo.metros[1], dia, aDia),
  ]);
  return km.kmDesde < km.kmHasta ? puntas : alReves(puntas);
}

/** Un extremo de un segmento. */
export type CampoDeKm = keyof Progresivas;

/** Más que todos los metros de un ramal: cada tramo tiene su propio lugar en el eje. */
const LUGAR_DE_CADA_TRAMO = 4_000_000_000;

/**
 * Qué vía es, sin importar qué número tenía ese día: pedazos en un eje donde cada tramo tiene su lugar. Dos segmentos tocan
 * la misma vía si y solo si acá comparten metros. Sirve para los controles del acto (contrato 9.6.7; anexo IV 5.2), que
 * miran todo lo que se cargó alguna vez. Un tramo que se incorporó donde estaba uno ya desafectado es la misma vía: si no,
 * volver a incorporarlo borraría lo que regía.
 */
export function enLaVia(n: Numeraciones, km: Progresivas, dia: FechaCivil): Metros[] {
  const alNacer = (tramo: Tramo, metros: Metros): Metros[] => {
    const nace = (tramo[0] as VersionDeProgresivas).vigenteDesde;
    const encontrados: Metros[] = [];
    let quedan = [metros];
    for (const anterior of n) {
      const ultima = anterior.at(-1) as VersionDeProgresivas;
      if (anterior === tramo || ultima.vigenteHasta === null || ultima.vigenteHasta > nace) continue;
      const estaba = extremosEnMetros(ultima);
      quedan = quedan.flatMap((q) => {
        if (!seTocan(q, estaba)) return [q];
        const comun: Metros = [Math.max(q[0], estaba[0]), Math.min(q[1], estaba[1])];
        const suyo = imagen(
          { tramo: anterior, metros: comun },
          ultima.vigenteDesde,
          (anterior[0] as VersionDeProgresivas).vigenteDesde,
        );
        encontrados.push(...alNacer(anterior, suyo));
        return (
          [
            [q[0], comun[0]],
            [comun[1], q[1]],
          ] as Metros[]
        ).filter(([a, b]) => a < b);
      });
    }
    const lugar = (n.indexOf(tramo) + 1) * LUGAR_DE_CADA_TRAMO;
    return [...encontrados, ...quedan.map(([a, b]): Metros => [a + lugar, b + lugar])];
  };
  return pedazosDe(n, km, dia).flatMap((p) =>
    p.tramo === null ? [p.metros] : alNacer(p.tramo, imagen(p, dia, (p.tramo[0] as VersionDeProgresivas).vigenteDesde)),
  );
}

/** De `enLaVia`, lo que es de algún tramo: un hueco no es vía. */
export const soloDeTramos = (via: readonly Metros[]): Metros[] => via.filter(([desde]) => desde >= LUGAR_DE_CADA_TRAMO);

/** Los km que tiene un día una parte de `enLaVia` que es de un tramo. */
export function kmDeLaVia(n: Numeraciones, [desde, hasta]: Metros, dia: FechaCivil): Progresivas {
  const lugar = Math.floor(desde / LUGAR_DE_CADA_TRAMO);
  const tramo = n[lugar - 1] as Tramo;
  const metros: Metros = [desde - lugar * LUGAR_DE_CADA_TRAMO, hasta - lugar * LUGAR_DE_CADA_TRAMO];
  return enKm(imagen({ tramo, metros }, (tramo[0] as VersionDeProgresivas).vigenteDesde, dia));
}

/** Unos km con los números de otro día. */
export type KmTraducidos = {
  km: Progresivas;
  /** Cada extremo es el mismo punto de la vía. Si no, cubren la misma vía, pero en otro orden: son el menor y el mayor. */
  mismosExtremos: boolean;
};

/** Lo ya traducido en cada ramal: una corrección pregunta lo mismo muchas veces al ensayar los pasos de un 422. */
const traducidosDe = new WeakMap<Numeraciones, Map<string, KmTraducidos | null>>();

/** Los mismos km de vía con los números de otro día; `null` si ese día no son un solo pedazo. */
export function traducirSegmento(
  n: Numeraciones,
  { kmDesde, kmHasta }: Progresivas,
  dia: FechaCivil,
  aDia: FechaCivil,
): KmTraducidos | null {
  const yaTraducidos = traducidosDe.get(n) ?? new Map<string, KmTraducidos | null>();
  traducidosDe.set(n, yaTraducidos);
  const cual = `${kmDesde} ${kmHasta} ${dia} ${aDia}`;
  let traducido = yaTraducidos.get(cual);
  if (traducido === undefined) {
    traducido = traducir(n, { kmDesde, kmHasta }, dia, aDia);
    yaTraducidos.set(cual, traducido);
  }
  return traducido && { ...traducido, km: { ...traducido.km } };
}

function traducir(n: Numeraciones, km: Progresivas, dia: FechaCivil, aDia: FechaCivil): KmTraducidos | null {
  const pedazos = pedazosDe(n, km, dia);
  if (pedazos.some((p) => perdioLaVia(n, p, dia, aDia))) return null;
  const metros = abarcan(pedazos.map((p) => imagen(p, dia, aDia)));
  const via = (e: Progresivas, d: FechaCivil) => unidos(enLaVia(n, e, d)).join();
  if (via(enKm(metros), aDia) !== via(km, dia)) return null;
  const [primero, ultimo] = [pedazos[0], pedazos.at(-1)] as [Pedazo, Pedazo];
  const extremos: Metros = [
    puntoEn(primero.tramo, primero.metros[0], dia, aDia),
    puntoEn(ultimo.tramo, ultimo.metros[1], dia, aDia),
  ];
  const mismosExtremos = extremos.includes(metros[0]) && extremos.includes(metros[1]);
  const traducidos = enKm(mismosExtremos ? extremos : metros);
  return { km: km.kmDesde < km.kmHasta ? traducidos : alReves(traducidos), mismosExtremos };
}
export const alReves = ({ kmDesde, kmHasta }: Progresivas): Progresivas => ({ kmDesde: kmHasta, kmHasta: kmDesde });

export const sonIguales = (a: Progresivas, b: Progresivas) => a.kmDesde === b.kmDesde && a.kmHasta === b.kmHasta;
export const mismoSentido = (a: Progresivas, b: Progresivas) => a.kmDesde < a.kmHasta === b.kmDesde < b.kmHasta;

/**
 * Los km de una versión en la numeración de `base`, o `null` si ahí no se los puede leer. Si por el corrimiento cubre la
 * misma vía en otro orden, cuenta como la dejó el corrimiento, que no le cambió los números; para atrás no se sabe.
 */
export function leerEn(n: Numeraciones, km: Progresivas, dia: FechaCivil, base: FechaCivil): Progresivas | null {
  const leidos = traducirSegmento(n, km, dia, base);
  if (!leidos || !(leidos.mismosExtremos || base <= dia)) return null;
  // Tiene que poder volver: la vía de un tramo que salió y se incorporó de nuevo no se sigue desde los días del primero.
  return traducirSegmento(n, leidos.km, base, dia) && leidos.km;
}

/**
 * Al cambiar el orden de los tramos un extremo deja de serlo, y los km de una versión que empieza después no dicen para qué
 * lado iba.
 */
const puedeEstarAlReves = (n: Numeraciones, v: Progresivas & Dias, desde: FechaCivil): boolean =>
  camino(n, desde, v.vigenteDesde).some((dia) => traducirSegmento(n, v, v.vigenteDesde, dia)?.mismosExtremos === false);

/**
 * Las versiones de un segmento, de la primera a la última, sin tocar qué vía cubre ninguna: la que puede estar al revés va
 * en el sentido de la anterior o, si no hay, de la primera que se sabe para qué lado va.
 */
export function enSuSentido<V extends Progresivas & Dias>(n: Numeraciones, versiones: readonly V[]): V[] {
  const [primera] = versiones;
  if (!primera) return [];
  const { vigenteDesde } = primera;
  const origen = n.reduce((dia, [t]) => (t && t.vigenteDesde < dia ? t.vigenteDesde : dia), vigenteDesde);
  const leidas = versiones.map((v) => ({
    v,
    km: leerEn(n, v, v.vigenteDesde, vigenteDesde),
    dudosa: puedeEstarAlReves(n, v, origen),
  }));
  let anterior = leidas.find((l) => l.km && !l.dudosa)?.km;
  return leidas.map(({ v, km, dudosa }) => {
    const alContrario = dudosa && km && anterior && !mismoSentido(anterior, km);
    if (km) anterior = alContrario ? alReves(km) : km;
    return alContrario ? { ...v, ...alReves(v) } : v;
  });
}

/** Dónde queda un corte en unos días: el km, y si los km menores de la numeración en que se pidió son también los menores. */
export type CorteDeUnosDias = Dias & { km: number; menoresPrimero: boolean };

/**
 * Dónde cae, para una versión, el corte pedido en el km de la numeración de `dia`: un corte por numeración, o de qué lado
 * queda entera. `null` si algún día los dos lados no quedan uno a continuación del otro.
 */
export function cortarEn(
  n: Numeraciones,
  v: Progresivas & Dias,
  corte: { km: number; dia: FechaCivil },
): { cortes: CorteDeUnosDias[] } | { entera: "menores" | "mayores" } | null {
  const enElCorte = enMetros(corte.km);
  const cortes: CorteDeUnosDias[] = [];
  let entera: "menores" | "mayores" | null = null;
  const inicios = comienzos(n, v);
  for (const [i, desde] of inicios.entries()) {
    const menores: Metros[] = [];
    const mayores: Metros[] = [];
    for (const p of pedazosDe(n, v, desde)) {
      if (perdioLaVia(n, p, desde, corte.dia)) return null;
      const [a, b] = imagen(p, desde, corte.dia);
      if (b <= enElCorte) menores.push(p.metros);
      else if (enElCorte <= a) mayores.push(p.metros);
      else {
        const m = puntoEn(p.tramo, enElCorte, corte.dia, desde);
        const invertido = puntoEn(p.tramo, a, corte.dia, desde) > m;
        (invertido ? mayores : menores).push([p.metros[0], m]);
        (invertido ? menores : mayores).push([m, p.metros[1]]);
      }
    }
    if (menores.length === 0 || mayores.length === 0) {
      const lado = mayores.length === 0 ? "menores" : "mayores";
      if (entera !== null && entera !== lado) return null;
      entera = lado;
      continue;
    }
    const [abajo, arriba] = [abarcan(menores), abarcan(mayores)];
    const menoresPrimero = abajo[0] < arriba[0];
    if (seTocan(abajo, arriba)) return null;
    // Si entre las dos partes hay un hueco, que no es vía, el corte va en el km pedido o, si ese día no cae ahí, en el borde
    // más cercano: así el tramo que empieza en ese km queda entero de su lado.
    const [bajo, alto] = menoresPrimero ? [abajo[1], arriba[0]] : [arriba[1], abajo[0]];
    const km = Math.min(Math.max(enElCorte, bajo), alto) / 1000;
    const vigenteHasta = inicios[i + 1] ?? v.vigenteHasta;
    const anterior = cortes.at(-1);
    if (anterior && anterior.km === km && anterior.menoresPrimero === menoresPrimero)
      anterior.vigenteHasta = vigenteHasta;
    else cortes.push({ vigenteDesde: desde, vigenteHasta, km, menoresPrimero });
  }
  if (entera === null) return { cortes };
  return cortes.length === 0 ? { entera } : null;
}
