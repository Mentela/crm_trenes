// Listados de ramales del anexo I (REQ-RED-002 y REQ-RED-004). Reglas puras, sin base: la aplicación lee la planilla
// con esto, agrega los rechazos que salen de la base (un ramal de otra línea, una superposición con un tramo ya
// cargado) y cierra el informe.
//
// PBCP Belgrano anexo 1, p. 22; PBCP San Martín anexo 1, p. 24; PBCP Urquiza anexo 1, p. 21–22 («Ramales objeto de la
// Concesión»): cada fila es un tramo de un ramal entre dos estaciones, con km desde, km hasta, longitud y, en San
// Martín, número de vías y km-vía, clasificado en operación o sin operación. Técnico 25.3.7.10: los km son las
// progresivas globales del ramal. Contrato 5.2.7 y hallazgos 09, 10, 12 y 13: los listados tienen errores; la carga no
// los corrige en silencio: rechaza u observa la fila y la deja en el informe.
import { ErrorDeDominio } from "@crm/nucleo";
import {
  type EntradaDelInforme,
  type EntradaSinArchivo,
  type MotivoDeCarga,
  observacion,
  ordenarEntradas,
  rechazo,
} from "./informeDeCarga.ts";
import { enMetros, normalizarKm } from "./km.ts";
import { type FilaDePlanilla, leerPlanilla } from "./planilla.ts";
import { buscarSuperpuesto, type ExtensionDeTramo } from "./tramos.ts";
import type { FechaCivil } from "./vigencia.ts";

/** Columnas de la planilla de un listado de ramales; `vias` y `km_via` van vacías en las líneas que no las imprimen. */
export const COLUMNAS_DE_RAMALES = [
  "pagina",
  "fila",
  "ramal",
  "entre",
  "km_desde",
  "km_hasta",
  "longitud",
  "vias",
  "km_via",
  "situacion",
] as const;
type Columna = (typeof COLUMNAS_DE_RAMALES)[number];

/** Clasificación de cada tramo en el listado: en operación o sin operación. */
export type SituacionEnElListado = "en-operacion" | "sin-operacion";

/** Si el tramo es de la concesión o queda más allá de un límite (REQ-RED-007). */
export type AlcanceDelTramo = "concesion" | "fuera-de-la-concesion";

/** Una fila del listado que se carga: el tramo con todos sus campos y su origen. */
export type TramoDelListado = {
  /** Id del ramal en la red (`idDeRamal` del código impreso). */
  ramal: string;
  /** El código del ramal tal como lo imprime el listado. */
  codigoDeRamal: string;
  entre: string | null;
  kmDesde: number;
  kmHasta: number;
  /** La diferencia de progresivas en valor absoluto (lo que vale). */
  longitud: number;
  /** La longitud que imprime el listado (lo que dice el pliego). */
  longitudImpresa: number;
  vias: number | null;
  kmViaImpreso: number | null;
  situacion: SituacionEnElListado;
  alcance: AlcanceDelTramo;
  origen: { archivo: string; pagina: number; fila: number };
  lineaDelArchivo: number;
  texto: string;
  /** Los motivos por los que la fila queda observada (vacío si no tiene). */
  observaciones: MotivoDeCarga[];
};

/** Lo que el listado imprime como totales y lo que suma la carga. */
export const CONCEPTOS_DE_TOTAL = [
  "enOperacion",
  "sinOperacion",
  "kmDeRamal",
  "kmVia",
  "kmViaEnOperacion",
  "kmViaSinOperacion",
] as const;
export type ConceptoDeTotal = (typeof CONCEPTOS_DE_TOTAL)[number];

/** Un total: el calculado con las filas cargadas, el impreso y la diferencia (calculado − impreso), en km. */
export type ComparacionDeTotal = { calculado: number | null; impreso: number | null; diferencia: number | null };

export type HuecoEntreTramos = { ramal: string; kmDesde: number; kmHasta: number; longitud: number };

