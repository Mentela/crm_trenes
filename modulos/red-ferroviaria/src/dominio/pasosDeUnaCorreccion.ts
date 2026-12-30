// Cómo se corrigen los km de una versión de un segmento sin que cambien los días de las que terminan en el mismo punto, cuando
// de una sola vez no se puede (T1-517; REQ-RED-008 a REQ-RED-011 y REQ-RED-033). Reglas puras, sin base.
//
// Son las correcciones de siempre, «cambio» y «mal-cargado», a veces con un km de paso. Los pasos se ensayan todos juntos, en
// orden y con los controles del guardado: si alguno no se puede, o cambia un día que no es de la versión que se corrige, no se
// indica ninguno. Puede no haber pasos. Esos días son los que congela el acta (contrato 5.4.2 y 9.6.7).
import {
  CAMPOS,
  type Corregida,
  cambian,
  comparten,
  type Entera,
  laDeAlLado,
  viaDe,
} from "./alcanceDeUnaCorreccion.ts";
import type { PedidoDeCorreccionDeSegmento, VersionDeSegmento } from "./correccionDeCapas.ts";
import type { Progresivas } from "./elementosEncima.ts";
import { normalizarKm } from "./km.ts";
import { alReves, type CampoDeKm, mismoSentido, type Numeraciones, traducirSegmento } from "./numeraciones.ts";
import { bordesAdentro } from "./particionDeSegmento.ts";
import { type FechaCivil, rigeEn } from "./vigencia.ts";

type Versiones = readonly VersionDeSegmento[];
/** Las versiones que deja una corrección, sin guardarla, y si pide el acto. */
export type Ensayo = { versiones: Versiones; pideActo: boolean };

/** Lo que se pide, en la numeración de `dia`. */
export type Pedido = {
  leida: VersionDeSegmento;
  km: Progresivas;
  dia: FechaCivil;
  /** En la numeración de qué día se leen los km de una versión mal cargada. */
  seLee: (v: VersionDeSegmento) => FechaCivil;
};

/** Un paso: el primer día en que vale o un día de la versión que se lee, y los km en los números que se piden ahí. */
type Paso = { que: "cambio" | "mal-cargado" | "la pedida"; dia: FechaCivil; km: Progresivas; dePaso?: boolean };
type Camino = { versiones: Versiones; pasos: Paso[]; pideActo: boolean };

const soloKm = ({ kmDesde, kmHasta }: Progresivas): Progresivas => ({ kmDesde, kmHasta });
const la = (vs: Versiones, dia: FechaCivil) => vs.find((v) => rigeEn(v, dia)) as VersionDeSegmento;
const del = ({ kmDesde, kmHasta }: Progresivas) => `del ${kmDesde} al ${kmHasta}`;
const CUANTOS = ["", "un paso", "dos pasos", "tres pasos", "cuatro pasos", "cinco pasos", "seis pasos", "siete pasos"];
/** Cuántas veces se prueba con otro km de paso, por si el primero cae en el punto de otra versión, y cuántas en total. */
const INTENTOS = 4;
const ENSAYOS = 400;

/**
 * Los km de paso de una versión: más corta en esos extremos, un poco o hasta un tramo de más adentro, por si el pedazo que
 * sigue otro día queda separado del resto.
 */
function kmDePaso(n: Numeraciones, v: VersionDeSegmento, campos: readonly CampoDeKm[], intento: number): Progresivas[] {
  const bordes = bordesAdentro(n, v, v.vigenteDesde).sort((a, b) => (v.kmDesde < v.kmHasta ? a - b : b - a));
  const adentroDesde = (puntos: number[]) => [
    ...puntos.slice(1).map((hasta, i) => {
      const largo = hasta - (puntos[i] as number);
      const tanto = (Math.min(1, Math.abs(largo) / 4) * (10 - (intento % 10))) / 10;
      return normalizarKm((puntos[i] as number) + tanto * Math.sign(largo));
    }),
    ...bordes,
  ];
  const puntos = [v.kmDesde, ...bordes, v.kmHasta];
  const desdes = adentroDesde(puntos);
  const hastas = adentroDesde([...puntos].reverse());
  const deUno = {
    kmDesde: desdes.map((kmDesde) => ({ kmDesde, kmHasta: v.kmHasta })),
    kmHasta: hastas.map((kmHasta) => ({ kmDesde: v.kmDesde, kmHasta })),
  };
  const deLosDos = desdes.flatMap((kmDesde) => hastas.map((kmHasta) => ({ kmDesde, kmHasta })));
  const pedidos = campos.length === 2 ? deLosDos : campos.flatMap((c) => deUno[c]);
  const otros = campos.length === 2 ? [] : deLosDos;
  return [...pedidos, ...CAMPOS.flatMap((c) => deUno[c]), ...otros].filter(
    (km) => km.kmDesde !== km.kmHasta && mismoSentido(km, v),
  );
}

