// Lectura de las tablas de clase de vía del anexo III del técnico (REQ-RED-008 y REQ-RED-009). Reglas puras, sin base.
//
// Técnico anexo III, p. 511 a 520 (Belgrano), 523 a 524 (San Martín) y 527 a 530 (Urquiza): cada fila es un segmento
// ramal + km desde + km hasta con la velocidad del sector, las toneladas por eje (San Martín y Urquiza), la clase de vía
// actual, la intervención a cargo del concesionario y la clase exigida, que sale de la columna que corresponde a la
// línea: «Clase de Vía Concesionario» en Belgrano y «Clase de Vía Mínima de la Concesión» en San Martín y Urquiza. Cada
// atributo de la fila va a su propia capa (REQ-RED-008). La clase recibida no está en el anexo: es la del inventario
// inicial y se carga aparte. Contrato 5.2.7: lo que no se puede leer no se adivina; queda «sin dato» y en el informe
// con su texto original (el informe es el de la carga de los listados, T1-05).
import { ErrorDeDominio } from "@crm/nucleo";
import {
  CAPAS,
  type Capa,
  CLASES_DE_VIA,
  type ClaseDeVia,
  type Intervencion,
  seSuperponenSegmentos,
  type ValorDeClase,
  type ValoresDeCapa,
  type Via,
} from "./capas.ts";
import {
  type EntradaDelInforme,
  type EntradaSinArchivo,
  type MotivoDeCarga,
  observacion,
  ordenarEntradas,
  rechazo,
  type UbicacionEnElArchivo,
} from "./informeDeCarga.ts";
import { enMetros, normalizarKm } from "./km.ts";
import { formatearKm, idDeRamal, type RechazoPosterior } from "./listadoDeRamales.ts";
import { type FilaDePlanilla, leerPlanilla } from "./planilla.ts";

/** Las columnas comunes de la planilla del anexo III; la última, la de la clase exigida, depende de la línea. */
const COLUMNAS_COMUNES = [
  "pagina",
  "fila",
  "ramal",
  "sector",
  "via",
  "km_desde",
  "km_hasta",
  "longitud",
  "toneladas_por_eje",
  "velocidad",
  "clase_actual",
  "intervencion",
] as const;

/**
 * La columna del anexo III de la que sale la clase exigida de cada línea (REQ-RED-009; técnico anexo III, p. 511, 523
 * y 527).
 */
export const COLUMNA_DE_CLASE_EXIGIDA = {
  belgrano: "clase_concesionario",
  "san-martin": "clase_minima",
  urquiza: "clase_minima",
} as const;

/** Belgrano no imprime toneladas por eje en el anexo III: su celda vacía no es un dato que falte. */
const LINEAS_SIN_CARGA_POR_EJE: readonly string[] = ["belgrano"];

type ColumnaExigida = (typeof COLUMNA_DE_CLASE_EXIGIDA)[keyof typeof COLUMNA_DE_CLASE_EXIGIDA];
type Columna = (typeof COLUMNAS_COMUNES)[number] | ColumnaExigida;

/** Las capas que salen del anexo III. */
export type ValoresDelAnexoIII = Partial<Pick<ValoresDeCapa, "clase" | "velocidad" | "carga-por-eje" | "intervencion">>;

/** Una fila del anexo III que se carga: sus segmentos por capa, con el origen y lo que quedó observado. */
export type FilaDelAnexoIII = {
  lineaDelArchivo: number;
  texto: string;
  origen: { archivo: string; pagina: number; fila: number };
  /** El código del ramal tal como viene en la planilla y su id en la red. */
  codigoDeRamal: string;
  ramal: string;
  /** El sector o la división que imprime el anexo. */
  sector: string | null;
  via: Via;
  kmDesde: number;
  kmHasta: number;
  /** La diferencia de progresivas en valor absoluto. */
  longitud: number;
  /** La longitud impresa, si se pudo leer. */
  longitudImpresa: number | null;
  valores: ValoresDelAnexoIII;
  observaciones: MotivoDeCarga[];
};