/** El informe de la carga de un listado de ramales. Importar dos veces el mismo archivo da el mismo informe. */
export type InformeDeListadoDeRamales = {
  archivo: string;
  filas: { leidas: number; cargadas: number; observadas: number; rechazadas: number; totales: number };
  /** Las filas rechazadas y las observadas, por línea del archivo. */
  entradas: EntradaDelInforme[];
  /** Los km sin tramo entre dos tramos cargados del mismo ramal. */
  huecos: HuecoEntreTramos[];
  totales: Record<ConceptoDeTotal, ComparacionDeTotal>;
};

/** Lo que deja el análisis puro, antes de los rechazos que salen de la base. */
export type ListadoAnalizado = {
  archivo: string;
  leidas: number;
  filasDeTotales: number;
  tramos: TramoDelListado[];
  entradas: EntradaSinArchivo[];
  totalesImpresos: Partial<Record<ConceptoDeTotal, number>>;
};

/** Un límite de la concesión que rige en la fecha de la carga. */
export type LimiteParaLaCarga = { ramal: string; km: number };

/** Lo que ya se sabe de una fila cargada antes (T1-497). `original` es como se cargó, y `vigente`, como quedó corregida. */
export type FilaYaDecidida = {
  original: DatosDeFila;
  vigente: DatosDeFila;
  /** El tramo que vale hoy, si tiene. */
  tramoId: string | null;
  tramoDadoDeBaja: boolean;
  /** Sin tramo: el tramo con el que se superpone desde la baja del límite que la dejaba afuera (T1-433). */
  superpuestaCon: string | null;
};
/** Lo que dice una fila del listado, sin su origen ni su alcance. */
export type DatosDeFila = Pick<
  TramoDelListado,
  "ramal" | "entre" | "kmDesde" | "kmHasta" | "longitudImpresa" | "vias" | "kmViaImpreso" | "situacion"
>;

/** Un rechazo que decide la aplicación con datos de la base. */
export type RechazoPosterior = { lineaDelArchivo: number; motivo: MotivoDeCarga; detalle: string };

const RE_ID = /^[a-z0-9][a-z0-9-]*$/;

/**
 * Id del ramal en la red a partir del código impreso: minúsculas, sin tildes, con guiones en vez de espacios
 * («C14» → «c14», «Nueva Traza» → «nueva-traza»). `null` si no queda nada que sea un código.
 */
export function idDeRamal(codigo: string): string | null {
  const id = codigo
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLowerCase()
    .trim()
    .replace(/[\s_/.]+/g, "-")
    .replace(/[^a-z0-9-]/g, "")
    .replace(/-+/g, "-")
    .replace(/^-|-$/g, "");
  return RE_ID.test(id) ? id : null;
}

const sinTildes = (texto: string) =>
  texto
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLowerCase()
    .replace(/[\s-]+/g, " ")
    .trim();

const SITUACIONES: Record<string, SituacionEnElListado> = {
  "en operacion": "en-operacion",
  "sin operacion": "sin-operacion",
};

const CONCEPTOS: Record<string, ConceptoDeTotal> = {
  "en operacion": "enOperacion",
  "sin operacion": "sinOperacion",
  "": "kmDeRamal",
  total: "kmDeRamal",
  longitud: "kmDeRamal",
  "km de ramal": "kmDeRamal",
  "km via": "kmVia",
  "km via en operacion": "kmViaEnOperacion",
  "km via sin operacion": "kmViaSinOperacion",
};

/** Km en el formato de los listados: punto de miles, coma decimal y tres decimales («7.165,092»). */
export function formatearKm(km: number): string {
  const metros = enMetros(km);
  const signo = metros < 0 ? "-" : "";
  const absoluto = Math.abs(metros);
  const entero = Math.floor(absoluto / 1000)
    .toString()
    .replace(/\B(?=(\d{3})+(?!\d))/g, ".");
  return `${signo}${entero},${String(absoluto % 1000).padStart(3, "0")}`;
}

const esTotal = (fila: FilaDePlanilla<Columna>) => /^total/i.test(fila.celdas.ramal);

function leerKm(celda: string): number | undefined {
  try {
    return normalizarKm(celda);
  } catch (error) {
    if (error instanceof ErrorDeDominio) return undefined;
    throw error;
  }
}

