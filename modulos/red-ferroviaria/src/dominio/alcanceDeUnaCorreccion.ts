// A qué versiones de un segmento les llega una corrección de km en un ramal donde se corrió algún tramo (T1-517; REQ-RED-003
// y REQ-RED-008 a REQ-RED-011). Reglas puras, sin base.
//
// Decisión de la sesión de revisión del 2026-12-28 (Interpretación: validar con el asesor): si le llegaría a otra versión y
// entre las dos se invirtió un tramo, no se guarda. Los km no dicen cuál de sus puntas es cada una, y esos días son los que
// congela el acta (contrato 5.4.2 y 9.6.7).
import type { VersionDeSegmento } from "./correccionDeCapas.ts";
import type { Progresivas } from "./elementosEncima.ts";
import { extremosEnMetros } from "./km.ts";
import {
  alReves,
  type CampoDeKm,
  comienzos,
  type Dias,
  enLaVia,
  hayInversion,
  leerEn,
  type Metros,
  type Numeraciones,
  puntasEn,
  seInvirtio,
  soloDeTramos,
  traducirSegmento,
  unidos,
} from "./numeraciones.ts";
import type { FechaCivil } from "./vigencia.ts";

export const CAMPOS = ["kmDesde", "kmHasta"] as const;
export const elOtro = (campo: CampoDeKm): CampoDeKm => (campo === "kmDesde" ? "kmHasta" : "kmDesde");
/** Los extremos que cambian de unos km a otros. */
export const cambian = (era: Progresivas, va: Progresivas) => CAMPOS.filter((campo) => era[campo] !== va[campo]);

/** Una versión en la numeración en que se decide, con las que solo están aparte porque se corrió un tramo. */
export type Entera = VersionDeSegmento & { partes: VersionDeSegmento[] };

/** Qué vía es una versión, en pedazos que no dependen de la numeración. */
export const viaDe = (n: Numeraciones, v: VersionDeSegmento): Metros[] => unidos(enLaVia(n, v, v.vigenteDesde));

/** Lo que se corrige: la versión leída, desde el día en que vale, y la vía pedida. */
export type Corregida = {
  era: Entera;
  desde: FechaCivil;
  /** El primer día de los km que se leyeron: si en el medio se invirtió un tramo, tampoco se sabe cuál punta es cada una. */
  seLeeDesde: FechaCivil;
  pedida: Metros[];
};

/** La vía de las dos y la pedida. */
const viaDeTodas = (n: Numeraciones, { era, pedida }: Corregida, otra: Entera) => [
  ...viaDe(n, era.partes[0] ?? era),
  ...viaDe(n, otra.partes[0] ?? otra),
  ...pedida,
];

/** Si se invirtió un tramo de la vía de una de las dos, o de la pedida, entre el primer día y el último de las dos. */
export function inversionEntre(n: Numeraciones, corregida: Corregida, otra: Entera): boolean {
  const { era, seLeeDesde: desde } = corregida;
  const dias: Dias = {
    vigenteDesde: [desde, otra.vigenteDesde].sort()[0] as FechaCivil,
    vigenteHasta: otra.vigenteDesde < desde ? era.vigenteHasta : otra.vigenteHasta,
  };
  return hayInversion(n, viaDeTodas(n, corregida, otra), dias);
}

/** Lo mismo, cualquier día: una de tramo entero conserva los km al invertirse, y puede quedar para el otro lado que la que sigue. */
const seInvirtioAlgunaVez = (n: Numeraciones, corregida: Corregida, otra: Entera): boolean =>
  hayInversion(n, viaDeTodas(n, corregida, otra), { vigenteDesde: "0001-01-01", vigenteHasta: null });

/** Si uno termina donde el otro empieza, en la numeración en que se leen o en la del día en que ya están los dos. */
function seCruzan(n: Numeraciones, era: Entera, campos: readonly CampoDeKm[], otra: Entera): boolean {
  const cruzan = (a: Progresivas, b: Progresivas) => campos.some((suyo) => b[elOtro(suyo)] === a[suyo]);
  const [suya, deOtra] = [era.partes[0] ?? era, otra.partes[0] ?? otra];
  const dia = [suya.vigenteDesde, deOtra.vigenteDesde].sort()[1] as FechaCivil;
  const [a, b] = [suya, deOtra].map((v) => leerEn(n, v, v.vigenteDesde, dia));
  return cruzan(era, otra) || (!!a && !!b && cruzan(a, b));
}

