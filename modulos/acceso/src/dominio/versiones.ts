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

/**
 * Estados de una versión: se presenta a la AR, que la aprueba, la observa o la rechaza; una aprobada o una presentada
 * pendiente la reemplaza la siguiente. Una observada o una rechazada no rige ni se aprueba: el cambio es otra versión.
 */
export const ESTADOS_DE_VERSION = [
  "borrador",
  "presentada",
  "aprobada",
  "observada",
  "rechazada",
  "reemplazada",
] as const;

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

/** Lo que la AR responde sobre una versión presentada cuando no la aprueba (técnico 5.4.2.3; contrato 7.2.3.2). */
export const RESULTADOS_DE_RESPUESTA = ["observada", "rechazada"] as const;

export type ResultadoDeRespuesta = (typeof RESULTADOS_DE_RESPUESTA)[number];

export const ESTADOS_DEL_SILENCIO = [
  "en_curso",
  "aprobada_en_plazo",
  "observada_en_plazo",
  "rechazada_en_plazo",
  "reemplazada_en_plazo",
  "utilizable_por_silencio",
] as const;

export type EstadoDelSilencio = (typeof ESTADOS_DEL_SILENCIO)[number];

export type SilencioDeLaAR = {
  presentadaEl: string;
  /** Último día para que la AR se expida. */
  venceEl: string;
  estado: EstadoDelSilencio;
  /** Desde qué día se puede firmar con esta versión por el silencio de la AR, o `null`. */
  utilizableDesde: string | null;
};

/**
 * Reloj de los 15 DH de una versión presentada del modelo. Si la AR la aprueba, la observa o la rechaza hasta el último
 * día, se cortó; si una versión nueva la reemplaza antes, también. El reemplazo cuenta desde la presentación de la
 * versión nueva ante la AR, no desde el día en que se cargó. Si no, desde el día siguiente al vencimiento es utilizable
 * por silencio, y lo sigue siendo como hecho aunque después se apruebe, se observe, se rechace o se reemplace.
 */
