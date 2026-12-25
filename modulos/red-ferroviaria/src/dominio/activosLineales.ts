// Lectura de los listados de activos lineales del anexo 1 del PBCP de cada línea (REQ-RED-011). Reglas puras, sin base.
//
// PBCP Belgrano anexo 1, p. 24; PBCP San Martín anexo 1, p. 26; PBCP Urquiza anexo 1, p. 24–25 («Listado de Activos
// Lineales»); técnico 26.2.6: el tipo de durmiente, las fijaciones, el perfil de riel, el largo de barra, el balasto,
// la carga por eje, los durmientes por km y la conservación declarada forman la línea de base de mantenimiento. Cada
// línea imprime columnas distintas (hallazgos 10, 12 y 13): Belgrano y San Martín, la superestructura completa con la
// situación de circulación (San Martín, además, la división); Urquiza, la división, el corredor, la categoría, la
// conservación, el balasto, el riel, los durmientes por km y la capacidad. Cada fila es un segmento de la capa
// `superestructura` (REQ-RED-008) que conserva todos los campos impresos. Contrato 5.2.7: lo que el listado no informa
// («No Informa», «S/D» o la celda vacía) no se adivina: queda «sin dato» con su texto original y en el informe de carga
// de T1-05.
import { ErrorDeDominio } from "@crm/nucleo";
import { leerKm, leerVia } from "./anexoIII.ts";
import { type CampoSinDato, esCampoSinDato, seSuperponenSegmentos, type Via } from "./capas.ts";
import {
  type EntradaDelInforme,
  type EntradaSinArchivo,
  type MotivoDeCarga,
  observacion,
  ordenarEntradas,
  rechazo,
} from "./informeDeCarga.ts";
import { enMetros, extremosEnMetros } from "./km.ts";
import { formatearKm, idDeRamal, type RechazoPosterior } from "./listadoDeRamales.ts";
import { type FilaDePlanilla, leerPlanilla } from "./planilla.ts";
import { type FechaCivil, rigeEn } from "./vigencia.ts";

/** Las columnas de ubicación, comunes a las tres líneas: la transcripción pone el código del ramal de la red y la vía. */
const COLUMNAS_DE_UBICACION = ["pagina", "fila", "ramal", "via", "km_desde", "km_hasta", "longitud"] as const;

/** Las columnas que imprime el listado de activos lineales de cada línea, en el orden del PDF. */
const COLUMNAS_IMPRESAS = {
  belgrano: [
    "tramo",
    "situacion",
    "tipo_durmiente",
    "fijaciones",
    "perfil_riel",
    "largo_barra",
    "balasto",
    "toneladas_por_eje",
  ],
  "san-martin": [
    "division",
    "tramo",
    "situacion",
    "tipo_durmiente",
    "fijaciones",
    "perfil_riel",
    "largo_barra",
    "balasto",
    "toneladas_por_eje",
  ],
  urquiza: [
    "division",
    "corredor",
    "categoria",
    "nombre",
    "conservacion",
    "balasto",
    "perfil_riel",
    "durmientes_por_km",
    "toneladas_por_eje",
  ],
} as const;

type LineaConActivosLineales = keyof typeof COLUMNAS_IMPRESAS;

/**
 * Los campos que forman la línea de base de la superestructura (REQ-RED-011; técnico 26.2.6). Los demás campos
 * impresos (tramo, división, categoría…) se conservan, pero un hueco en ellos no es superestructura sin dato.
 */
export const CAMPOS_DE_SUPERESTRUCTURA = [
  "tipo-durmiente",
  "fijaciones",
  "perfil-riel",
  "largo-barra",
  "balasto",
  "toneladas-por-eje",
  "durmientes-por-km",
  "conservacion",
] as const;
export type CampoDeSuperestructura = (typeof CAMPOS_DE_SUPERESTRUCTURA)[number];

const NOMBRES_DE_CAMPO: Record<CampoDeSuperestructura, string> = {
  "tipo-durmiente": "Tipo de durmiente",
  fijaciones: "Fijaciones",
  "perfil-riel": "Perfil de riel",
  "largo-barra": "Largo de barra",
  balasto: "Balasto",
  "toneladas-por-eje": "Toneladas por eje",
  "durmientes-por-km": "Durmientes por km",
  conservacion: "Conservación",
};

