// Seguir a cada extremo de un segmento entre dos numeraciones (T1-517; REQ-RED-003 y REQ-RED-008 a REQ-RED-011). Reglas
// puras, sin base.
//
// Técnico 24.1.3: cambiar las progresivas mueve los números, no la vía. Al invertir un tramo, el extremo que tenía el km
// menor pasa a tener el mayor. Corregir un extremo le llega a las versiones que terminan en ese punto de la vía: si se los
// comparara por número, le cambiaría la otra punta a los días de antes, que son los que congela el acta (contrato 5.4.2 y
// 9.6.7).
import type { Progresivas } from "./elementosEncima.ts";
import { extremosEnMetros } from "./km.ts";
import {
  abarcan,
  type CampoDeKm,
  comienzos,
  type Dias,
  enLaVia,
  imagenes,
  type KmDeUnosDias,
  type Metros,
  menos,
  type Numeraciones,
  unidos,
} from "./numeraciones.ts";
import type { FechaCivil } from "./vigencia.ts";

type Version = Progresivas & Dias;
const enKm = ([desde, hasta]: Metros): Progresivas => ({ kmDesde: desde / 1000, kmHasta: hasta / 1000 });
const elOtro = (campo: CampoDeKm): CampoDeKm => (campo === "kmDesde" ? "kmHasta" : "kmDesde");
const mismaVia = (a: readonly Metros[], b: readonly Metros[]) =>
  JSON.stringify(unidos(a)) === JSON.stringify(unidos(b));

/** El último metro de vía de una punta y el que le sigue hacia adentro: los dos dicen el punto y para qué lado va. */
type Punta = readonly [ultimo: number | undefined, haciaAdentro: number | undefined];
const mismaPunta = (a: Punta, b: Punta) => a[0] === b[0] && (a[1] === b[1] || a[1] === undefined || b[1] === undefined);

/** Las dos puntas de una versión un día, la del km menor primero, y qué vía cubre. */
function leer(n: Numeraciones, v: Version, dia: FechaCivil) {
  const [desde, hasta] = extremosEnMetros(v);
  const metro = (m: number) => (desde <= m && m < hasta ? enLaVia(n, enKm([m, m + 1]), dia)[0]?.[0] : undefined);
  return {
    bajo: [metro(desde), metro(desde + 1)] as Punta,
    alto: [metro(hasta - 1), metro(hasta - 2)] as Punta,
    via: enLaVia(n, v, dia),
  };
}

export type PuntasDeVersion = {
  /** Las versiones seguidas que terminan en el mismo punto de la vía tienen el mismo número. */
  ids: Record<CampoDeKm, number>;
  /** Desde cada día, qué extremo de los que se leyeron es el del km menor. */
  bajoEn: { desde: FechaCivil; campo: CampoDeKm }[];
};

/**
 * Qué extremo de la versión leída es cada extremo de las demás. Va de una numeración a la siguiente, hacia atrás y hacia
 * adelante desde la leída, en la numeración de `dia`. `versiones` va de la primera a la última.
 */
export function puntasDe(
  n: Numeraciones,
  versiones: readonly Version[],
  leida: number,
  dia: FechaCivil,
): PuntasDeVersion[] {
  const lecturas = versiones.flatMap((v, i) =>
    comienzos(n, v).map((desde) => ({
      ...{ i, desde, ...leer(n, v, desde) },
      campo: (v.kmDesde < v.kmHasta ? "kmDesde" : "kmHasta") as CampoDeKm,
      ids: { kmDesde: 0, kmHasta: 1 },
    })),
  );
  type Lectura = (typeof lecturas)[number];
  let ultimoId = 1;
  const seguir = (de: Lectura, a: Lectura) => {
    const invertida = mismaPunta(a.bajo, de.alto) || mismaPunta(a.alto, de.bajo);
    a.campo = invertida ? elOtro(de.campo) : de.campo;
    // Dos versiones con la misma vía tienen los mismos extremos, aunque al correr un tramo hayan quedado en otro lugar.
    const esLaMisma = a.i === de.i || mismaVia(a.via, de.via);
    const [enElBajo, enElAlto] = invertida ? [de.alto, de.bajo] : [de.bajo, de.alto];
    const idDe = (campo: CampoDeKm, sigue: boolean) => (sigue ? de.ids[campo] : ++ultimoId);
    a.ids[a.campo] = idDe(a.campo, esLaMisma || mismaPunta(a.bajo, enElBajo));
    a.ids[elOtro(a.campo)] = idDe(elOtro(a.campo), esLaMisma || mismaPunta(a.alto, enElAlto));
  };
  const inicio = lecturas.findLastIndex((l) => l.i === leida && l.desde <= dia);
  for (let x = inicio; x > 0; x--) seguir(lecturas[x] as Lectura, lecturas[x - 1] as Lectura);
  for (let x = inicio; x < lecturas.length - 1; x++) seguir(lecturas[x] as Lectura, lecturas[x + 1] as Lectura);
  return versiones.map((_v, i) => {
    const suyas = lecturas.filter((l) => l.i === i);
    return { ids: (suyas[0] as Lectura).ids, bajoEn: suyas.map(({ desde, campo }) => ({ desde, campo })) };
  });
}

