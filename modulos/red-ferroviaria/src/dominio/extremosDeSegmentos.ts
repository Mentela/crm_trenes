// Seguir a cada extremo de un segmento entre dos numeraciones (T1-517; REQ-RED-003 y REQ-RED-008 a REQ-RED-011). Reglas
// puras, sin base.
//
// Técnico 24.1.3: cambiar las progresivas mueve los números, no la vía. Al invertir un tramo, el extremo que tenía el km
// menor pasa a tener el mayor. Corregir un extremo le llega a las versiones que terminan en ese punto de la vía: si se los
// comparara por número, le cambiaría la otra punta a los días de antes, que son los que congela el acta (contrato 5.4.2 y
// 9.6.7).
import type { Progresivas } from "./elementosEncima.ts";
import { enMetros, extremosEnMetros } from "./km.ts";
import {
  abarcan,
  type CampoDeKm,
  comienzos,
  type Dias,
  enLaVia,
  imagenes,
  type KmDeUnosDias,
  type Metros,
  type Numeraciones,
  unidos,
} from "./numeraciones.ts";
import type { FechaCivil } from "./vigencia.ts";

type Version = Progresivas & Dias;
const CAMPOS = ["kmDesde", "kmHasta"] as const;
const enKm = ([desde, hasta]: Metros): Progresivas => ({ kmDesde: desde / 1000, kmHasta: hasta / 1000 });
const elOtro = (campo: CampoDeKm): CampoDeKm => (campo === "kmDesde" ? "kmHasta" : "kmDesde");
const alReves = ({ kmDesde, kmHasta }: Progresivas): Progresivas => ({ kmDesde: kmHasta, kmHasta: kmDesde });
const menor = (km: Progresivas): CampoDeKm => (km.kmDesde < km.kmHasta ? "kmDesde" : "kmHasta");
const mismaVia = (a: readonly Metros[], b: readonly Metros[]) =>
  JSON.stringify(unidos(a)) === JSON.stringify(unidos(b));

/** El último metro de vía de una punta y el que le sigue hacia adentro: los dos dicen el punto y para qué lado va. */
type Punta = readonly [ultimo: number | undefined, haciaAdentro: number | undefined];
const mismaPunta = (a: Punta, b: Punta) => a[0] === b[0] && (a[1] === b[1] || a[1] === undefined || b[1] === undefined);

/** Las dos puntas de una versión un día, la del km menor primero, y qué vía cubre. */
function leer(n: Numeraciones, v: Progresivas, dia: FechaCivil) {
  const [desde, hasta] = extremosEnMetros(v);
  const metro = (m: number) => (desde <= m && m < hasta ? enLaVia(n, enKm([m, m + 1]), dia)[0]?.[0] : undefined);
  return {
    bajo: [metro(desde), metro(desde + 1)] as Punta,
    alto: [metro(hasta - 1), metro(hasta - 2)] as Punta,
    via: enLaVia(n, v, dia),
  };
}

/** Si el km menor de un día es la punta del mayor del otro. */
const estanInvertidas = (a: { bajo: Punta; alto: Punta }, b: { bajo: Punta; alto: Punta }) =>
  (mismaPunta(a.bajo, b.alto) || mismaPunta(a.alto, b.bajo)) &&
  !(mismaPunta(a.bajo, b.bajo) || mismaPunta(a.alto, b.alto));

/** El número que tiene otro día la punta de unos km, y si ahí es también la del km menor o la del mayor. */
function puntaEn(n: Numeraciones, km: Progresivas, campo: CampoDeKm, dia: FechaCivil, aDia: FechaCivil): number {
  const [desde, hasta] = extremosEnMetros(km);
  const esBajo = campo === menor(km);
  const suya = esBajo ? enKm([desde, desde + 1]) : enKm([hasta - 1, hasta]);
  const [abajo, arriba] = abarcan(imagenes(n, suya, dia, aDia));
  if (hasta - desde < 2) return esBajo ? abajo : arriba;
  const adentro = abarcan(imagenes(n, enKm(esBajo ? [desde, desde + 2] : [hasta - 2, hasta]), dia, aDia));
  return adentro[0] === abajo ? abajo : arriba;
}

export type PuntasDeVersion = {
  /** Las versiones seguidas que terminan en el mismo punto de la vía tienen el mismo número. */
  ids: Record<CampoDeKm, number>;
  /** Desde cada día, qué extremo de los que se leyeron es el del km menor. */
  bajoEn: { desde: FechaCivil; campo: CampoDeKm }[];
};