/** Extremos en metros de menor a mayor (vale para progresivas descendentes, técnico anexo III). */
const extremos = (t: Pick<TramoDelListado, "kmDesde" | "kmHasta">): [number, number] => {
  const a = enMetros(t.kmDesde);
  const b = enMetros(t.kmHasta);
  return a < b ? [a, b] : [b, a];
};

const describirFila = (t: TramoDelListado) =>
  `la fila ${t.origen.fila} de la página ${t.origen.pagina} (km ${formatearKm(t.kmDesde)} a ` +
  `${formatearKm(t.kmHasta)} del ramal ${t.codigoDeRamal})`;

/**
 * Lee la planilla de un listado de ramales y decide, fila por fila y en el orden del archivo, qué se carga, qué se
 * observa y qué se rechaza. Las filas «TOTAL» son los totales impresos (el concepto en la columna `entre` y la cifra en
 * `longitud` o en `km_via`). `limites` son los límites de la concesión que rigen en la fecha de la carga.
 *
 * `yaDecidida` da lo que se decidió sobre una fila cargada antes (T1-497): la que alguien corrigió vale como quedó, y la que
 * se quedó sin tramo a propósito se rechaza y no le ocupa los km a otra. Así repetir la importación no deshace nada, y el
 * informe dice lo que vale.
 */
export function analizarListadoDeRamales(
  entrada: { archivo: string; contenido: string },
  limites: readonly LimiteParaLaCarga[],
  yaDecidida: (origen: { pagina: number; fila: number }) => FilaYaDecidida | undefined = () => undefined,
): ListadoAnalizado {
  const { filas, rechazos } = leerPlanilla(entrada.contenido, COLUMNAS_DE_RAMALES);
  const entradas: EntradaSinArchivo[] = [...rechazos];
  const tramos: TramoDelListado[] = [];
  const totalesImpresos: Partial<Record<ConceptoDeTotal, number>> = {};
  let filasDeTotales = 0;

  for (const fila of filas) {
    if (esTotal(fila)) {
      filasDeTotales += 1;
      leerTotal(fila, totalesImpresos, entradas);
      continue;
    }
    const leida = leerTramo(fila, entrada.archivo, entradas);
    if (!leida) continue;
    const previa = yaDecidida(leida.origen);
    const tramo = previa ? comoVale(leida, previa) : leida;
    if (previa?.tramoDadoDeBaja && diceLoMismo(tramo, previa.vigente)) {
      entradas.push(
        rechazo(fila, "fila-sin-tramo", "Su tramo se dio de baja: sigue cargada, pero no es de la concesión"),
      );
      continue;
    }
    const rechazado =
      rechazoPorLimite(tramo, limites) ??
      rechazoPorNoTenerTramo(tramo, previa, limites) ??
      rechazoContraLoCargado(tramo, tramos);
    if (rechazado) {
      entradas.push(rechazo(fila, rechazado.motivo, rechazado.detalle));
      continue;
    }
    if (tramo !== leida) {
      tramo.observaciones.push("fila-corregida");
      entradas.push(
        observacion(
          fila,
          "fila-corregida",
          `Se corrigió después de cargarla: vale del km ${formatearKm(tramo.kmDesde)} al ${formatearKm(tramo.kmHasta)} ` +
            `del ramal ${tramo.codigoDeRamal}, ${tramo.situacion === "en-operacion" ? "en operación" : "sin operación"}`,
        ),
      );
    }
    observar(tramo, limites, entradas);
    tramos.push(tramo);
  }

  return {
    archivo: entrada.archivo,
    leidas: filas.length + rechazos.length,
    filasDeTotales,
    tramos,
    entradas,
    totalesImpresos,
  };
}

/** La fila del archivo dice lo mismo que la cargada. El código del ramal cuenta por su id: «U2» y «u2» son el mismo. */
export const diceLoMismo = (a: DatosDeFila, b: DatosDeFila) =>
  a.ramal === b.ramal &&
  a.entre === b.entre &&
  a.kmDesde === b.kmDesde &&
  a.kmHasta === b.kmHasta &&
  a.longitudImpresa === b.longitudImpresa &&
  a.vias === b.vias &&
  a.kmViaImpreso === b.kmViaImpreso &&
  a.situacion === b.situacion;

