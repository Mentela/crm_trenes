// Tramos concesionados y alcance de la concesión (REQ-RED-001). Reglas puras, sin base ni reloj: la fecha de
// vigencia llega siempre explícita (ADR 0009 §2).
//
// PBCG 3.2.2.1 inc. 1 ap. a) y PBCP de cada línea, art. 3.1 y anexo 1 («Ramales objeto de la Concesión»): la
// concesión abarca los ramales y tramos del mapa y del listado del anexo I; lo que no figura ahí no es de la
// concesión, salvo que el Concedente afecte otros bienes a pedido del concesionario (contrato 6.2.1).
import { ErrorDeDominio } from "@crm/nucleo";

/** Fecha civil 'AAAA-MM-DD'. Una vigencia rige desde `vigenteDesde` inclusive hasta `vigenteHasta` exclusive. */
export type FechaCivil = string;

/**
 * De dónde sale un tramo (REQ-RED-001): la fila del listado del anexo I del PBCP de su línea, o el acto posterior del
 * Concedente que lo afecta a la concesión, con su fecha.
 */
export type OrigenDelTramo =
  | { tipo: "anexo-i"; linea: string; pagina: number; fila: number }
  | { tipo: "acto-de-afectacion"; acto: string; fecha: FechaCivil };

/** Lo que pide el alta de un tramo. Los km son las progresivas globales del ramal; pueden ser descendentes. */
export type DatosDeTramo = {
  ramal: string;
  kmDesde: number;
  kmHasta: number;
  origen: OrigenDelTramo;
  vigenteDesde: FechaCivil;
  vigenteHasta?: FechaCivil | null;
};

/** Tramo validado: km redondeados a la milésima (1 m) y la baja explícita (`null` mientras rige). */
export type Tramo = Required<DatosDeTramo> & { vigenteHasta: FechaCivil | null };

/** Lo que ocupa un tramo en la red y en el tiempo: con esto se decide superposición y alcance. */
export type ExtensionDeTramo = Pick<Tramo, "ramal" | "kmDesde" | "kmHasta" | "vigenteDesde" | "vigenteHasta">;

/** Leyenda con que se marca una ubicación que no cae en ningún tramo concesionado vigente (REQ-RED-001). */
export const FUERA_DE_LA_CONCESION = "fuera de la concesión";

export type SituacionEnLaConcesion<T extends ExtensionDeTramo = Tramo> =
  | { dentro: true; tramo: T }
  | { dentro: false; situacion: typeof FUERA_DE_LA_CONCESION };

type ErrorDeCampo = { campo: string; mensaje: string };

/** Entrada que no cumple las reglas del tramo; lleva todos los campos con problemas juntos. */
export const tramoInvalido = (errores: ErrorDeCampo[]) =>
  new ErrorDeDominio({
    codigo: "tramo-invalido",
    titulo: "El tramo no se puede cargar",
    estado: 422,
    detalle: errores.map((e) => e.mensaje).join("; "),
    errores,
  });

/** Ya hay un tramo del mismo ramal que comparte km y vigencia: los tramos de un ramal no se superponen. */
export const tramoSuperpuesto = (detalle: string) =>
  new ErrorDeDominio({
    codigo: "tramo-superpuesto",
    titulo: "El tramo se superpone con otro vigente del mismo ramal",
    estado: 409,
    detalle,
  });

const ubicacionInvalida = (errores: ErrorDeCampo[]) =>
  new ErrorDeDominio({
    codigo: "ubicacion-invalida",
    titulo: "Ubicación inválida",
    estado: 400,
    detalle: errores.map((e) => e.mensaje).join("; "),
    errores,
  });

/** Mismo formato que los ids de línea y ramal de `plataforma/red`. */
const RE_CODIGO = /^[a-z0-9][a-z0-9-]*$/;
const RE_FECHA = /^\d{4}-\d{2}-\d{2}$/;
/** Las progresivas se guardan como `numeric(9, 3)`: hasta 999.999,999 km. */
const KM_MAXIMO = 1_000_000;

const esCodigo = (valor: unknown): valor is string => typeof valor === "string" && RE_CODIGO.test(valor);

/** Una fecha 'AAAA-MM-DD' que existe en el calendario (un 30 de febrero no). */
export function esFechaCivil(valor: unknown): valor is FechaCivil {
  if (typeof valor !== "string" || !RE_FECHA.test(valor)) return false;
  const instante = Date.parse(`${valor}T12:00:00Z`);
  return !Number.isNaN(instante) && new Date(instante).toISOString().slice(0, 10) === valor;
}

