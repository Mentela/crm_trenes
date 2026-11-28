// Procedimiento de solicitud de acceso y convenio de circulación modelo, versionados ante la AR (REQ-ACC-002 y
// REQ-ACC-003). Contrato 5.2.1 inc. 5, 7.2.3.1 y 7.2.3.2: el procedimiento se presenta en la transición para su
// aprobación, rige desde que se aprueba y todo cambio requiere aprobación previa. Técnico 2.1.1.8 y 5.4.2.3: el convenio
// modelo se presenta a la AR, que se expide en 15 días hábiles; si no lo hace, se firma con el modelo presentado, y los
// convenios firmados antes de la aprobación se ajustan después al modelo que se apruebe. Anexo IV 5.5: 1.000 UP por día
// de atraso en las condiciones para la TdP.
import { calendarioAdministrativo, fechaCivilAR, inicioDelDiaAR, sumarDias, sumarDiasHabiles } from "@crm/plazos";
import { type ErrorDeCampo, fechaValida, LARGO_MAXIMO_DE_TEXTO } from "./operadores.ts";

/** Los dos documentos de la concesión que se versionan ante la AR. */
export const DOCUMENTOS = ["procedimiento", "convenio_modelo"] as const;

export type Documento = (typeof DOCUMENTOS)[number];

export const NOMBRES_DE_DOCUMENTO: Record<Documento, string> = {
  procedimiento: "Procedimiento de solicitud de acceso",
  convenio_modelo: "Convenio de circulación modelo",
};

/** Estados de una versión: se presenta a la AR, se aprueba y la reemplaza la siguiente. */
export const ESTADOS_DE_VERSION = ["borrador", "presentada", "aprobada", "reemplazada"] as const;

export type EstadoDeVersion = (typeof ESTADOS_DE_VERSION)[number];

/** Técnico 5.4.2.3: la AR se expide sobre el convenio modelo en 15 días hábiles. */
export const DIAS_HABILES_DE_SILENCIO = 15;

/** Anexo IV 5.5: 1.000 UP por día de atraso en las condiciones para la TdP (cláusula 5.2.1). */
export const UP_POR_DIA_DE_ATRASO = 1000;

/**
 * Último día (`AAAA-MM-DD`) de los 15 días hábiles de la AR: se cuentan desde el día siguiente a la presentación, sin
 * sábados, domingos ni feriados nacionales (calendario administrativo, contrato 1.2.1.15).
 */
export function vencimientoDelSilencio(presentadaEl: string): string {
  return fechaCivilAR(
    sumarDiasHabiles(inicioDelDiaAR(presentadaEl), DIAS_HABILES_DE_SILENCIO, calendarioAdministrativo()),
  );
}

export type EstadoDelSilencio = "en_curso" | "aprobada_en_plazo" | "reemplazada_en_plazo" | "utilizable_por_silencio";

export type SilencioDeLaAR = {
  presentadaEl: string;
  /** Último día para que la AR se expida. */
  venceEl: string;
  estado: EstadoDelSilencio;
  /** Desde qué día se puede firmar con esta versión por el silencio de la AR, o `null`. */
  utilizableDesde: string | null;
};

/**
 * Reloj de los 15 DH de una versión presentada del modelo. Si la AR la aprueba hasta el último día, se cortó; si una
 * versión nueva la reemplaza antes, también. Si no, desde el día siguiente al vencimiento es utilizable por silencio,
 * y lo sigue siendo como hecho aunque después se apruebe o se reemplace.
 */
export function silencioDeLaAR(
  version: { presentadaEl: string; silencioVenceEl: string; aprobadaEl: string | null; reemplazadaEl: string | null },
  hoy: string,
): SilencioDeLaAR {
  const { presentadaEl, silencioVenceEl: venceEl, aprobadaEl, reemplazadaEl } = version;
  const base = { presentadaEl, venceEl };
  if (aprobadaEl !== null && aprobadaEl <= venceEl)
    return { ...base, estado: "aprobada_en_plazo", utilizableDesde: null };
  if (aprobadaEl === null && reemplazadaEl !== null && reemplazadaEl <= venceEl) {
    return { ...base, estado: "reemplazada_en_plazo", utilizableDesde: null };
  }
  if (hoy <= venceEl) return { ...base, estado: "en_curso", utilizableDesde: null };
  return { ...base, estado: "utilizable_por_silencio", utilizableDesde: sumarDias(venceEl, 1) };
}

export type DatosDeNuevaVersion = { titulo: string; referencia: string; cambios?: string | null };