export function silencioDeLaAR(
  version: {
    presentadaEl: string;
    silencioVenceEl: string;
    aprobadaEl: string | null;
    reemplazadaEl: string | null;
    respuesta?: { resultado: ResultadoDeRespuesta; respondidaEl: string } | null;
  },
  hoy: string,
): SilencioDeLaAR {
  const { presentadaEl, silencioVenceEl: venceEl, aprobadaEl, reemplazadaEl } = version;
  const respuesta = version.respuesta ?? null;
  const base = { presentadaEl, venceEl };
  if (aprobadaEl !== null && aprobadaEl <= venceEl)
    return { ...base, estado: "aprobada_en_plazo", utilizableDesde: null };
  if (respuesta !== null && respuesta.respondidaEl <= venceEl) {
    return { ...base, estado: `${respuesta.resultado}_en_plazo`, utilizableDesde: null };
  }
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

/**
 * `correccion`: motivo, si la presentación corrige la fecha mal cargada de la presentada pendiente. La versión nueva la
 * reemplaza desde la presentación de aquella, que queda sin efecto (la anterior no se edita: `version_inmutable`).
 */
export type Presentacion = { presentadaEl: string; constancia: string; correccion?: string | null };

/**
 * Contrato 7.2.3.2: la presentación ante la AR lleva su fecha y su constancia, y no es posterior a hoy. Si reemplaza a
 * una presentada pendiente (`pendienteEl`), no es anterior a ella, salvo que corrija su fecha mal cargada: si no, un
 * reemplazo con fecha vieja borraría un silencio ya cumplido (técnico 5.4.2.3).
 */
export function erroresDePresentacion(
  datos: Presentacion,
  hoy: string,
  pendienteEl: string | null = null,
): ErrorDeCampo[] {
  const errores: ErrorDeCampo[] = [];
  const correccion = datos.correccion ?? null;
  if (!fechaValida(datos.presentadaEl)) {
    errores.push({ campo: "presentadaEl", mensaje: "Fecha de la presentación ante la AR como AAAA-MM-DD" });
  } else if (datos.presentadaEl > hoy) {
    errores.push({ campo: "presentadaEl", mensaje: "La presentación no es posterior a hoy" });
  } else if (correccion === null && pendienteEl !== null && datos.presentadaEl < pendienteEl) {
    errores.push({
      campo: "presentadaEl",
      mensaje: `La presentación no es anterior a la pendiente que reemplaza (${pendienteEl}); si corrige su fecha, indicá la corrección`,
    });
  }
  if (datos.constancia.trim() === "" || datos.constancia.length > LARGO_MAXIMO_DE_TEXTO) {
    errores.push({ campo: "constancia", mensaje: "Constancia de la presentación (nota, expediente o cargo)" });
  }
  if (correccion !== null && (correccion.trim() === "" || correccion.length > LARGO_MAXIMO_DE_TEXTO)) {
    errores.push({ campo: "correccion", mensaje: "Motivo de la corrección de la presentación pendiente" });
  }
  return errores;
}

export type Respuesta = { resultado: ResultadoDeRespuesta; respondidaEl: string; constancia: string };

/**
 * Técnico 5.4.2.3 y contrato 7.2.3.2: la respuesta de la AR que observa o rechaza una versión presentada lleva su
 * resultado, su fecha y su constancia; no es anterior a la presentación ni posterior a hoy.
 */
export function erroresDeRespuesta(datos: Respuesta, contexto: { presentadaEl: string; hoy: string }): ErrorDeCampo[] {
  const errores: ErrorDeCampo[] = [];
  if (!RESULTADOS_DE_RESPUESTA.includes(datos.resultado)) {
    errores.push({ campo: "resultado", mensaje: "Resultado de la respuesta de la AR: observada o rechazada" });
  }
  if (!fechaValida(datos.respondidaEl)) {
    errores.push({ campo: "respondidaEl", mensaje: "Fecha de la respuesta de la AR como AAAA-MM-DD" });
  } else if (datos.respondidaEl < contexto.presentadaEl) {
    errores.push({ campo: "respondidaEl", mensaje: "La respuesta no es anterior a la presentación" });
  } else if (datos.respondidaEl > contexto.hoy) {
    errores.push({ campo: "respondidaEl", mensaje: "La respuesta no es posterior a hoy" });
  }
  if (datos.constancia.trim() === "" || datos.constancia.length > LARGO_MAXIMO_DE_TEXTO) {
    errores.push({ campo: "constancia", mensaje: "Constancia de la respuesta de la AR (nota o expediente)" });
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
 * Técnico 5.4.2.3: un convenio firmado con una versión del modelo que nunca se aprobó queda «a ajustar» cuando se
 * aprueba otro modelo, hasta registrar la adenda. Si su versión se aprobó (antes o después de la firma), no se ajusta.
 * Cuenta el orden de las fechas, no el número de versión: firmado con una versión utilizable por silencio, solo se
 * ajusta a una aprobada después de la firma (`firmadoEl`), porque una aprobada antes ya regía cuando se firmó y nada
 * cambió después. Si la versión no era utilizable al firmar (`utilizableDesde` nulo o posterior: un convenio cargado
 * antes de exigir el modelo vigente), nunca rigió y se ajusta a la aprobada. Sin las fechas no se puede saber qué
 * regía al firmar, y también se marca a ajustar.
 */
export function necesitaAjuste(entrada: {
  firmadoCon: { id: string; aprobadaEl: string | null; utilizableDesde?: string | null } | null;
  aprobado: { id: string; aprobadaEl?: string | null } | null;
  /** Firma de la segunda parte (`AAAA-MM-DD`). */
  firmadoEl?: string;
  conAdenda: boolean;
}): boolean {
  const { firmadoCon, aprobado, firmadoEl, conAdenda } = entrada;
  if (!firmadoCon || !aprobado || conAdenda) return false;
  if (firmadoCon.aprobadaEl !== null || firmadoCon.id === aprobado.id) return false;
  const aprobadoEl = aprobado.aprobadaEl ?? null;
  if (firmadoEl === undefined || aprobadoEl === null) return true;
  const { utilizableDesde } = firmadoCon;
  if (utilizableDesde !== undefined && (utilizableDesde === null || utilizableDesde > firmadoEl)) return true;
  return aprobadoEl > firmadoEl;
}

/** Hechos de una versión que deciden si regía en una fecha. */
export type HechosDeVersion = {
  presentadaEl: string | null;
  /** Solo del modelo presentado: último día de los 15 DH de la AR. */
  silencioVenceEl: string | null;
  aprobadaEl: string | null;
  /** Fecha del acto ante la AR que la reemplazó (presentación o aprobación de la nueva). */
  reemplazadaEl: string | null;
  respuesta?: { resultado: ResultadoDeRespuesta; respondidaEl: string } | null;
};

/**
 * La versión regía el día `fecha` (`AAAA-MM-DD`): aprobada desde su aprobación (contrato 7.2.3.2), o del modelo,
 * utilizable por silencio desde el día siguiente a los 15 DH (técnico 5.4.2.3); en los dos casos hasta el día en que
 * otra la reemplazó, y la utilizable por silencio también hasta la respuesta tardía de la AR que la observa o rechaza.
 * Un borrador, una presentada en curso o una observada o rechazada dentro del plazo no rigen nunca.
 */
export function vigenteALaFecha(version: HechosDeVersion, fecha: string): boolean {
  const { presentadaEl, silencioVenceEl, aprobadaEl, reemplazadaEl } = version;
  const respuesta = version.respuesta ?? null;
  if (reemplazadaEl !== null && reemplazadaEl <= fecha) return false;
  if (aprobadaEl !== null && aprobadaEl <= fecha) return true;
  if (presentadaEl === null || silencioVenceEl === null) return false;
  if (respuesta !== null && respuesta.respondidaEl <= fecha) return false;
  const { utilizableDesde } = silencioDeLaAR(
    { presentadaEl, silencioVenceEl, aprobadaEl, reemplazadaEl, respuesta },
    fecha,
  );
  return utilizableDesde !== null && utilizableDesde <= fecha;
}

/** Datos del texto de una versión: la corrección de una fecha no los cambia. */
export type TextoDeVersion = { titulo: string; referencia: string; cambios: string | null };

/**
 * Técnico 5.4.2.3: la versión que corrige la fecha mal cargada de la presentada pendiente solo corrige la fecha; es
 * el mismo texto, con el mismo título, la misma referencia y los mismos cambios. Si no, es otra versión del modelo y
 * no puede dejar sin efecto el silencio de aquella.
 */
export function erroresDeCorreccion(correctora: TextoDeVersion, pendiente: TextoDeVersion): ErrorDeCampo[] {
  const iguales =
    correctora.titulo === pendiente.titulo &&
    correctora.referencia === pendiente.referencia &&
    (correctora.cambios ?? null) === (pendiente.cambios ?? null);
  return iguales
    ? []
    : [
        {
          campo: "correccion",
          mensaje:
            "La corrección solo cambia la fecha: la versión que corrige tiene el mismo título, referencia y cambios que la pendiente",
        },
      ];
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