/** La fila del archivo, o la corregida si lo que trae es lo que se cargó mal. Un archivo ya corregido queda como está. */
function comoVale(leida: TramoDelListado, { original, vigente }: FilaYaDecidida): TramoDelListado {
  if (!diceLoMismo(leida, original) || diceLoMismo(original, vigente)) return leida;
  return {
    ...leida,
    ramal: vigente.ramal,
    codigoDeRamal: vigente.ramal === leida.ramal ? leida.codigoDeRamal : vigente.ramal,
    entre: vigente.entre,
    kmDesde: vigente.kmDesde,
    kmHasta: vigente.kmHasta,
    longitud: Math.abs(enMetros(vigente.kmHasta) - enMetros(vigente.kmDesde)) / 1000,
    longitudImpresa: vigente.longitudImpresa,
    vias: vigente.vias,
    kmViaImpreso: vigente.kmViaImpreso,
    situacion: vigente.situacion,
    observaciones: [],
  };
}

function leerTotal(
  fila: FilaDePlanilla<Columna>,
  totales: Partial<Record<ConceptoDeTotal, number>>,
  entradas: EntradaSinArchivo[],
) {
  const concepto = CONCEPTOS[sinTildes(fila.celdas.entre)];
  if (!concepto) {
    entradas.push(
      observacion(fila, "total-desconocido", `El total «${fila.celdas.entre}» no es uno de los que compara la carga`),
    );
    return;
  }
  const celda = fila.celdas.longitud !== "" ? fila.celdas.longitud : fila.celdas.km_via;
  const km = leerKm(celda);
  if (km === undefined) {
    entradas.push(rechazo(fila, "numero-invalido", `El total «${celda}» no es un número de km`));
    return;
  }
  if (totales[concepto] !== undefined) {
    entradas.push(rechazo(fila, "duplicado", `El listado ya imprime el total «${fila.celdas.entre}»`));
    return;
  }
  totales[concepto] = km;
}

function leerTramo(
  fila: FilaDePlanilla<Columna>,
  archivo: string,
  entradas: EntradaSinArchivo[],
): TramoDelListado | undefined {
  const c = fila.celdas;
  const rechazar = (motivo: MotivoDeCarga, detalle: string) => {
    entradas.push(rechazo(fila, motivo, detalle));
    return undefined;
  };
  const ramal = idDeRamal(c.ramal);
  if (ramal === null) return rechazar("sin-ramal", "La fila no dice de qué ramal es");
  const vacias = (["km_desde", "km_hasta", "longitud", "situacion"] as const).filter((columna) => c[columna] === "");
  if (vacias.length > 0) {
    return rechazar("celda-vacia", `Falta un dato obligatorio: ${vacias.join(", ")}`);
  }
  const kmDesde = leerKm(c.km_desde);
  const kmHasta = leerKm(c.km_hasta);
  if (kmDesde === undefined || kmHasta === undefined) {
    const malas = [kmDesde === undefined ? c.km_desde : null, kmHasta === undefined ? c.km_hasta : null];
    return rechazar(
      "progresiva-invalida",
      `No es una progresiva válida: ${malas
        .filter((m) => m !== null)
        .map((m) => `«${m}»`)
        .join(" y ")} (por ejemplo 7.165,092: punto de miles y coma decimal)`,
    );
  }
  const longitudImpresa = leerKm(c.longitud);
  if (longitudImpresa === undefined || longitudImpresa < 0) {
    return rechazar("numero-invalido", `La longitud «${c.longitud}» no es un número de km`);
  }
  let vias: number | null = null;
  if (c.vias !== "") {
    if (!/^[1-9]$/.test(c.vias))
      return rechazar("numero-invalido", `El número de vías «${c.vias}» no es un entero de 1 a 9`);
    vias = Number(c.vias);
  }
  let kmViaImpreso: number | null = null;
  if (c.km_via !== "") {
    const kmVia = leerKm(c.km_via);
    if (kmVia === undefined || kmVia < 0)
      return rechazar("numero-invalido", `El km-vía «${c.km_via}» no es un número de km`);
    kmViaImpreso = kmVia;
  }
  const situacion = SITUACIONES[sinTildes(c.situacion)];
  if (!situacion) {
    return rechazar("situacion-invalida", `La situación «${c.situacion}» no es «en operación» ni «sin operación»`);
  }
  // REQ-RED-002: la longitud es la diferencia de progresivas en valor absoluto; un tramo sin largo no es un tramo.
  const metros = Math.abs(enMetros(kmHasta) - enMetros(kmDesde));
  if (metros === 0) {
    return rechazar(
      "longitud-cero",
      `El km desde y el km hasta coinciden (${formatearKm(kmDesde)}): el tramo no tiene largo`,
    );
  }
  return {
    ramal,
    codigoDeRamal: c.ramal,
    entre: c.entre === "" ? null : c.entre,
    kmDesde,
    kmHasta,
    longitud: metros / 1000,
    longitudImpresa,
    vias,
    kmViaImpreso,
    situacion,
    alcance: "concesion",
    origen: { archivo, pagina: fila.pagina, fila: fila.fila },
    lineaDelArchivo: fila.lineaDelArchivo,
    texto: fila.texto,
    observaciones: [],
  };
}