const esEnteroPositivo = (valor: unknown): valor is number => Number.isInteger(valor) && (valor as number) > 0;

/** Km en metros enteros: se compara a la milésima de km, sin error de coma flotante. */
const enMetros = (km: number) => Math.round(km * 1000);

function kmValido(valor: unknown, campo: string, errores: ErrorDeCampo[]): number | undefined {
  if (typeof valor !== "number" || !Number.isFinite(valor)) {
    errores.push({ campo, mensaje: `${campo}: el km tiene que ser un número` });
    return undefined;
  }
  if (Math.abs(enMetros(valor)) >= KM_MAXIMO * 1000) {
    errores.push({ campo, mensaje: `${campo}: el km va de -999999,999 a 999999,999` });
    return undefined;
  }
  return enMetros(valor) / 1000;
}

function origenValido(origen: unknown, errores: ErrorDeCampo[]): OrigenDelTramo | undefined {
  const o = (typeof origen === "object" && origen !== null ? origen : {}) as Record<string, unknown>;
  if (o.tipo === "anexo-i") {
    const antes = errores.length;
    if (!esCodigo(o.linea)) errores.push({ campo: "origen.linea", mensaje: "Indicá la línea del PBCP del anexo I" });
    if (!esEnteroPositivo(o.pagina)) {
      errores.push({ campo: "origen.pagina", mensaje: "La página del anexo I es un entero mayor que cero" });
    }
    if (!esEnteroPositivo(o.fila)) {
      errores.push({ campo: "origen.fila", mensaje: "La fila del listado del anexo I es un entero mayor que cero" });
    }
    if (errores.length > antes) return undefined;
    return { tipo: "anexo-i", linea: o.linea as string, pagina: o.pagina as number, fila: o.fila as number };
  }
  if (o.tipo === "acto-de-afectacion") {
    const acto = typeof o.acto === "string" ? o.acto.trim() : "";
    const antes = errores.length;
    if (acto === "") errores.push({ campo: "origen.acto", mensaje: "Indicá el acto de afectación del Concedente" });
    if (!esFechaCivil(o.fecha)) {
      errores.push({ campo: "origen.fecha", mensaje: "La fecha del acto de afectación va como AAAA-MM-DD" });
    }
    if (errores.length > antes) return undefined;
    return { tipo: "acto-de-afectacion", acto, fecha: o.fecha as FechaCivil };
  }
  // REQ-RED-001: la carga rechaza un tramo sin origen.
  errores.push({
    campo: "origen",
    mensaje: "Todo tramo necesita su origen: la línea, página y fila del anexo I, o el acto de afectación con su fecha",
  });
  return undefined;
}

/**
 * Valida el alta de un tramo concesionado y lo normaliza. Lanza `tramo-invalido` (422) con todos los problemas juntos.
 * PBCP de cada línea, anexo 1: cada tramo tiene km desde y km hasta sobre las progresivas globales del ramal
 * (técnico 25.3.7.10), que pueden ser descendentes (técnico anexo III, ramal F1).
 */
export function validarTramo(entrada: DatosDeTramo): Tramo {
  const errores: ErrorDeCampo[] = [];
  const e = entrada as unknown as Record<string, unknown>;
  if (!esCodigo(e.ramal)) {
    errores.push({ campo: "ramal", mensaje: "El ramal va en minúsculas, dígitos y guiones" });
  }
  const kmDesde = kmValido(e.kmDesde, "kmDesde", errores);
  const kmHasta = kmValido(e.kmHasta, "kmHasta", errores);
  if (kmDesde !== undefined && kmHasta !== undefined && kmDesde === kmHasta) {
    errores.push({
      campo: "kmHasta",
      mensaje: "El tramo tiene que tener largo: km desde y km hasta no pueden coincidir",
    });
  }
  // PBCG 3.2.2.1 inc. 1 ap. a); contrato 6.2.1.
  const origen = origenValido(e.origen, errores);
  const desdeValido = esFechaCivil(e.vigenteDesde);
  if (!desdeValido) {
    errores.push({ campo: "vigenteDesde", mensaje: "La fecha desde la que rige el tramo va como AAAA-MM-DD" });
  } else if (origen?.tipo === "acto-de-afectacion" && (e.vigenteDesde as string) < origen.fecha) {
    // Contrato 6.2.1: un bien afectado después es de la concesión desde el acto que lo afecta, no antes.
    errores.push({
      campo: "vigenteDesde",
      mensaje: "Un tramo afectado no rige antes de la fecha del acto de afectación",
    });
  }
  const hasta = e.vigenteHasta ?? null;
  if (hasta !== null && !esFechaCivil(hasta)) {
    errores.push({ campo: "vigenteHasta", mensaje: "La baja del tramo va como AAAA-MM-DD" });
  } else if (hasta !== null && desdeValido && hasta <= (e.vigenteDesde as string)) {
    errores.push({ campo: "vigenteHasta", mensaje: "La baja del tramo tiene que ser posterior a su inicio" });
  }
  if (errores.length > 0) throw tramoInvalido(errores);
  return {
    ramal: e.ramal as string,
    kmDesde: kmDesde as number,
    kmHasta: kmHasta as number,
    origen: origen as OrigenDelTramo,
    vigenteDesde: e.vigenteDesde as FechaCivil,
    vigenteHasta: hasta as FechaCivil | null,
  };
}