export type AnexoIIIAnalizado = {
  archivo: string;
  linea: string;
  leidas: number;
  filas: FilaDelAnexoIII[];
  entradas: EntradaSinArchivo[];
};

/** El informe de la carga del anexo III de una línea. Importar dos veces el mismo archivo da el mismo informe. */
export type InformeDelAnexoIII = {
  archivo: string;
  linea: string;
  filas: { leidas: number; cargadas: number; observadas: number; rechazadas: number };
  /** Cuántos segmentos de cada capa salen de las filas cargadas. */
  segmentos: Record<Capa, number>;
  entradas: EntradaDelInforme[];
};

const importacionInvalida = (linea: string) =>
  new ErrorDeDominio({
    codigo: "importacion-invalida",
    titulo: "La importación no se puede hacer",
    estado: 422,
    detalle: `El anexo III no tiene tabla de clase de vía para la línea «${linea}»`,
    errores: [{ campo: "linea", mensaje: `La línea es una de ${Object.keys(COLUMNA_DE_CLASE_EXIGIDA).join(", ")}` }],
  });

/** Las columnas de la planilla del anexo III de la línea, con la de la clase exigida que le corresponde. */
export function columnasDelAnexoIII(linea: string): readonly Columna[] {
  if (!Object.hasOwn(COLUMNA_DE_CLASE_EXIGIDA, linea)) throw importacionInvalida(linea);
  return [...COLUMNAS_COMUNES, COLUMNA_DE_CLASE_EXIGIDA[linea as keyof typeof COLUMNA_DE_CLASE_EXIGIDA]];
}

const enLista = (textos: readonly string[]) =>
  textos.length < 2 ? textos.join("") : `${textos.slice(0, -1).join(", ")} y ${textos.at(-1)}`;

/**
 * Cómo cargar una fila que se rechazó porque algunas de sus capas piden un acto o el RTV que las decide, que un listado no
 * trae (T1-475 y T2-01): con las
 * celdas de esas capas vacías entra el resto, y esas van por segmento. La clase son dos celdas y un solo segmento: si
 * quedara la actual, ocuparía los km y la exigida ya no se podría cargar por segmento.
 */
export function comoSeguirPorSegmento(
  linea: string,
  fila: FilaDelAnexoIII,
  piden: readonly { capa: Capa; acto: boolean; rtv: boolean }[],
): string {
  const capas = piden.map((p) => p.capa);
  const lleva = [...(piden.some((p) => p.acto) ? ["su acto"] : []), ...(piden.some((p) => p.rtv) ? ["su RTV"] : [])];
  const celdas: Partial<Record<Capa, readonly Columna[]>> = {
    clase: ["clase_actual", columnasDelAnexoIII(linea).at(-1) as Columna],
    velocidad: ["velocidad"],
    "carga-por-eje": ["toneladas_por_eje"],
  };
  const vacias = capas.flatMap((capa) => celdas[capa] ?? []);
  const porSegmento = `${capas.length === 1 ? "esa capa" : "esas capas"} por segmento, con ${enLista(lleva)}`;
  if (Object.keys(fila.valores).length === capas.length) return `La fila no trae nada más: cargá ${porSegmento}`;
  const cuales = vacias.length === 1 ? "esta celda vacía" : "estas celdas vacías";
  return `Para seguir, volvé a importar la fila con ${cuales}: ${enLista(vacias)}, y cargá ${porSegmento}`;
}

const normalizar = (texto: string) =>
  texto
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLowerCase()
    .replace(/\./g, "")
    .replace(/\s+/g, " ")
    .trim();

const VIAS_ESCRITAS: Readonly<Record<string, Via>> = {
  "": "unica",
  unica: "unica",
  asc: "ascendente",
  ascendente: "ascendente",
  desc: "descendente",
  descendente: "descendente",
};