/**
 * Qué extremo de la versión leída es cada extremo de las demás. Va de una numeración a la siguiente, hacia atrás y hacia
 * adelante desde la leída, en la numeración de `dia`. `versiones` va de la primera a la última. De una versión a la otra
 * es el mismo si es el mismo campo y el mismo punto; el campo solo cambia adentro de una versión que rige a los dos lados
 * de una inversión, porque conserva los números.
 */
export function puntasDe(
  n: Numeraciones,
  versiones: readonly Version[],
  leida: number,
  dia: FechaCivil,
): PuntasDeVersion[] {
  const lecturas = versiones.flatMap((v, i) =>
    comienzos(n, v).map((desde) => ({ i, v, desde, alReves: false, ids: { kmDesde: 0, kmHasta: 1 } })),
  );
  type Lectura = (typeof lecturas)[number];
  let ultimoId = 1;
  const seguir = (de: Lectura, a: Lectura) => {
    if (a.i === de.i) {
      a.alReves = de.alReves !== estanInvertidas(leer(n, a.v, a.desde), leer(n, de.v, de.desde));
      a.ids = de.ids;
      return;
    }
    a.alReves = de.alReves;
    const idDe = (campo: CampoDeKm) => {
      const suyo = a.alReves ? elOtro(campo) : campo;
      return puntaEn(n, de.v, suyo, de.desde, a.desde) === enMetros(a.v[suyo]) ? de.ids[campo] : ++ultimoId;
    };
    a.ids = { kmDesde: idDe("kmDesde"), kmHasta: idDe("kmHasta") };
  };
  const inicio = lecturas.findLastIndex((l) => l.i === leida && l.desde <= dia);
  for (let x = inicio; x > 0; x--) seguir(lecturas[x] as Lectura, lecturas[x - 1] as Lectura);
  for (let x = inicio; x < lecturas.length - 1; x++) seguir(lecturas[x] as Lectura, lecturas[x + 1] as Lectura);
  return versiones.map((v, i) => {
    const suyas = lecturas.filter((l) => l.i === i);
    const bajoEn = suyas.map(({ desde, alReves }) => ({ desde, campo: alReves ? elOtro(menor(v)) : menor(v) }));
    return { ids: (suyas[0] as Lectura).ids, bajoEn };
  });
}

/** Unos km y cómo quedan al corregirlos, en la numeración de `dia`. */
export type Correccion = { de: Progresivas; a: Progresivas; dia: FechaCivil };

/** Los mismos km con los números de otro día, o `null` si ese día no son un solo pedazo de vía. */
function enOtroDia(n: Numeraciones, km: Progresivas, dia: FechaCivil, aDia: FechaCivil): Metros | null {
  const metros = abarcan(imagenes(n, km, dia, aDia));
  return mismaVia(enLaVia(n, enKm(metros), aDia), enLaVia(n, km, dia)) ? metros : null;
}
const conCampos = ([bajo, alto]: Metros, campoBajo: CampoDeKm): Progresivas => {
  const km = enKm([bajo, alto]);
  return campoBajo === "kmDesde" ? km : { kmDesde: km.kmHasta, kmHasta: km.kmDesde };
};

/**
 * La misma corrección con los números de otro día; `null` si alguno de los dos ese día no es un solo pedazo de vía. Cada
 * extremo conserva su campo: `kmDesde` puede pasar a ser el mayor.
 */
function correccionEn(n: Numeraciones, { de, a, dia }: Correccion, aDia: FechaCivil): Correccion | null {
  const [era, va] = [enOtroDia(n, de, dia, aDia), enOtroDia(n, a, dia, aDia)];
  if (!era || !va) return null;
  const bajo = (km: Progresivas, metros: Metros) =>
    estanInvertidas(leer(n, enKm(metros), aDia), leer(n, km, dia)) ? elOtro(menor(km)) : menor(km);
  const bajoEra = bajo(de, era);
  // Si se lo lleva entero a un tramo que cuenta para el otro lado, el extremo del km menor pasa a ser el del mayor. Si no
  // sale de donde estaba, cada uno sigue de su lado, salvo que se haya pedido darlo vuelta.
  const lejos = Math.max(era[0], va[0]) >= Math.min(era[1], va[1]);
  const enElLugar = menor(de) === menor(a) ? bajoEra : elOtro(bajoEra);
  return { de: conCampos(era, bajoEra), a: conCampos(va, lejos ? bajo(a, va) : enElLugar), dia: aDia };
}