/** Extremos del tramo en metros, de menor a mayor (vale igual para progresivas descendentes). */
const extremos = (t: ExtensionDeTramo): [number, number] => {
  const a = enMetros(t.kmDesde);
  const b = enMetros(t.kmHasta);
  return a < b ? [a, b] : [b, a];
};

/** `fecha` cae en la vigencia del tramo. Las fechas 'AAAA-MM-DD' se ordenan como texto. */
const rigeEn = (t: ExtensionDeTramo, fecha: FechaCivil) =>
  t.vigenteDesde <= fecha && (t.vigenteHasta === null || fecha < t.vigenteHasta);

/**
 * Dos tramos del mismo ramal se superponen si comparten km (más que un extremo: los contiguos no se superponen) y
 * rigen a la vez en algún día (REQ-RED-001 y REQ-RED-002: los tramos de un mismo ramal no se superponen).
 */
export function seSuperponen(a: ExtensionDeTramo, b: ExtensionDeTramo): boolean {
  if (a.ramal !== b.ramal) return false;
  const [desdeA, hastaA] = extremos(a);
  const [desdeB, hastaB] = extremos(b);
  const compartenKm = Math.max(desdeA, desdeB) < Math.min(hastaA, hastaB);
  const rigenALaVez =
    (b.vigenteHasta === null || a.vigenteDesde < b.vigenteHasta) &&
    (a.vigenteHasta === null || b.vigenteDesde < a.vigenteHasta);
  return compartenKm && rigenALaVez;
}

/** El primer tramo de `existentes` que se superpone con `nuevo`, si hay. */
export function buscarSuperpuesto<T extends ExtensionDeTramo>(
  existentes: readonly T[],
  nuevo: ExtensionDeTramo,
): T | undefined {
  return existentes.find((t) => seSuperponen(t, nuevo));
}

/**
 * Dados un ramal, un km y una fecha, dice si la ubicación cae en un tramo concesionado vigente ese día (con sus
 * extremos) o queda «fuera de la concesión» (REQ-RED-001; PBCG 3.2.2.1 inc. 1 ap. a). El km se compara a la milésima.
 */
export function situacionEnLaConcesion<T extends ExtensionDeTramo>(
  tramos: readonly T[],
  ubicacion: { ramal: string; km: number; fecha: FechaCivil },
): SituacionEnLaConcesion<T> {
  const errores: ErrorDeCampo[] = [];
  if (typeof ubicacion.km !== "number" || !Number.isFinite(ubicacion.km)) {
    errores.push({ campo: "km", mensaje: "El km tiene que ser un número" });
  }
  if (!esFechaCivil(ubicacion.fecha)) errores.push({ campo: "fecha", mensaje: "La fecha va como AAAA-MM-DD" });
  if (errores.length > 0) throw ubicacionInvalida(errores);
  const km = enMetros(ubicacion.km);
  const tramo = tramos.find((t) => {
    if (t.ramal !== ubicacion.ramal || !rigeEn(t, ubicacion.fecha)) return false;
    const [desde, hasta] = extremos(t);
    return desde <= km && km <= hasta;
  });
  return tramo ? { dentro: true, tramo } : { dentro: false, situacion: FUERA_DE_LA_CONCESION };
}