/** La vía como la escribe la planilla (vacía es la única), o `undefined` si no es única, ascendente ni descendente. */
export const leerVia = (celda: string): Via | undefined =>
  Object.hasOwn(VIAS_ESCRITAS, normalizar(celda)) ? VIAS_ESCRITAS[normalizar(celda)] : undefined;

const INTERVENCIONES_ESCRITAS: Record<string, Intervencion> = {
  mant: "mantenimiento",
  mantenimiento: "mantenimiento",
  ml: "mejoramiento-liviano",
  mp: "mejoramiento-pesado",
  renov: "renovacion",
  renovacion: "renovacion",
  "via renovada": "via-renovada",
};

/** Una celda leída: vacía, con su valor o no reconocida. */
type Lectura<T> = { tipo: "vacia" } | { tipo: "valor"; valor: T } | { tipo: "no-reconocido" };

function leerClase(celda: string): Lectura<ClaseDeVia> {
  if (celda === "") return { tipo: "vacia" };
  const clase = celda.toUpperCase().replace(/^CLASE\s+/, "");
  return (CLASES_DE_VIA as readonly string[]).includes(clase)
    ? { tipo: "valor", valor: clase as ClaseDeVia }
    : { tipo: "no-reconocido" };
}

function leerVelocidad(celda: string): Lectura<number> {
  if (celda === "") return { tipo: "vacia" };
  const kmPorHora = /^\d{1,3}$/.test(celda) ? Number(celda) : 0;
  return kmPorHora > 0 ? { tipo: "valor", valor: kmPorHora } : { tipo: "no-reconocido" };
}

function leerToneladas(celda: string): Lectura<number> {
  if (celda === "") return { tipo: "vacia" };
  const toneladas = /^\d{1,2}(,\d{1,2})?$/.test(celda) ? Number(celda.replace(",", ".")) : 0;
  return toneladas > 0 ? { tipo: "valor", valor: toneladas } : { tipo: "no-reconocido" };
}

function leerIntervencion(celda: string): Lectura<Intervencion> {
  if (celda === "") return { tipo: "vacia" };
  const intervencion = INTERVENCIONES_ESCRITAS[normalizar(celda)];
  return intervencion ? { tipo: "valor", valor: intervencion } : { tipo: "no-reconocido" };
}

/** El km de una celda, o `undefined` si no es un km (la fila se rechaza; no se adivina). */
export function leerKm(celda: string): number | undefined {
  try {
    return normalizarKm(celda);
  } catch (error) {
    if (error instanceof ErrorDeDominio) return undefined;
    throw error;
  }
}

const ubicacionDe = (f: FilaDePlanilla<Columna>): UbicacionEnElArchivo => ({
  lineaDelArchivo: f.lineaDelArchivo,
  pagina: f.pagina,
  fila: f.fila,
  texto: f.texto,
});

/** Los segmentos de la fila como extensiones de capa, para mirar la superposición dentro del archivo. */
const extensiones = (f: FilaDelAnexoIII) =>
  (Object.keys(f.valores) as Capa[]).map((capa) => ({
    capa,
    ramal: f.ramal,
    via: f.via,
    kmDesde: f.kmDesde,
    kmHasta: f.kmHasta,
    vigenteDesde: "0001-01-01",
    vigenteHasta: null,
  }));

/**
 * Lee la planilla del anexo III de una línea y decide, fila por fila y en el orden del archivo, qué se carga, qué se
 * observa y qué se rechaza. Rechaza el archivo sin el encabezado de la línea (`planilla-invalida`, 422) y una línea sin
 * tabla en el anexo (`importacion-invalida`, 422).
 */