/** Con `impiden`, desde qué día rigen las otras que no pueden cambiar ni quedar atrás, si se sabe cuáles son. */
export type LoQueSeCorrige = {
  enteras: readonly Entera[];
  corregida: Corregida;
  van: Progresivas;
  impiden?: readonly FechaCivil[];
};

/**
 * Los pasos para que la versión leída quede como se pidió y ningún otro día cambie, ensayados; `null` si no hay otra versión
 * que cuidar o si así tampoco se puede. `enteras` y `van` están en la numeración de `base`.
 */
export function pasosPara(
  n: Numeraciones,
  base: FechaCivil,
  { enteras, corregida, van, impiden = [] }: LoQueSeCorrige,
  versiones: Versiones,
  pedido: PedidoDeCorreccionDeSegmento,
  { km, dia, seLee }: Pedido,
  /** Cómo quedaría el segmento con otra corrección, o `null` si no se puede. */
  ensayar: (versiones: Versiones, otra: PedidoDeCorreccionDeSegmento) => Ensayo | null,
): string | null {
  const { era, desde } = corregida;
  const lugar = enteras.indexOf(era);
  // Las de después que traen el extremo, una de la otra: hay que separarlas de la última a la primera.
  const despues: { v: Entera; campos: CampoDeKm[] }[] = [];
  let hasta: Corregida = corregida;
  let campos = cambian(era, van);
  let seguidas = 0;
  while (laDeAlLado(enteras, lugar + seguidas, 1)) seguidas++;
  const siguen = enteras.slice(lugar + 1, lugar + 1 + seguidas);
  for (const v of siguen) {
    campos = comparten(n, hasta, campos, v).campos;
    if (campos.length === 0) break;
    despues.push({ v, campos });
    hasta = { era: v, desde: v.vigenteDesde, seLeeDesde: v.vigenteDesde, pedida: [] };
  }
  const hastaCual = siguen.findLastIndex((v) => impiden.includes(v.vigenteDesde));
  for (const v of siguen.slice(despues.length, hastaCual + 1)) despues.push({ v, campos: [...CAMPOS] });
  const anterior = pedido.caso === "cambio" ? undefined : laDeAlLado(enteras, lugar, -1);
  const conAnterior = anterior
    ? cambian(era, van).filter(
        (c) => impiden.includes(anterior.vigenteDesde) || comparten(n, corregida, [c], anterior).campos.length > 0,
      )
    : [];
  if (despues.length === 0 && conAnterior.length === 0) return null;
  // Si con esas no alcanza, también las que siguen: un tramo entero invertido termina en dos puntos con el mismo número.
  const lasQueSiguen = siguen.slice(despues.length);

  // Los pasos son de los km: el valor y la vía les pueden llegar a otras versiones por su cuenta.
  const { valor, via: otraVia, ...deKm } = pedido;
  const hayMas = valor !== undefined || otraVia !== undefined;
  let ensayos = 0;
  const dar = (c: Camino, paso: Paso, otra: PedidoDeCorreccionDeSegmento): Camino | null => {
    if (paso.km.kmDesde === paso.km.kmHasta || ensayos++ > ENSAYOS) return null;
    const e = ensayar(c.versiones, otra);
    return e && { versiones: e.versiones, pasos: [...c.pasos, paso], pideActo: c.pideActo || e.pideActo };
  };
  const cambio = (c: Camino, elDia: FechaCivil, suyos: Progresivas, dePaso = false) => {
    const { versionId } = la(c.versiones, elDia);
    return dar(
      c,
      { que: "cambio", dia: elDia, km: suyos, dePaso },
      { versionId, caso: "cambio", vigenteDesde: elDia, ...suyos },
    );
  };
  /**
   * Como mal cargada, la versión que rige ese día: `suyos`, que van en los números de `numeracion`, en los que se lee. Va para
   * el lado que ya iba, o para el otro.
   */
  const mal = (
    c: Camino,
    elDia: FechaCivil,
    suyos: Progresivas,
    numeracion: FechaCivil,
    { dePaso = false, darVuelta = false } = {},
  ) => {
    const v = la(c.versiones, elDia);
    const leidos = traducirSegmento(n, suyos, numeracion, seLee(v))?.km;
    if (!leidos) return null;
    const enOrden = mismoSentido(leidos, v) !== darVuelta ? leidos : alReves(leidos);
    return dar(
      c,
      { que: "mal-cargado", dia: elDia, km: enOrden, dePaso },
      { versionId: v.versionId, caso: "mal-cargado", ...enOrden },
    );
  };

  const via = (v: VersionDeSegmento) => viaDe(n, v).join();
  const pedida = corregida.pedida.join();
  const quedaBien = (vs: Versiones) =>
    [...new Set([...versiones, ...vs].map((v) => v.vigenteDesde))].every((d) => {
      const esSuya = desde <= d && (era.vigenteHasta === null || d < era.vigenteHasta);
      return via(la(vs, d)) === (esSuya ? pedida : via(la(versiones, d)));
    });
  /** Las de después vuelven a los km que tenían; `alReves`, las que se piden para el otro lado. */
  const devolver = (c: Camino | null, alReves: readonly FechaCivil[] = []): Camino | null => {
    let quedan = c;
    for (const { v } of despues) {
      const dia = v.vigenteDesde;
      quedan = quedan && mal(quedan, dia, soloKm(la(versiones, dia)), dia, { darVuelta: alReves.includes(dia) });
    }
    return quedan && quedaBien(quedan.versiones) ? quedan : null;
  };
  const dadasVuelta = (c: Camino) =>
    despues.map(({ v }) => v.vigenteDesde).filter((dia) => !mismoSentido(la(c.versiones, dia), la(versiones, dia)));
  /** Si se puede, vuelven también con `kmDesde` y `kmHasta` como estaban: el acta los congela (contrato 5.4.2). */
  const terminar = (c: Camino | null): Camino | null => {
    const listo = devolver(c);
    const vueltas = listo ? dadasVuelta(listo) : [];
    if (vueltas.length === 0) return listo;
    const otro = devolver(c, vueltas);
    return otro && dadasVuelta(otro).length < vueltas.length ? otro : listo;
  };

  /** La versión que se corrige, sin tocar los días de antes. */
  function* corregirla(c: Camino, intento: number): Generator<Camino | null> {
    if (conAnterior.length === 0) {
      yield dar(c, { que: "la pedida", dia, km }, deKm);
      // En otra numeración sí le puede llegar a la de antes.
      if (!anterior) return;
    }
    const compartian = losDos ? [...CAMPOS] : conAnterior.length > 0 ? conAnterior : cambian(era, van);
    const guardada = la(c.versiones, desde);
    const final = traducirSegmento(n, van, base, desde)?.km;
    const lados = [false, true].map((darVuelta) => ({ darVuelta }));
    const finales = final ? [final, alReves(final)] : [];
    for (const suyos of finales) yield cambio(c, desde, suyos);
    // El extremo que no compartían no es un cambio: va aparte, y si hace falta, con un km de paso.
    const deUnLado = compartian.length === 1 ? compartian : [];
    const compartidos = deUnLado.flatMap((x) =>
      final ? [final.kmDesde, final.kmHasta].map((suyo) => ({ ...soloKm(guardada), [x]: suyo })) : [],
    );
    const primeros = [
      ...compartidos.filter((x) => mismoSentido(x, guardada)).map((x) => ({ km: x, dePaso: false })),
      ...kmDePaso(n, guardada, compartian, intento).map((x) => ({ km: x, dePaso: true })),
    ];
    for (const { km: suyos, dePaso } of primeros) {
      const primero = cambio(c, desde, suyos, dePaso) ?? (dePaso ? mal(c, desde, suyos, desde, { dePaso }) : null);
      if (!primero) continue;
      for (const lado of lados) yield mal(primero, desde, km, dia, lado);
      for (const otros of finales) yield cambio(primero, desde, otros);
    }
  }

  /** Una versión a unos km de paso: de una vez o, si no se puede, un extremo por vez. */
  const dejarEn = (c: Camino, dia: FechaCivil, paso: Progresivas): Camino | null => {
    const deUnaVez = (de: Camino, suyos: Progresivas) =>
      cambio(de, dia, suyos, true) ?? mal(de, dia, suyos, dia, { dePaso: true });
    const estaba = la(c.versiones, dia);
    const listo = deUnaVez(c, paso);
    if (listo || cambian(estaba, paso).length < 2) return listo;
    for (const campo of CAMPOS) {
      const primero = deUnaVez(c, { ...soloKm(estaba), [campo]: paso[campo] });
      const los2 = primero && deUnaVez(primero, paso);
      if (los2) return los2;
    }
    return null;
  };

  /** Todas las de después, de la última a la primera, en un km de paso. */
  function* separarlas(c: Camino, cuantas: number, intento: number): Generator<Camino> {
    const cual = despues[cuantas - 1];
    if (!cual) {
      yield c;
      return;
    }
    const dia = cual.v.vigenteDesde;
    for (const paso of kmDePaso(n, la(c.versiones, dia), cual.campos, intento + cuantas)) {
      const separada = dejarEn(c, dia, paso);
      if (separada) yield* separarlas(separada, cuantas - 1, intento);
    }
  }

  let losDos = false;
  for (;;) {
    ensayos = 0;
    for (let intento = 0; intento < INTENTOS; intento++) {
      for (const separadas of separarlas({ versiones, pasos: [], pideActo: false }, despues.length, intento)) {
        for (const corregido of corregirla(separadas, intento)) {
          const listo = terminar(corregido);
          if (listo) return comoTexto(listo, despues, conAnterior.length > 0) + (hayMas ? SOLO_LOS_KM : "");
        }
      }
    }
    const otra = lasQueSiguen.shift();
    if (otra) despues.push({ v: otra, campos: [...CAMPOS] });
    else if (losDos) return null;
    else {
      // En la numeración de otro día pueden terminar en el mismo punto también por el otro extremo.
      losDos = true;
      for (const d of despues) d.campos = [...CAMPOS];
    }
  }
}