const esCampoDeSuperestructura = (campo: string): campo is CampoDeSuperestructura =>
  (CAMPOS_DE_SUPERESTRUCTURA as readonly string[]).includes(campo);

/** Los textos con que los listados dicen que no tienen el dato. */
const TEXTOS_SIN_DATO: ReadonlySet<string> = new Set([
  "no informa",
  "no informado",
  "sin dato",
  "sin datos",
  "s/d",
  "sd",
  "n/i",
  "-",
  "--",
  "?",
]);

/** El valor de la capa `superestructura` de una fila: cada campo impreso, como se imprime o «sin dato». */
export type ValorDeSuperestructura = Record<string, string | CampoSinDato>;

/** Una fila del listado que se carga: su segmento de superestructura, con el origen y lo que quedó observado. */
export type FilaDeActivoLineal = {
  lineaDelArchivo: number;
  texto: string;
  origen: { archivo: string; pagina: number; fila: number };
  /** El código del ramal tal como viene en la planilla y su id en la red. */
  codigoDeRamal: string;
  ramal: string;
  via: Via;
  kmDesde: number;
  kmHasta: number;
  /** La diferencia de progresivas en valor absoluto. */
  longitud: number;
  /** La longitud impresa, si el listado la trae y se pudo leer. */
  longitudImpresa: number | null;
  valor: ValorDeSuperestructura;
  observaciones: MotivoDeCarga[];
};

export type ActivosLinealesAnalizados = {
  archivo: string;
  linea: string;
  leidas: number;
  filas: FilaDeActivoLineal[];
  entradas: EntradaSinArchivo[];
};

/** El informe de la carga de los activos lineales de una línea. Importar dos veces el mismo archivo da el mismo. */
export type InformeDeActivosLineales = {
  archivo: string;
  linea: string;
  filas: { leidas: number; cargadas: number; observadas: number; rechazadas: number };
  entradas: EntradaDelInforme[];
};

const importacionInvalida = (linea: string) =>
  new ErrorDeDominio({
    codigo: "importacion-invalida",
    titulo: "La importación no se puede hacer",
    estado: 422,
    detalle: `No hay listado de activos lineales para la línea «${linea}»`,
    errores: [{ campo: "linea", mensaje: `La línea es una de ${Object.keys(COLUMNAS_IMPRESAS).join(", ")}` }],
  });

/** Las columnas de la planilla de activos lineales de la línea: la ubicación y lo que imprime su listado. */
export function columnasDeActivosLineales(linea: string): readonly string[] {
  if (!Object.hasOwn(COLUMNAS_IMPRESAS, linea)) throw importacionInvalida(linea);
  return [...COLUMNAS_DE_UBICACION, ...COLUMNAS_IMPRESAS[linea as LineaConActivosLineales]];
}

/** Los campos de la superestructura que imprime el listado de una línea, con el nombre que tienen en la capa. */
export const camposImpresos = (linea: string): string[] =>
  Object.hasOwn(COLUMNAS_IMPRESAS, linea)
    ? COLUMNAS_IMPRESAS[linea as LineaConActivosLineales].map(campoDeColumna)
    : [];

/**
 * El valor de un segmento cargado a mano (T1-444): los campos de la línea de base que imprime el listado de la línea y no
 * vinieron quedan «sin dato», para que se releven, y no como si no existieran (contrato 5.2.7).
 */
export const conLosQueFaltan = (linea: string, valor: Readonly<Record<string, unknown>>): Record<string, unknown> => ({
  ...Object.fromEntries(
    camposImpresos(linea)
      .filter(esCampoDeSuperestructura)
      .map((campo) => [campo, { sinDato: true, texto: "" } satisfies CampoSinDato]),
  ),
  ...valor,
});

const normalizar = (texto: string) =>
  texto
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();