export function analizarAnexoIII(entrada: { linea: string; archivo: string; contenido: string }): AnexoIIIAnalizado {
  const columnas = columnasDelAnexoIII(entrada.linea);
  const exigida = columnas.at(-1) as ColumnaExigida;
  const { filas: leidas, rechazos } = leerPlanilla(entrada.contenido, columnas);
  const entradas: EntradaSinArchivo[] = [...rechazos];
  const filas: FilaDelAnexoIII[] = [];

  for (const f of leidas) {
    const ubicacion = ubicacionDe(f);
    const c = f.celdas;
    const codigoDeRamal = c.ramal;
    const ramal = codigoDeRamal === "" ? null : idDeRamal(codigoDeRamal);
    if (ramal === null) {
      entradas.push(rechazo(ubicacion, "sin-ramal", "La fila no trae el código del ramal"));
      continue;
    }
    const kmDesde = leerKm(c.km_desde);
    const kmHasta = leerKm(c.km_hasta);
    if (kmDesde === undefined || kmHasta === undefined) {
      entradas.push(
        rechazo(ubicacion, "progresiva-invalida", `Las progresivas «${c.km_desde}» y «${c.km_hasta}» no son km`),
      );
      continue;
    }
    const metros = Math.abs(enMetros(kmHasta) - enMetros(kmDesde));
    if (metros === 0) {
      entradas.push(
        rechazo(
          ubicacion,
          "longitud-cero",
          `El segmento va del km ${formatearKm(kmDesde)} al mismo km: no tiene largo`,
        ),
      );
      continue;
    }
    const via = leerVia(c.via);
    if (via === undefined) {
      entradas.push(
        rechazo(ubicacion, "valor-no-reconocido", `La vía «${c.via}» no es única, ascendente ni descendente`),
      );
      continue;
    }

    const observaciones = new Map<MotivoDeCarga, string[]>();
    const observar = (motivo: MotivoDeCarga, detalle: string) =>
      observaciones.set(motivo, [...(observaciones.get(motivo) ?? []), detalle]);
    const leer = <T>(lectura: Lectura<T>, celda: string, nombre: string, observarVacia = true): T | null => {
      if (lectura.tipo === "valor") return lectura.valor;
      if (lectura.tipo === "no-reconocido") observar("valor-no-reconocido", `${nombre} «${celda}» no se reconoce`);
      else if (observarVacia) observar("sin-dato", `La fila no trae ${nombre.toLowerCase()}`);
      return null;
    };

    const valores: ValoresDelAnexoIII = {};
    const actual = leer(leerClase(c.clase_actual), c.clase_actual, "La clase actual");
    const claseExigida = leer(leerClase(c[exigida]), c[exigida], "La clase exigida");
    if (actual !== null || claseExigida !== null) {
      // La recibida es la del inventario inicial: no está en el anexo III.
      valores.clase = { recibida: null, actual, exigida: claseExigida } satisfies ValorDeClase;
    }
    const kmPorHora = leer(leerVelocidad(c.velocidad), c.velocidad, "La velocidad");
    if (kmPorHora !== null) valores.velocidad = { kmPorHora };
    const toneladas = leer(
      leerToneladas(c.toneladas_por_eje),
      c.toneladas_por_eje,
      "Las toneladas por eje",
      !LINEAS_SIN_CARGA_POR_EJE.includes(entrada.linea),
    );
    if (toneladas !== null) valores["carga-por-eje"] = { toneladas };
    const intervencion = leer(leerIntervencion(c.intervencion), c.intervencion, "La intervención");
    if (intervencion !== null) valores.intervencion = { intervencion };

    if (Object.keys(valores).length === 0) {
      entradas.push(rechazo(ubicacion, "sin-dato", "La fila no trae ningún atributo de la vía"));
      continue;
    }

    const longitudImpresa = c.longitud === "" ? null : leerKm(c.longitud);
    if (longitudImpresa === undefined) {
      observar("numero-invalido", `La longitud impresa «${c.longitud}» no es un número`);
    } else if (longitudImpresa !== null && Math.abs(enMetros(longitudImpresa) - metros) > 1) {
      observar(
        "longitud-distinta",
        `La longitud impresa es ${formatearKm(longitudImpresa)} y la diferencia de progresivas da ${formatearKm(metros / 1000)}`,
      );
    }

    const fila: FilaDelAnexoIII = {
      lineaDelArchivo: f.lineaDelArchivo,
      texto: f.texto,
      origen: { archivo: entrada.archivo, pagina: f.pagina, fila: f.fila },
      codigoDeRamal,
      ramal,
      sector: c.sector === "" ? null : c.sector,
      via,
      kmDesde,
      kmHasta,
      longitud: metros / 1000,
      longitudImpresa: longitudImpresa ?? null,
      valores,
      observaciones: [...observaciones.keys()],
    };

    // REQ-RED-008: dos segmentos de la misma capa no se superponen en un ramal, tampoco dentro del archivo.
    const otra = filas.find((anterior) =>
      extensiones(anterior).some((a) => extensiones(fila).some((b) => seSuperponenSegmentos(a, b))),
    );
    if (otra) {
      entradas.push(
        rechazo(
          ubicacion,
          "superposicion",
          `Se superpone con la fila ${otra.origen.fila} de la página ${otra.origen.pagina} (km ` +
            `${formatearKm(otra.kmDesde)} a ${formatearKm(otra.kmHasta)} del ramal ${otra.codigoDeRamal})`,
        ),
      );
      continue;
    }
    for (const [motivo, detalles] of observaciones) entradas.push(observacion(ubicacion, motivo, detalles.join("; ")));
    filas.push(fila);
  }
  return { archivo: entrada.archivo, linea: entrada.linea, leidas: leidas.length + rechazos.length, filas, entradas };
}