const SOLO_LOS_KM = ". Los pasos son solo de los km: la vía y el valor se corrigen aparte";

function comoTexto({ pasos, pideActo }: Camino, despues: readonly { v: Entera }[], hayAnterior: boolean): string {
  const [primero, segundo] = pasos as [Paso, Paso | undefined];
  const acto = pideActo ? ". Los pasos piden el acto que respalda esos km" : "";
  const dias =
    despues.length === 0
      ? "Si los días de antes estaban bien"
      : hayAnterior
        ? "Si los días de las otras versiones estaban bien"
        : `Si los días desde el ${despues[0]?.v.vigenteDesde} estaban bien`;
  if (primero.que === "cambio" && !primero.dePaso && segundo?.que !== "cambio") {
    const aparte = segundo ? `, y después, como «mal-cargado», ${del(segundo.km)}` : "";
    if (despues.length === 0)
      return `${dias}, va como «cambio», desde el ${primero.dia} y con los km de ese día: ${del(primero.km)}${aparte}${acto}`;
  }
  const dichos = pasos.map(({ que, dia, km, dePaso }) => {
    const y = dePaso ? ", que es solo de paso" : "";
    if (que === "la pedida") return "esta misma corrección";
    if (que === "mal-cargado") return `la versión que rige el ${dia}, como «mal-cargado», ${del(km)}${y}`;
    return `un «cambio» desde el ${dia}, ${del(km)}${y}`;
  });
  return `${dias}, va en ${CUANTOS[pasos.length] ?? `${pasos.length} pasos`}: ${dichos.slice(0, -1).join("; después ")}, y al final ${dichos.at(-1)}${acto}`;
}