/**
 * Los extremos de `otra` que terminan donde los `campos` de la que se corrige, y si `seDuda` cuál de sus puntas es cada una:
 * con una inversión entre las dos cuentan todas, y si van para lados opuestos en un tramo que se invirtió, las cruzadas. De
 * la que no se puede leer, cuentan todas.
 */
export function comparten(
  n: Numeraciones,
  corregida: Corregida,
  campos: readonly CampoDeKm[],
  otra: Entera,
): { campos: CampoDeKm[]; seDuda: boolean } {
  if (otra.enOtrosPuntos) return { campos: [], seDuda: false };
  const seDuda = inversionEntre(n, corregida, otra);
  if (otra.enLaVia) return { campos: [...campos], seDuda };
  const { era } = corregida;
  if (seDuda || (seCruzan(n, era, campos, otra) && seInvirtioAlgunaVez(n, corregida, otra)))
    return { campos: CAMPOS.filter((c) => campos.some((suyo) => otra[c] === era[suyo])), seDuda: true };
  return { campos: CAMPOS.filter((c) => campos.includes(c) && otra[c] === era[c]), seDuda: false };
}

/** La de antes (-1) o la de después (1), si entre las dos no hay días sin el segmento: si los hay, no le llega. */
export function laDeAlLado(enteras: readonly Entera[], i: number, paso: 1 | -1): Entera | undefined {
  const [una, otra] = [enteras[i], enteras[i + paso]];
  const seguidas = paso === 1 ? una?.vigenteHasta === otra?.vigenteDesde : otra?.vigenteHasta === una?.vigenteDesde;
  return seguidas ? otra : undefined;
}

const largo = ({ kmDesde, kmHasta }: Progresivas) => {
  const [inicio, fin] = extremosEnMetros({ kmDesde, kmHasta });
  return fin - inicio;
};

/** Junta las seguidas que cumplen `sonUna`. */
function juntar(enteras: readonly Entera[], versionId: string, sonUna: (a: Entera, b: Entera) => boolean): Entera[] {
  const juntas: Entera[] = [];
  for (const v of enteras) {
    const u = juntas.at(-1);
    if (!u || u.vigenteHasta !== v.vigenteDesde || !sonUna(u, v)) {
      juntas.push({ ...v });
      continue;
    }
    if (u.enLaVia && !v.enLaVia) Object.assign(u, { kmDesde: v.kmDesde, kmHasta: v.kmHasta, enLaVia: undefined });
    u.vigenteHasta = v.vigenteHasta;
    u.partes = [...u.partes, ...v.partes];
    if (v.versionId === versionId) {
      u.versionId = versionId;
      // La misma vía, con otro largo sin tramo en una punta: valen los de la que se lee, que son los que se corrigen.
      if (!v.enLaVia && largo(v) !== largo(u)) Object.assign(u, { kmDesde: v.kmDesde, kmHasta: v.kmHasta });
    }
  }
  return juntas;
}

/** Las versiones de `versiones`, en la numeración de `base`: las que son la misma, en una sola. */
export function enterasEn(
  n: Numeraciones,
  versiones: readonly VersionDeSegmento[],
  base: FechaCivil,
  versionId: string,
): Entera[] {
  const sueltas = versiones.map((parte): Entera => {
    const km = leerEn(n, parte, parte.vigenteDesde, base);
    return { ...parte, ...(km ?? {}), enLaVia: km ? undefined : viaDe(n, parte), partes: [parte] };
  });
  // Los km sin tramo del medio, o de una punta, cambian de número al correr lo que tienen al lado: lo que dice si es la misma
  // carga es la vía (T1-556).
  const suVia = ({ partes: [primera] }: Entera) => {
    const todo = viaDe(n, primera as VersionDeSegmento);
    const deTramos = soloDeTramos(todo);
    return (deTramos.length > 0 ? deTramos : todo).join();
  };
  return juntar(sueltas, versionId, (a, b) => b.mismaCarga === true && suVia(a) === suVia(b));
}

/**
 * Las que dicen lo mismo a los dos lados de un corrimiento, sin una inversión en el medio, en una sola: llevar una a los km
 * de la otra no pide el acto (anexo IV 5.2).
 */
export function conLasIguales(n: Numeraciones, enteras: readonly Entera[], versionId: string): Entera[] {
  const dice = ({ via, kmDesde, kmHasta, valor }: Entera) => JSON.stringify([via, kmDesde, kmHasta, valor]);
  const seCorrioEl = (dia: FechaCivil) => n.some((tramo) => tramo.some((t, i) => i > 0 && t.vigenteDesde === dia));
  return juntar(
    enteras,
    versionId,
    (a, b) =>
      !a.enLaVia &&
      !b.enLaVia &&
      dice(a) === dice(b) &&
      seCorrioEl(b.vigenteDesde) &&
      !inversionEntre(n, { era: a, desde: a.vigenteDesde, seLeeDesde: a.vigenteDesde, pedida: [] }, b),
  );
}

