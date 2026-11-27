// Clase de vía de cada segmento: recibida, actual y exigida, la meta a una fecha y la brecha (REQ-RED-009). Reglas
// puras, sin base ni reloj: la fecha de la toma de posesión (TdP) y las obras comprometidas llegan explícitas.
//
// Técnico anexo III, p. 511 a 531, 26.2.6 y 26.4.5; contrato 9.2.1.1, 9.6.7 y 28.3.1.1 inc. 10; circular 5, C121,
// C124, C125 y C127: la clase que hay que alcanzar y mantener en cada tramo es la de la columna del anexo III que
// corresponde a la línea («Clase de Vía Concesionario» en Belgrano, «Clase de Vía Mínima de la Concesión» en San
// Martín y Urquiza), cualquiera sea la recibida, con 2 años desde la TdP para alcanzarla. Hasta entonces, y en los
// tramos con Obras Obligatorias (OO) u Optativas (OP) comprometidas hasta su habilitación, se mantiene la clase
// recibida del inventario inicial. La clase actual es la que corresponde a la velocidad del sector (Res. 87/2019).
import { ErrorDeDominio } from "@crm/nucleo";
import { CLASES_DE_VIA, type ClaseDeVia, type ValorDeClase, type Via } from "./capas.ts";
import { enMetros, extremosEnMetros } from "./km.ts";
import {
  type CambioConVigencia,
  cambioInvalido,
  type DatosDelCambio,
  type ErrorDeCampo,
  type FechaCivil,
  validarCambio,
} from "./vigencia.ts";

/** Una Obra Obligatoria (OO) u Optativa (OP) comprometida sobre km de un ramal, con su habilitación si ya la tiene. */
export type ObraComprometida = {
  /** Cómo se la conoce: «LGB 5». */
  obra: string;
  tipo: "OO" | "OP";
  ramal: string;
  kmDesde: number;
  kmHasta: number;
  /** Desde cuándo está comprometida. */
  comprometidaDesde: FechaCivil;
  /** El día en que se habilitó; `null` mientras no. */
  habilitadaEl: FechaCivil | null;
};

/** Lo que define la meta a una fecha: la TdP de la concesión y las obras comprometidas que se conocen. */
export type OpcionesDeLaMeta = {
  fecha: FechaCivil;
  tomaDePosesion: FechaCivil;
  obras?: readonly ObraComprometida[];
};

/** De dónde sale la meta: la recibida mientras corre el plazo o hay obra pendiente; la exigida después. */
export type CriterioDeLaMeta = "recibida-hasta-el-plazo" | "recibida-por-obra-pendiente" | "exigida";

export type ClaseMeta = { meta: ClaseDeVia | null; criterio: CriterioDeLaMeta; obra: string | null };

/** Un segmento de la capa de clase, con lo que hace falta para la meta y la brecha. */
export type SegmentoDeClase = {
  segmentoId: string;
  linea: string;
  ramal: string;
  via: Via;
  kmDesde: number;
  kmHasta: number;
  valor: ValorDeClase;
};

export type EstadoDeLaClase = "cumple" | "no-cumple" | "sin-dato";

export type EstadoDelSegmento = ClaseMeta & {
  segmentoId: string;
  ramal: string;
  via: Via;
  kmDesde: number;
  kmHasta: number;
  longitud: number;
  actual: ClaseDeVia | null;
  estado: EstadoDeLaClase;
};

/** La brecha de una línea a una fecha: km que cumplen, km con brecha y km sin dato (que no cuentan como cumplidos). */
export type BrechaDeClase = {
  linea: string;
  kmCumplidos: number;
  kmConBrecha: number;
  kmSinDato: number;
  segmentos: EstadoDelSegmento[];
};

/** La posición de la clase, de I (la menos exigente) a IV. */
export const ordenDeClase = (clase: ClaseDeVia) => CLASES_DE_VIA.indexOf(clase) + 1;

/**
 * El día desde el que rige la clase exigida: la TdP más 2 años (técnico 26.2.6; circular 5, C121). Un 29 de febrero
 * vence el 1 de marzo.
 */
export function plazoParaLaClaseExigida(tomaDePosesion: FechaCivil): FechaCivil {
  const [anio, mes, dia] = tomaDePosesion.split("-").map(Number) as [number, number, number];
  return new Date(Date.UTC(anio + 2, mes - 1, dia)).toISOString().slice(0, 10);
}

/** La obra comprometida y sin habilitar en `fecha` que toca los km del segmento, si hay. */
function obraPendiente(segmento: SegmentoDeClase, obras: readonly ObraComprometida[], fecha: FechaCivil) {
  const [desde, hasta] = extremosEnMetros(segmento);
  return obras.find((o) => {
    if (o.ramal !== segmento.ramal || o.comprometidaDesde > fecha) return false;
    if (o.habilitadaEl !== null && o.habilitadaEl <= fecha) return false;
    const [obraDesde, obraHasta] = extremosEnMetros(o);
    return Math.max(desde, obraDesde) < Math.min(hasta, obraHasta);
  });
}

/**
 * La clase meta del segmento a la fecha (REQ-RED-009): la recibida antes de la TdP + 2 años o mientras haya una OO u
 * OP comprometida sin habilitar en sus km; la exigida después. `meta: null` si el segmento no tiene esa clase.
 */