/**
 * Un campo impreso de los activos lineales: el texto como se imprime o, si el listado no lo informa («No Informa»,
 * «S/D», «-» o la celda vacía), «sin dato» con el texto original (REQ-RED-011).
 */
export function leerCampoDeSuperestructura(celda: string): string | CampoSinDato {
  const texto = celda.trim();
  return texto === "" || TEXTOS_SIN_DATO.has(normalizar(texto)) ? { sinDato: true, texto: celda } : texto;
}

/** El nombre del campo en la capa: el de la columna con guiones («tipo_durmiente» → «tipo-durmiente»). */
const campoDeColumna = (columna: string) => columna.replace(/_/g, "-");

/**
 * Lee la planilla de activos lineales de una línea y decide, fila por fila y en el orden del archivo, qué se carga, qué
 * se observa y qué se rechaza. Rechaza el archivo sin el encabezado de la línea (`planilla-invalida`, 422) y una línea
 * sin listado (`importacion-invalida`, 422).
 */
export function analizarActivosLineales(entrada: {
  linea: string;
  archivo: string;
  contenido: string;
}): ActivosLinealesAnalizados {
  const columnas = columnasDeActivosLineales(entrada.linea);
  const impresas = COLUMNAS_IMPRESAS[entrada.linea as LineaConActivosLineales];
  const { filas: leidas, rechazos } = leerPlanilla(entrada.contenido, columnas);
  const entradas: EntradaSinArchivo[] = [...rechazos];
  const filas: FilaDeActivoLineal[] = [];

  for (const f of leidas as FilaDePlanilla<string>[]) {
    const ubicacion = { lineaDelArchivo: f.lineaDelArchivo, pagina: f.pagina, fila: f.fila, texto: f.texto };
    const c = f.celdas;
    const codigoDeRamal = c.ramal ?? "";
    const ramal = codigoDeRamal === "" ? null : idDeRamal(codigoDeRamal);
    if (ramal === null) {
      entradas.push(rechazo(ubicacion, "sin-ramal", "La fila no trae el código del ramal"));
      continue;
    }
    const kmDesde = leerKm(c.km_desde ?? "");
    const kmHasta = leerKm(c.km_hasta ?? "");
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
    const via = leerVia(c.via ?? "");
    if (via === undefined) {
      entradas.push(
        rechazo(ubicacion, "valor-no-reconocido", `La vía «${c.via}» no es única, ascendente ni descendente`),
      );
      continue;
    }

    // Todos los campos impresos se conservan; los de la superestructura sin dato quedan observados con su texto.
    const observaciones = new Map<MotivoDeCarga, string[]>();
    const observar = (motivo: MotivoDeCarga, detalle: string) =>
      observaciones.set(motivo, [...(observaciones.get(motivo) ?? []), detalle]);
    const valor: ValorDeSuperestructura = {};
    for (const columna of impresas) {
      const campo = campoDeColumna(columna);
      const leido = leerCampoDeSuperestructura(c[columna] ?? "");
      valor[campo] = leido;
      if (!esCampoSinDato(leido) || !esCampoDeSuperestructura(campo)) continue;
      if (leido.texto.trim() === "") observar("sin-dato", `${NOMBRES_DE_CAMPO[campo]}: celda vacía`);
      else observar("valor-no-reconocido", `${NOMBRES_DE_CAMPO[campo]}: «${leido.texto.trim()}» queda sin dato`);
    }

    const longitudImpresa = (c.longitud ?? "") === "" ? null : leerKm(c.longitud as string);
    if (longitudImpresa === undefined) {
      observar("numero-invalido", `La longitud impresa «${c.longitud}» no es un número`);
    } else if (longitudImpresa !== null && Math.abs(enMetros(longitudImpresa) - metros) > 1) {
      observar(
        "longitud-distinta",
        `La longitud impresa es ${formatearKm(longitudImpresa)} y la diferencia de progresivas da ${formatearKm(metros / 1000)}`,
      );
    }

    const fila: FilaDeActivoLineal = {
      lineaDelArchivo: f.lineaDelArchivo,
      texto: f.texto,
      origen: { archivo: entrada.archivo, pagina: f.pagina, fila: f.fila },
      codigoDeRamal,
      ramal,
      via,
      kmDesde,
      kmHasta,
      longitud: metros / 1000,
      longitudImpresa: longitudImpresa ?? null,
      valor,
      observaciones: [...observaciones.keys()],
    };

    // REQ-RED-008: dos segmentos de superestructura no se superponen en un ramal, tampoco dentro del archivo.
    const otra = filas.find((anterior) => seSuperponenSegmentos(extension(anterior), extension(fila)));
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

/** El segmento de superestructura de una fila, para mirar la superposición. */
export const extension = (f: Pick<FilaDeActivoLineal, "ramal" | "via" | "kmDesde" | "kmHasta">) => ({
  capa: "superestructura" as const,
  ramal: f.ramal,
  via: f.via,
  kmDesde: f.kmDesde,
  kmHasta: f.kmHasta,
  vigenteDesde: "0001-01-01",
  vigenteHasta: null,
});

/** Cierra el informe: saca las filas que la aplicación rechazó con datos de la base y cuenta las filas. */
export function cerrarInformeDeActivosLineales(
  analizado: ActivosLinealesAnalizados,
  posteriores: readonly RechazoPosterior[],
  /** Las filas ya cargadas con una parte dada de baja (T1-514), por su línea del archivo, con el detalle. */
  conParteDeBaja: ReadonlyMap<number, string> = new Map(),
): { filas: FilaDeActivoLineal[]; informe: InformeDeActivosLineales } {
  const porLinea = new Map(posteriores.map((r) => [r.lineaDelArchivo, r]));
  const filas = analizado.filas.filter((f) => !porLinea.has(f.lineaDelArchivo));
  const entradas = analizado.entradas.filter((e) => !porLinea.has(e.lineaDelArchivo));
  for (const f of analizado.filas) {
    const donde = { lineaDelArchivo: f.lineaDelArchivo, pagina: f.origen.pagina, fila: f.origen.fila, texto: f.texto };
    const posterior = porLinea.get(f.lineaDelArchivo);
    const deBaja = conParteDeBaja.get(f.lineaDelArchivo);
    if (posterior) entradas.push(rechazo(donde, posterior.motivo, posterior.detalle));
    else if (deBaja) entradas.push(observacion(donde, "dado-de-baja", deBaja));
  }
  const ordenadas = ordenarEntradas(entradas).map((e) => ({ archivo: analizado.archivo, ...e }));
  return {
    filas,
    informe: {
      archivo: analizado.archivo,
      linea: analizado.linea,
      filas: {
        leidas: analizado.leidas,
        cargadas: filas.length,
        observadas: filas.filter((f) => f.observaciones.length > 0 || conParteDeBaja.has(f.lineaDelArchivo)).length,
        rechazadas: new Set(ordenadas.filter((e) => e.estado === "rechazada").map((e) => e.lineaDelArchivo)).size,
      },
      entradas: ordenadas,
    },
  };
}

/** Un campo de la superestructura sin dato, con el texto que imprimió el listado («No Informa», vacío…). */
export type CampoDeSuperestructuraSinDato = { campo: CampoDeSuperestructura; texto: string };

/**
 * Km operativos con la superestructura sin dato: un segmento con algún campo de la línea de base sin dato
 * (`campos-sin-dato`) o km sin segmento de superestructura (`sin-segmento`).
 */
export type SuperestructuraSinDato = {
  tramoId: string;
  ramal: string;
  /** La vía del segmento; `null` si no hay segmento en ninguna vía. */
  via: Via | null;
  kmDesde: number;
  kmHasta: number;
  longitud: number;
  segmentoId: string | null;
  motivo: "campos-sin-dato" | "sin-segmento";
  camposSinDato: CampoDeSuperestructuraSinDato[];
};

/** El listado de una línea para relevar en la transición, con el total de km. */
export type SuperestructuraSinDatoPorLinea = { linea: string; km: number; segmentos: SuperestructuraSinDato[] };

type TramoOperativo = {
  tramoId: string;
  linea: string;
  ramal: string;
  kmDesde: number;
  kmHasta: number;
  vigenteDesde: FechaCivil;
  vigenteHasta: FechaCivil | null;
};

type SegmentoDeSuperestructura = {
  segmentoId: string;
  capa: string;
  ramal: string;
  via: Via;
  kmDesde: number;
  kmHasta: number;
  valor: unknown;
  vigenteDesde: FechaCivil;
  vigenteHasta: FechaCivil | null;
};

/** Los campos de la línea de base que el segmento tiene «sin dato», en el orden de `CAMPOS_DE_SUPERESTRUCTURA`. */
function camposSinDato(valor: unknown): CampoDeSuperestructuraSinDato[] {
  const campos = (typeof valor === "object" && valor !== null ? valor : {}) as Record<string, unknown>;
  return CAMPOS_DE_SUPERESTRUCTURA.flatMap((campo) => {
    const leido = campos[campo];
    return esCampoSinDato(leido) ? [{ campo, texto: leido.texto }] : [];
  });
}

/**
 * REQ-RED-011: por línea, los km de los tramos operativos que rigen en `fecha` con la superestructura sin dato (un
 * campo de la línea de base sin dato o ningún segmento), con sus km, para relevarlos en la transición. Recibe solo los
 * tramos operativos. En doble vía cada vía cuenta sus km. Sale una entrada por línea con tramos, aunque no tenga nada
 * sin dato (km 0).
 */
export function superestructuraSinDatoPorLinea(
  tramos: readonly TramoOperativo[],
  segmentos: readonly SegmentoDeSuperestructura[],
  fecha: FechaCivil,
): SuperestructuraSinDatoPorLinea[] {
  const vigentes = tramos.filter((t) => rigeEn(t, fecha));
  const lineas = [...new Set(vigentes.map((t) => t.linea))].sort();
  return lineas.map((linea) => {
    const lista: SuperestructuraSinDato[] = [];
    for (const tramo of vigentes.filter((t) => t.linea === linea)) {
      const [inicio, fin] = extremosEnMetros(tramo);
      const delRamal = segmentos
        .filter((s) => s.capa === "superestructura" && s.ramal === tramo.ramal && rigeEn(s, fecha))
        .map((s) => ({ s, extremos: extremosEnMetros(s) }))
        .filter(({ extremos: [desde, hasta] }) => desde < fin && hasta > inicio)
        .sort((a, b) => a.extremos[0] - b.extremos[0]);
      const agregar = (
        desde: number,
        hasta: number,
        resto: Omit<SuperestructuraSinDato, "tramoId" | "ramal" | "kmDesde" | "kmHasta" | "longitud">,
      ) =>
        lista.push({
          tramoId: tramo.tramoId,
          ramal: tramo.ramal,
          kmDesde: desde / 1000,
          kmHasta: hasta / 1000,
          longitud: (hasta - desde) / 1000,
          ...resto,
        });
      for (const { s, extremos } of delRamal) {
        const campos = camposSinDato(s.valor);
        if (campos.length === 0) continue;
        agregar(Math.max(extremos[0], inicio), Math.min(extremos[1], fin), {
          via: s.via,
          segmentoId: s.segmentoId,
          motivo: "campos-sin-dato",
          camposSinDato: campos,
        });
      }
      // Los km del tramo que ningún segmento de superestructura cubre, en ninguna vía.
      let cursor = inicio;
      for (const {
        extremos: [desde, hasta],
      } of delRamal) {
        if (desde > cursor) {
          agregar(cursor, desde, { via: null, segmentoId: null, motivo: "sin-segmento", camposSinDato: [] });
        }
        cursor = Math.max(cursor, hasta);
        if (cursor >= fin) break;
      }
      if (cursor < fin)
        agregar(cursor, fin, { via: null, segmentoId: null, motivo: "sin-segmento", camposSinDato: [] });
    }
    lista.sort(
      (a, b) => a.ramal.localeCompare(b.ramal) || a.kmDesde - b.kmDesde || String(a.via).localeCompare(String(b.via)),
    );
    const metros = lista.reduce((suma, s) => suma + enMetros(s.longitud), 0);
    return { linea, km: metros / 1000, segmentos: lista };
  });
}