/**
 * Una fila cargada que ningún límite deja afuera y no tiene tramo no es de la concesión, y no les ocupa los km a las demás
 * del archivo: que entre se pide a propósito (T1-497). La que está más allá de un límite se sigue cargando «fuera».
 */
function rechazoPorNoTenerTramo(
  tramo: TramoDelListado,
  previa: FilaYaDecidida | undefined,
  limites: readonly LimiteParaLaCarga[],
): { motivo: MotivoDeCarga; detalle: string } | undefined {
  if (!previa || previa.tramoId !== null || !diceLoMismo(tramo, previa.vigente)) return undefined;
  if (limiteQueDejaAtras(limites, tramo)) return undefined;
  return previa.superpuestaCon !== null
    ? {
        motivo: "superposicion",
        detalle: `Se superpone con el tramo ${previa.superpuestaCon} del ramal ${tramo.ramal}: por eso no entró a la concesión`,
      }
    : {
        motivo: "fila-sin-tramo",
        detalle: "Está cargada sin tramo: para que entre a la concesión hay que incorporarla",
      };
}

/** REQ-RED-002: los tramos de un mismo ramal no se superponen; la fila igual a otra ya cargada es un duplicado. */
function rechazoContraLoCargado(
  tramo: TramoDelListado,
  cargados: readonly TramoDelListado[],
): { motivo: MotivoDeCarga; detalle: string } | undefined {
  const [desde, hasta] = extremos(tramo);
  for (const otro of cargados) {
    if (otro.ramal !== tramo.ramal) continue;
    const [otroDesde, otroHasta] = extremos(otro);
    if (desde === otroDesde && hasta === otroHasta) {
      return { motivo: "duplicado", detalle: `Repite los km de ${describirFila(otro)}` };
    }
    if (desde < otroHasta && otroDesde < hasta) {
      return { motivo: "superposicion", detalle: `Se superpone con ${describirFila(otro)}` };
    }
  }
  return undefined;
}

type KmDeUnaFila = Pick<TramoDelListado, "ramal" | "kmDesde" | "kmHasta">;

/**
 * REQ-RED-002: el tramo ya cargado con el que se superpone una fila que entraría a la concesión, si hay. La usan la
 * importación y la baja de un límite mal cargado (`bajaDeLimite.ts`).
 */
export const superpuestoConLaFila = <T extends ExtensionDeTramo>(
  cargados: readonly T[],
  { ramal, kmDesde, kmHasta, vigenteDesde }: KmDeUnaFila & { vigenteDesde: FechaCivil },
): T | undefined => buscarSuperpuesto(cargados, { ramal, kmDesde, kmHasta, vigenteDesde, vigenteHasta: null });

/** El límite que una fila cruza, si hay: queda estrictamente entre sus km (REQ-RED-007). */
export function limiteQueCruza(limites: readonly LimiteParaLaCarga[], tramo: KmDeUnaFila) {
  const [desde, hasta] = extremos(tramo);
  return limites.find((l) => l.ramal === tramo.ramal && desde < enMetros(l.km) && enMetros(l.km) < hasta);
}