/**
 * Los km de una versión, en la numeración del día en que empieza, después de moverle los extremos que tenga iguales a los de
 * la que se corrigió. Es lo que habría hecho la misma corrección antes de correr el tramo. `undefined` si no tiene ninguno
 * de los que se mueven, y `null` si los tiene y no le queda un solo pedazo de vía.
 */
export function moverComoLaDeAlLado(
  n: Numeraciones,
  v: Version,
  correccion: Correccion,
): Progresivas | null | undefined {
  const { de, a, dia } = correccion;
  const ahi = v.vigenteDesde;
  const km: Progresivas = { kmDesde: v.kmDesde, kmHasta: v.kmHasta };
  const enEseDia = correccionEn(n, correccion, ahi);
  const cambian = CAMPOS.filter((c) =>
    enEseDia
      ? v[c] === enEseDia.de[c] && enEseDia.de[c] !== enEseDia.a[c]
      : de[c] !== a[c] && puntaEn(n, de, c, dia, ahi) === enMetros(v[c]),
  );
  const eraLaMisma = mismaVia(enLaVia(n, v, ahi), enLaVia(n, de, dia));
  if (cambian.length === 0) return !enEseDia && eraLaMisma ? null : undefined;
  const entre = (x: number, y: number, deDia: FechaCivil) =>
    x === y ? [] : enLaVia(n, enKm(extremosEnMetros({ kmDesde: x, kmHasta: y })), deDia);
  for (const c of cambian) {
    km[c] = enEseDia ? enEseDia.a[c] : puntaEn(n, a, c, dia, ahi) / 1000;
    // Ese día la leída o la pedida estaban en pedazos: lo que se le saca o se le suma tiene que ser la misma vía.
    if (!enEseDia && !mismaVia(entre(de[c], a[c], dia), entre(v[c], km[c], ahi))) return null;
  }
  // Si no era igual a la que se corrigió y un extremo pasó para el otro lado del que sigue, no le quedaba vía.
  if (km.kmDesde === km.kmHasta || (menor(km) !== menor(v) && !eraLaMisma)) return null;
  return km;
}

/** Cómo le llega la corrección a una versión. */
export type VersionAlcanzada = Pick<PuntasDeVersion, "bajoEn"> & {
  /** Los km corregidos, en la numeración de `dia`: los que tenía si no cambian y `null` si ahí no se puede. */
  km: Progresivas | null;
  dia: FechaCivil;
  /** Las versiones seguidas a las que les llega la corrección de un extremo tienen el mismo número. */
  ids: Record<CampoDeKm, number>;
};

/**
 * Hasta dónde llega una corrección y cómo queda cada versión. Va de una a la que sigue, para atrás y para adelante de la
 * leída: cada una se mueve como la de al lado, y se corta en la primera que no comparte ningún extremo de los que cambian.
 */
export function seguirCorreccion(
  n: Numeraciones,
  versiones: readonly Version[],
  leida: number,
  correccion: Correccion,
): VersionAlcanzada[] {
  const puntas = puntasDe(n, versiones, leida, correccion.dia);
  const deLaLeida = (puntas[leida] as PuntasDeVersion).ids;
  const corregidos = CAMPOS.filter((c) => correccion.de[c] !== correccion.a[c]);
  const alcance = versiones.map((v, i) => {
    const { bajoEn, ids } = puntas[i] as PuntasDeVersion;
    const { kmDesde, kmHasta, vigenteDesde: dia } = v;
    // La que termina en ese punto y ya tenía lo que se le suma también se nombra, aunque sus km no cambien.
    const llega = corregidos.filter((c) => ids[c] === deLaLeida[c]);
    return { bajoEn, km: { kmDesde, kmHasta } as Progresivas | null, dia, llega };
  });
  for (const paso of [-1, 1]) {
    let actual: Correccion = correccion;
    for (let i = leida; versiones[i + paso]; i += paso) {
      const [v, otra] = [versiones[i], versiones[i + paso]] as [Version, Version];
      if (paso < 0 ? otra.vigenteHasta !== v.vigenteDesde : v.vigenteHasta !== otra.vigenteDesde) break;
      const sale = paso < 0 ? v.vigenteDesde : (comienzos(n, v).at(-1) as FechaCivil);
      const alSalir = correccionEn(n, actual, sale);
      // Entre dos numeraciones suyas, una versión conserva los números y no los puntos.
      if (alSalir) actual = { ...alSalir, a: menor(alSalir.de) === menor(v) ? alSalir.a : alReves(alSalir.a), de: v };
      const dia = paso < 0 ? (comienzos(n, otra).at(-1) as FechaCivil) : otra.vigenteDesde;
      const km = moverComoLaDeAlLado(n, { ...otra, vigenteDesde: dia }, actual);
      if (km === undefined) break;
      const suya = alcance[i + paso] as (typeof alcance)[number];
      const bajo = suya.bajoEn.findLast((b) => b.desde <= dia)?.campo;
      const cambian = CAMPOS.filter((c) => km === null || km[c] !== otra[c]);
      const nombres = cambian.map((c) => (bajo === menor(otra) ? c : elOtro(c)));
      Object.assign(suya, { km, dia, llega: [...suya.llega, ...(corregidos.length === 1 ? corregidos : nombres)] });
      if (km === null) break;
      actual = { de: otra, a: km, dia };
    }
  }
  // Si llega a una de más allá, pasa por esta, aunque con las progresivas de esos días no la mueva.
  const llegaA = (campo: CampoDeKm, i: number) =>
    i === leida || alcance.some(({ llega }, j) => llega.includes(campo) && (i < leida ? j <= i : j >= i));
  const idDe = (campo: CampoDeKm, i: number) => (llegaA(campo, i) ? 0 : i + 1);
  return alcance.map(({ llega: _llega, ...suya }, i) => ({
    ...suya,
    ids: { kmDesde: idDe("kmDesde", i), kmHasta: idDe("kmHasta", i) },
  }));
}