/**
 * Cierra el informe: saca las filas que la aplicación rechazó con datos de la base y cuenta filas y segmentos. Una fila con
 * una parte de sus segmentos dados de baja (`dadasDeBaja`, por línea del archivo; T1-514) queda observada.
 */
export function cerrarInformeDelAnexoIII(
  analizado: AnexoIIIAnalizado,
  posteriores: readonly RechazoPosterior[],
  dadasDeBaja: ReadonlyMap<number, { detalle: string; capasSinNinguno: readonly Capa[] }> = new Map(),
): { filas: FilaDelAnexoIII[]; informe: InformeDelAnexoIII } {
  const porLinea = new Map(posteriores.map((r) => [r.lineaDelArchivo, r]));
  const filas = analizado.filas.filter((f) => !porLinea.has(f.lineaDelArchivo));
  const entradas = analizado.entradas.filter((e) => !porLinea.has(e.lineaDelArchivo));
  for (const f of analizado.filas) {
    const donde = { lineaDelArchivo: f.lineaDelArchivo, pagina: f.origen.pagina, fila: f.origen.fila, texto: f.texto };
    const posterior = porLinea.get(f.lineaDelArchivo);
    const deBaja = dadasDeBaja.get(f.lineaDelArchivo);
    if (posterior) entradas.push(rechazo(donde, posterior.motivo, posterior.detalle));
    else if (deBaja) entradas.push(observacion(donde, "dado-de-baja", deBaja.detalle));
  }
  const ordenadas = ordenarEntradas(entradas).map((e) => ({ archivo: analizado.archivo, ...e }));
  const laTiene = (f: FilaDelAnexoIII, capa: Capa) =>
    f.valores[capa as keyof ValoresDelAnexoIII] !== undefined &&
    !dadasDeBaja.get(f.lineaDelArchivo)?.capasSinNinguno.includes(capa);
  const segmentos = Object.fromEntries(
    CAPAS.map((capa) => [capa, filas.filter((f) => laTiene(f, capa)).length]),
  ) as Record<Capa, number>;
  return {
    filas,
    informe: {
      archivo: analizado.archivo,
      linea: analizado.linea,
      filas: {
        leidas: analizado.leidas,
        cargadas: filas.length,
        observadas: filas.filter((f) => f.observaciones.length > 0 || dadasDeBaja.has(f.lineaDelArchivo)).length,
        rechazadas: new Set(ordenadas.filter((e) => e.estado === "rechazada").map((e) => e.lineaDelArchivo)).size,
      },
      segmentos,
      entradas: ordenadas,
    },
  };
}