export function claseMeta(
  segmento: Pick<SegmentoDeClase, "ramal" | "kmDesde" | "kmHasta" | "valor">,
  opciones: OpcionesDeLaMeta,
): ClaseMeta {
  const { recibida, exigida } = segmento.valor;
  if (opciones.fecha < plazoParaLaClaseExigida(opciones.tomaDePosesion)) {
    return { meta: recibida, criterio: "recibida-hasta-el-plazo", obra: null };
  }
  const obra = obraPendiente(segmento as SegmentoDeClase, opciones.obras ?? [], opciones.fecha);
  if (obra) return { meta: recibida, criterio: "recibida-por-obra-pendiente", obra: obra.obra };
  return { meta: exigida, criterio: "exigida", obra: null };
}

/**
 * Si el segmento cumple su meta a la fecha: la clase actual alcanza la meta (contrato 28.3.1.1 inc. 10). Sin clase
 * actual o sin meta queda «sin dato» y no cuenta como cumplido. Una exigida menor que la actual se cumple: llegar a la
 * exigida no se trata como degradación de la cláusula 9.2.3 («Interpretación: validar con el asesor»).
 */
export function estadoDeLaClase(segmento: SegmentoDeClase, opciones: OpcionesDeLaMeta): EstadoDelSegmento {
  const meta = claseMeta(segmento, opciones);
  const { actual } = segmento.valor;
  const estado: EstadoDeLaClase =
    actual === null || meta.meta === null
      ? "sin-dato"
      : ordenDeClase(actual) >= ordenDeClase(meta.meta)
        ? "cumple"
        : "no-cumple";
  const [desde, hasta] = extremosEnMetros(segmento);
  return {
    segmentoId: segmento.segmentoId,
    ramal: segmento.ramal,
    via: segmento.via,
    kmDesde: segmento.kmDesde,
    kmHasta: segmento.kmHasta,
    longitud: (hasta - desde) / 1000,
    actual,
    ...meta,
    estado,
  };
}

/** La brecha en km por línea a la fecha (REQ-RED-009), con el estado de cada segmento. Las líneas, en orden. */
export function brechaDeClasePorLinea(
  segmentos: readonly SegmentoDeClase[],
  opciones: OpcionesDeLaMeta,
): BrechaDeClase[] {
  const porLinea = new Map<string, { metros: Record<EstadoDeLaClase, number>; segmentos: EstadoDelSegmento[] }>();
  for (const segmento of segmentos) {
    const estado = estadoDeLaClase(segmento, opciones);
    const linea = porLinea.get(segmento.linea) ?? {
      metros: { cumple: 0, "no-cumple": 0, "sin-dato": 0 },
      segmentos: [],
    };
    linea.metros[estado.estado] += enMetros(estado.longitud);
    linea.segmentos.push(estado);
    porLinea.set(segmento.linea, linea);
  }
  return [...porLinea.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([linea, { metros, segmentos: estados }]) => ({
      linea,
      kmCumplidos: metros.cumple / 1000,
      kmConBrecha: metros["no-cumple"] / 1000,
      kmSinDato: metros["sin-dato"] / 1000,
      segmentos: estados,
    }));
}

/** Lo que pide un cambio de la clase de un segmento: las clases que cambian y el cambio con su vigencia. */
export type DatosDeCambioDeClase = DatosDelCambio & {
  recibida?: ClaseDeVia | null;
  actual?: ClaseDeVia | null;
  exigida?: ClaseDeVia | null;
};

const CAMPOS_DE_CLASE = ["recibida", "actual", "exigida"] as const;

/**
 * Valida un cambio de la clase de un segmento (REQ-RED-009 y REQ-RED-033). Las clases que no vienen quedan como
 * estaban. La exigida sale de la columna del anexo III de la línea y no se edita sin un acto de la AC: si cambia, el
 * acto y su fecha son obligatorios. Lanza `cambio-invalido` (422) con todos los problemas juntos.
 */
export function validarCambioDeClase(
  anterior: ValorDeClase,
  entrada: DatosDeCambioDeClase,
  opciones: { autor: string; hoy: FechaCivil },
): { valor: ValorDeClase; cambio: CambioConVigencia } {
  const e = (typeof entrada === "object" && entrada !== null ? entrada : {}) as Record<string, unknown>;
  const errores: ErrorDeCampo[] = [];
  const valor: ValorDeClase = { ...anterior };
  for (const campo of CAMPOS_DE_CLASE) {
    const nuevo = e[campo];
    if (nuevo === undefined) continue;
    if (nuevo !== null && !(CLASES_DE_VIA as readonly unknown[]).includes(nuevo)) {
      errores.push({ campo, mensaje: "La clase de vía es I, II, III o IV (o null si no hay dato)" });
      continue;
    }
    valor[campo] = nuevo as ClaseDeVia | null;
  }
  if (errores.length === 0 && CAMPOS_DE_CLASE.every((c) => valor[c] === anterior[c])) {
    errores.push({ campo: "clase", mensaje: "El cambio no cambia ninguna clase del segmento" });
  } else if (errores.length === 0 && CAMPOS_DE_CLASE.every((c) => valor[c] === null)) {
    errores.push({ campo: "clase", mensaje: "Un segmento de clase trae al menos una de las clases" });
  }
  // Contrato 9.6.7 y técnico anexo III: la exigida solo la cambia un acto de la AC.
  const exigirActo = valor.exigida !== anterior.exigida;
  let cambio: CambioConVigencia | undefined;
  try {
    cambio = validarCambio(entrada, { ...opciones, exigirActo });
  } catch (error) {
    if (!(error instanceof ErrorDeDominio)) throw error;
    errores.push(...(error.errores ?? []));
  }
  if (errores.length > 0 || cambio === undefined) throw cambioInvalido(errores);
  return { valor, cambio };
}