/** El límite más cercano que una fila deja atrás, si hay: por él queda fuera de la concesión (REQ-RED-007). */
export function limiteQueDejaAtras(limites: readonly LimiteParaLaCarga[], tramo: KmDeUnaFila) {
  const [desde] = extremos(tramo);
  return limites.filter((l) => l.ramal === tramo.ramal && enMetros(l.km) <= desde).sort((a, b) => b.km - a.km)[0];
}

/** REQ-RED-007: ningún tramo cruza un límite de la concesión (puede terminar en él). */
function rechazoPorLimite(
  tramo: TramoDelListado,
  limites: readonly LimiteParaLaCarga[],
): { motivo: MotivoDeCarga; detalle: string } | undefined {
  const cruzado = limiteQueCruza(limites, tramo);
  return cruzado
    ? { motivo: "cruza-limite", detalle: `Cruza el límite de la concesión del km ${formatearKm(cruzado.km)}` }
    : undefined;
}

/**
 * Las observaciones de una fila que se carga: más allá de un límite, longitud impresa que no cierra y km-vía impreso
 * que no cierra.
 */
function observar(tramo: TramoDelListado, limites: readonly LimiteParaLaCarga[], entradas: EntradaSinArchivo[]) {
  const ubicacion = {
    lineaDelArchivo: tramo.lineaDelArchivo,
    pagina: tramo.origen.pagina,
    fila: tramo.origen.fila,
    texto: tramo.texto,
  };
  const anotar = (motivo: MotivoDeCarga, detalle: string) => {
    tramo.observaciones.push(motivo);
    entradas.push(observacion(ubicacion, motivo, detalle));
  };
  // REQ-RED-007: lo que está más allá de un límite (del lado de las progresivas mayores, que crecen desde el origen
  // del ramal: Garupá km 582,400 y Posadas km 598,199 en la troncal UC de Urquiza) se carga, marcado «fuera de la
  // concesión», y queda en el informe.
  const limite = limiteQueDejaAtras(limites, tramo);
  if (limite) {
    tramo.alcance = "fuera-de-la-concesion";
    anotar(
      "fuera-de-la-concesion",
      `Queda más allá del límite de la concesión del km ${formatearKm(limite.km)}: se carga marcado «fuera de la concesión»`,
    );
  }
  // REQ-RED-002: tolerancia de 1 m (la resolución de las progresivas, técnico 25.3.7.10).
  const diferencia = Math.abs(enMetros(tramo.longitud) - enMetros(tramo.longitudImpresa));
  if (diferencia > 1) {
    anotar(
      "longitud-distinta",
      `El listado imprime ${formatearKm(tramo.longitudImpresa)} km y la diferencia de progresivas da ` +
        `${formatearKm(tramo.longitud)} km (${diferencia} m de diferencia)`,
    );
  }
  if (tramo.vias !== null && tramo.kmViaImpreso !== null) {
    const kmVia = enMetros(tramo.longitud) * tramo.vias;
    if (Math.abs(kmVia - enMetros(tramo.kmViaImpreso)) > 1) {
      anotar(
        "km-via-distinto",
        `El listado imprime ${formatearKm(tramo.kmViaImpreso)} km-vía y ${tramo.vias} vía(s) por ` +
          `${formatearKm(tramo.longitud)} km dan ${formatearKm(kmVia / 1000)}`,
      );
    }
  }
}

/**
 * Cierra el informe: saca de los tramos las filas que la aplicación rechazó con datos de la base, lista los huecos de
 * cada ramal y calcula los totales por línea con las filas que se cargan dentro de la concesión, junto a los impresos.
 */