/**
 * Los km de una versión, en la numeración del día en que empieza, después de sacarle y sumarle la misma vía que se le saca
 * y se le suma a la leída al llevarla `de` unos km `a` otros. `null` si no queda un solo pedazo de vía ese día.
 */
export function moverComo(
  n: Numeraciones,
  v: Version,
  { de, a, dia }: { de: Progresivas; a: Progresivas; dia: FechaCivil },
): Progresivas | null {
  const [era, va] = [extremosEnMetros(de), extremosEnMetros(a)];
  // Si no se cruzan, los días en que la versión no llegaba tan lejos también se corre entera.
  const [seSuma, seSaca]: [Metros[], Metros[]] =
    de.kmDesde < de.kmHasta === a.kmDesde < a.kmHasta
      ? [
          [
            [va[0], era[0]],
            [era[1], va[1]],
          ],
          [
            [era[0], va[0]],
            [va[1], era[1]],
          ],
        ]
      : [[va], menos([era], [va])];
  const [suma, saca] = [seSuma, seSaca].map((partes) => partes.filter(([x, y]) => x < y).map(enKm)) as [
    Progresivas[],
    Progresivas[],
  ];
  const numeros = (km: Progresivas) => imagenes(n, km, dia, v.vigenteDesde);
  const via = (km: Progresivas) => enLaVia(n, km, dia);
  const quedan = menos(
    unidos([...imagenes(n, v, v.vigenteDesde, v.vigenteDesde), ...suma.flatMap(numeros)]),
    saca.flatMap(numeros),
  );
  if (quedan.length === 0) return null;
  const km = enKm(abarcan(quedan));
  const esperada = menos(unidos([...enLaVia(n, v, v.vigenteDesde), ...suma.flatMap(via)]), saca.flatMap(via));
  if (!mismaVia(enLaVia(n, km, v.vigenteDesde), esperada)) return null;
  return v.kmDesde < v.kmHasta ? km : { kmDesde: km.kmHasta, kmHasta: km.kmDesde };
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
    dias: readonly KmDeUnosDias[];
    campos: readonly CampoDeKm[];
    bajoEn: PuntasDeVersion["bajoEn"];
  }[],
): ExtremoDeUnosDias[] {
  const cambios = movidas.flatMap(({ era, dias, campos, bajoEn }) => {
    const antes = extremosEnMetros(era);
    const [primero, ultimo] = [dias[0], dias.at(-1)] as [KmDeUnosDias, KmDeUnosDias];
    const inicios = comienzos(n, { vigenteDesde: primero.vigenteDesde, vigenteHasta: ultimo.vigenteHasta });
    return inicios.flatMap((desde, i): ExtremoDeUnosDias[] => {
      const despues = extremosEnMetros(dias.findLast((d) => d.vigenteDesde <= desde) as KmDeUnosDias);
      const bajo = bajoEn.findLast((b) => b.desde <= desde)?.campo ?? "kmDesde";
      const movidos = ([0, 1] as const).filter((x) => antes[x] !== despues[x]);
      return movidos.map((x) => ({
        campo: movidos.length === 1 && campos.length === 1 ? (campos[0] as CampoDeKm) : x === 0 ? bajo : elOtro(bajo),
        anterior: antes[x] / 1000,
        valor: despues[x] / 1000,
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