export type ExtremoDeUnosDias = Dias & { campo: CampoDeKm; anterior: number; valor: number };

/**
 * Lo que cambió cada extremo, con el número que tenía y el que tiene en cada numeración. El campo es el de la versión que
 * se leyó: si el tramo se invirtió, su `kmHasta` pudo ser el km menor los días de antes.
 */
export function extremosPorNumeracion(
  n: Numeraciones,
  movidas: readonly {
    era: Version;
    /** Cómo queda, en la numeración de `dia`. */
    km: Progresivas;
    dia: FechaCivil;
    dias: readonly KmDeUnosDias[];
    campos: readonly CampoDeKm[];
    bajoEn: PuntasDeVersion["bajoEn"];
  }[],
): ExtremoDeUnosDias[] {
  const cambios = movidas.flatMap(({ era, km, dia, dias, campos, bajoEn }) => {
    const antes = extremosEnMetros(era);
    const [primero, ultimo] = [dias[0], dias.at(-1)] as [KmDeUnosDias, KmDeUnosDias];
    const inicios = comienzos(n, { vigenteDesde: primero.vigenteDesde, vigenteHasta: ultimo.vigenteHasta });
    return inicios.flatMap((desde, i): ExtremoDeUnosDias[] => {
      const despues = extremosEnMetros(dias.findLast((d) => d.vigenteDesde <= desde) as KmDeUnosDias);
      const bajo = bajoEn.findLast((b) => b.desde <= desde)?.campo ?? "kmDesde";
      // Al llevarlo a otro lado, el extremo que tenía el km menor pudo pasar a tener el mayor.
      const ahi = correccionEn(n, { de: era, a: km, dia }, desde);
      const cruzados = ahi !== null && menor(ahi.de) !== menor(ahi.a);
      const queda = (x: 0 | 1) => despues[cruzados ? ((1 - x) as 0 | 1) : x];
      const movidos = ([0, 1] as const).filter((x) => antes[x] !== queda(x));
      return movidos.map((x) => ({
        campo: movidos.length === 1 && campos.length === 1 ? (campos[0] as CampoDeKm) : x === 0 ? bajo : elOtro(bajo),
        anterior: antes[x] / 1000,
        valor: queda(x) / 1000,
        vigenteDesde: desde,
        vigenteHasta: inicios[i + 1] ?? ultimo.vigenteHasta,
      }));
    });
  });
  const juntos: ExtremoDeUnosDias[] = [];
  for (const c of cambios.sort((a, b) =>
    a.campo !== b.campo ? (a.campo < b.campo ? -1 : 1) : a.vigenteDesde < b.vigenteDesde ? -1 : 1,
  )) {
    const u = juntos.at(-1);
    const sigue = u?.campo === c.campo && u.vigenteHasta === c.vigenteDesde;
    if (u && sigue && u.anterior === c.anterior && u.valor === c.valor) u.vigenteHasta = c.vigenteHasta;
    else juntos.push({ ...c });
  }
  return juntos;
}