export function erroresDeNuevaVersion(datos: DatosDeNuevaVersion): ErrorDeCampo[] {
  const errores: ErrorDeCampo[] = [];
  if (datos.titulo.trim() === "" || datos.titulo.length > LARGO_MAXIMO_DE_TEXTO) {
    errores.push({ campo: "titulo", mensaje: "Título de la versión" });
  }
  if (datos.referencia.trim() === "" || datos.referencia.length > LARGO_MAXIMO_DE_TEXTO) {
    errores.push({ campo: "referencia", mensaje: "Dónde está el texto de la versión (expediente, archivo o enlace)" });
  }
  if ((datos.cambios ?? "").length > LARGO_MAXIMO_DE_TEXTO) {
    errores.push({ campo: "cambios", mensaje: "Resumen de los cambios, hasta 4000 caracteres" });
  }
  return errores;
}

export type Presentacion = { presentadaEl: string; constancia: string };

/** Contrato 7.2.3.2: la presentación ante la AR lleva su fecha y su constancia, y no es posterior a hoy. */
export function erroresDePresentacion(datos: Presentacion, hoy: string): ErrorDeCampo[] {
  const errores: ErrorDeCampo[] = [];
  if (!fechaValida(datos.presentadaEl)) {
    errores.push({ campo: "presentadaEl", mensaje: "Fecha de la presentación ante la AR como AAAA-MM-DD" });
  } else if (datos.presentadaEl > hoy) {
    errores.push({ campo: "presentadaEl", mensaje: "La presentación no es posterior a hoy" });
  }
  if (datos.constancia.trim() === "" || datos.constancia.length > LARGO_MAXIMO_DE_TEXTO) {
    errores.push({ campo: "constancia", mensaje: "Constancia de la presentación (nota, expediente o cargo)" });
  }
  return errores;
}

export type Aprobacion = { aprobadaEl: string; acto: string };

/**
 * La aprobación lleva la fecha del acto de la AR y el acto, no antes de la presentación ni después de hoy. Tampoco es
 * anterior a la aprobación vigente que reemplaza (contrato 7.2.3.2: cada versión rige desde su aprobación, así que el
 * orden de las aprobaciones es el orden en que rigen).
 */
export function erroresDeAprobacion(
  datos: Aprobacion,
  contexto: { presentadaEl: string; hoy: string; aprobadaAnteriorEl?: string | null },
): ErrorDeCampo[] {
  const errores: ErrorDeCampo[] = [];
  const anterior = contexto.aprobadaAnteriorEl ?? null;
  if (!fechaValida(datos.aprobadaEl)) {
    errores.push({ campo: "aprobadaEl", mensaje: "Fecha del acto de aprobación como AAAA-MM-DD" });
  } else if (datos.aprobadaEl < contexto.presentadaEl) {
    errores.push({ campo: "aprobadaEl", mensaje: "La aprobación no es anterior a la presentación" });
  } else if (anterior !== null && datos.aprobadaEl < anterior) {
    errores.push({
      campo: "aprobadaEl",
      mensaje: `La aprobación no es anterior a la de la versión vigente (${anterior})`,
    });
  } else if (datos.aprobadaEl > contexto.hoy) {
    errores.push({ campo: "aprobadaEl", mensaje: "La aprobación no es posterior a hoy" });
  }
  if (datos.acto.trim() === "" || datos.acto.length > LARGO_MAXIMO_DE_TEXTO) {
    errores.push({ campo: "acto", mensaje: "Acto de aprobación de la AR (resolución o nota)" });
  }
  return errores;
}

/**
 * Técnico 5.4.2.3: un convenio firmado con una versión del modelo que nunca se aprobó queda «a ajustar» cuando hay
 * otra aprobada, hasta registrar la adenda. Si su versión se aprobó (antes o después de la firma), no se ajusta.
 */
export function necesitaAjuste(entrada: {
  firmadoCon: { id: string; aprobadaEl: string | null } | null;
  aprobado: { id: string } | null;
  conAdenda: boolean;
}): boolean {
  const { firmadoCon, aprobado, conAdenda } = entrada;
  if (!firmadoCon || !aprobado || conAdenda) return false;
  return firmadoCon.aprobadaEl === null && firmadoCon.id !== aprobado.id;
}

export type AtrasoDesdeLaTdP = { desde: string; dias: number; upPorDia: number; exposicionUP: number };

const DIA_MS = 86_400_000;
const comoDia = (fecha: string) => Date.parse(`${fecha}T00:00:00Z`) / DIA_MS;

/**
 * Anexo IV 5.5: desde la TdP sin la condición cumplida corre la multa de 1.000 UP por día. Cuenta cada día empezado,
 * el de la TdP incluido («Interpretación: validar con el asesor»: el anexo no dice si cuenta la presentación o la
 * aprobación; se toma la presentación, porque la aprobación no condiciona la TdP, contrato 5.2.3).
 */
export function atrasoDesdeLaTdP(tomaDePosesion: Date, hoy: string): AtrasoDesdeLaTdP | null {
  const desde = fechaCivilAR(tomaDePosesion);
  if (hoy < desde) return null;
  const dias = comoDia(hoy) - comoDia(desde) + 1;
  return { desde, dias, upPorDia: UP_POR_DIA_DE_ATRASO, exposicionUP: dias * UP_POR_DIA_DE_ATRASO };
}