export function cerrarInforme(
  analizado: ListadoAnalizado,
  posteriores: readonly RechazoPosterior[],
): { tramos: TramoDelListado[]; informe: InformeDeListadoDeRamales } {
  const porLinea = new Map(posteriores.map((r) => [r.lineaDelArchivo, r]));
  const tramos = analizado.tramos.filter((t) => !porLinea.has(t.lineaDelArchivo));
  const entradas = analizado.entradas.filter((e) => !porLinea.has(e.lineaDelArchivo));
  for (const t of analizado.tramos) {
    const posterior = porLinea.get(t.lineaDelArchivo);
    if (!posterior) continue;
    entradas.push(
      rechazo(
        { lineaDelArchivo: t.lineaDelArchivo, pagina: t.origen.pagina, fila: t.origen.fila, texto: t.texto },
        posterior.motivo,
        posterior.detalle,
      ),
    );
  }
  const ordenadas = ordenarEntradas(entradas).map((e) => ({ archivo: analizado.archivo, ...e }));
  const rechazadas = new Set(ordenadas.filter((e) => e.estado === "rechazada").map((e) => e.lineaDelArchivo)).size;
  return {
    tramos,
    informe: {
      archivo: analizado.archivo,
      filas: {
        leidas: analizado.leidas,
        cargadas: tramos.length,
        observadas: tramos.filter((t) => t.observaciones.length > 0).length,
        rechazadas,
        totales: analizado.filasDeTotales,
      },
      entradas: ordenadas,
      huecos: huecos(tramos),
      totales: totales(
        tramos.filter((t) => t.alcance === "concesion"),
        analizado.totalesImpresos,
      ),
    },
  };
}

/** REQ-RED-002: los km sin tramo entre los tramos cargados de cada ramal. */
function huecos(tramos: readonly TramoDelListado[]): HuecoEntreTramos[] {
  const porRamal = new Map<string, [number, number][]>();
  for (const t of tramos) porRamal.set(t.ramal, [...(porRamal.get(t.ramal) ?? []), extremos(t)]);
  const resultado: HuecoEntreTramos[] = [];
  for (const ramal of [...porRamal.keys()].sort()) {
    const tramosDelRamal = (porRamal.get(ramal) ?? []).sort((a, b) => a[0] - b[0]);
    let hasta = tramosDelRamal[0]?.[1] ?? 0;
    for (const [desde, fin] of tramosDelRamal.slice(1)) {
      if (desde > hasta) {
        resultado.push({ ramal, kmDesde: hasta / 1000, kmHasta: desde / 1000, longitud: (desde - hasta) / 1000 });
      }
      hasta = Math.max(hasta, fin);
    }
  }
  return resultado;
}

/** Suma en metros (sin error de coma flotante) o `null` si alguna fila no trae el dato. */
function sumar(tramos: readonly TramoDelListado[], metros: (t: TramoDelListado) => number | null): number | null {
  let total = 0;
  for (const t of tramos) {
    const m = metros(t);
    if (m === null) return null;
    total += m;
  }
  return total / 1000;
}

function totales(
  tramos: readonly TramoDelListado[],
  impresos: Partial<Record<ConceptoDeTotal, number>>,
): Record<ConceptoDeTotal, ComparacionDeTotal> {
  const largo = (t: TramoDelListado) => enMetros(t.longitud);
  // Sin el número de vías no hay km-vía: no se supone una vía.
  const largoPorVias = (t: TramoDelListado) => (t.vias === null ? null : enMetros(t.longitud) * t.vias);
  const enOperacion = tramos.filter((t) => t.situacion === "en-operacion");
  const sinOperacion = tramos.filter((t) => t.situacion === "sin-operacion");
  const calculados: Record<ConceptoDeTotal, number | null> = {
    enOperacion: sumar(enOperacion, largo),
    sinOperacion: sumar(sinOperacion, largo),
    kmDeRamal: sumar(tramos, largo),
    kmVia: sumar(tramos, largoPorVias),
    kmViaEnOperacion: sumar(enOperacion, largoPorVias),
    kmViaSinOperacion: sumar(sinOperacion, largoPorVias),
  };
  return Object.fromEntries(
    CONCEPTOS_DE_TOTAL.map((concepto) => {
      const calculado = calculados[concepto];
      const impreso = impresos[concepto] ?? null;
      const diferencia =
        calculado === null || impreso === null ? null : (enMetros(calculado) - enMetros(impreso)) / 1000;
      return [concepto, { calculado, impreso, diferencia }];
    }),
  ) as Record<ConceptoDeTotal, ComparacionDeTotal>;
}