/**
 * Con un tramo invertido, marca las que en esta numeración no se pueden leer pero no terminan en lo que se corrige: ningún
 * día es el mismo punto de la vía, y tampoco el mismo número tal como se leen.
 */
export function conLasDeOtrosPuntos(
  n: Numeraciones,
  enteras: readonly Entera[],
  { leida, km, dia }: { leida: VersionDeSegmento; km: Progresivas; dia: FechaCivil },
): Entera[] {
  if (!seInvirtio(n)) return [...enteras];
  const campos = cambian(leida, km);
  const dias = comienzos(n, { vigenteDesde: (enteras[0] as Entera).vigenteDesde, vigenteHasta: null });
  const terminaAhi = (v: VersionDeSegmento) =>
    campos.some((campo) => CAMPOS.some((suyo) => leida[campo] === v[suyo])) ||
    dias.some((d) => {
      const [era, suyas] = [puntasEn(n, leida, dia, d), puntasEn(n, v, v.vigenteDesde, d)];
      return campos.some((campo) => CAMPOS.some((suyo) => era[campo] === suyas[suyo]));
    });
  return enteras.map((v) => (v.enLaVia && !v.partes.some(terminaAhi) ? { ...v, enOtrosPuntos: true } : v));
}

/** Las versiones a las que la corrección les llegaría con una inversión en el medio: la primera para cada lado. */
export function lasQueLoImpiden(
  n: Numeraciones,
  enteras: readonly Entera[],
  corregida: Corregida,
  va: Progresivas,
  /** `deMas`: ahí cambian más extremos que los que se pidieron. */
  { soloDespues, deMas = false }: { soloDespues: boolean; deMas?: boolean },
): Entera[] {
  const { era } = corregida;
  return (soloDespues ? [1 as const] : [-1 as const, 1 as const]).flatMap((paso) => {
    let campos = cambian(era, va);
    for (let i = enteras.indexOf(era) + paso; campos.length > 0; i += paso) {
      const otra = laDeAlLado(enteras, i - paso, paso);
      if (!otra || otra.enLaVia) return [];
      const suyos = comparten(n, corregida, campos, otra);
      const seDuda = suyos.seDuda || (deMas && seInvirtioAlgunaVez(n, corregida, otra));
      if (seDuda && suyos.campos.length > 0) return [otra];
      campos = suyos.campos;
    }
    return [];
  });
}

/**
 * Un «cambio» desde el primer día de una versión se admite si trae el extremo de la anterior. Con una inversión en el medio,
 * terminar en el mismo punto alcanza: la anterior no se toca, y es como se las separa. También alcanza, en un ramal con un tramo
 * invertido, que ese día los dos digan el mismo km en los mismos extremos que se piden, aunque en esta numeración no (T1-556):
 * se marca, sin tocar sus km, porque el acto se decide con los que de verdad regían la víspera (anexo IV 5.2).
 */
export function conLaAnteriorEnSentido(
  n: Numeraciones,
  enteras: readonly Entera[],
  corregida: Corregida,
  va: Progresivas,
  { leida, km, dia }: { leida: VersionDeSegmento; km: Progresivas; dia: FechaCivil },
): Entera[] {
  const { era } = corregida;
  const campos = cambian(era, va);
  const pedidos = dia === leida.vigenteDesde && seInvirtio(n) ? cambian(leida, km) : [];
  const dicenLoMismo = ({ partes: [parte] }: Entera) => {
    const ahi = parte && traducirSegmento(n, parte, parte.vigenteDesde, dia)?.km;
    return !!ahi && pedidos.length > 0 && pedidos.every((c) => ahi[c] === leida[c]);
  };
  return enteras.map((v, i) => {
    if (enteras[i + 1]?.versionId !== era.versionId) return v;
    if (dicenLoMismo(v)) return { ...v, mismosKmAlTerminar: true };
    if (v.enLaVia || campos.some((c) => v[c] === era[c])) return v;
    const cruzado = campos.some((c) => v[elOtro(c)] === era[c]);
    return cruzado && comparten(n, corregida, campos, v).seDuda ? { ...v, ...alReves(v) } : v;
  });
}
