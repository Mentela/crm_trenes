// Decisión del sistema de tráfico de cada línea en la transición y su comunicación a la AC (REQ-TRA-002).
// Contrato 5.2.1 inc. 7: en la transición se decide mantener los sistemas de BCyL con sus licencias o proponer otro
// que cumpla el técnico art. 9. Contrato 5.2.2 inc. 2: se comunica a la AC el SGCTF que rige desde la TdP. Contrato
// 7.7.2: el sistema alternativo lleva sus licencias, certificaciones y adecuaciones. PBCG 3.2.11: la transición dura
// hasta 120 días. Qué «certificaciones» pide el 7.7.2 no está definido: queda como texto libre en `fundamento`
// («Interpretación: validar con el asesor»).
import { ErrorDeDominio } from "@crm/nucleo";
import { esFechaCivil } from "@crm/plazos";
import { type DecisionDeSistema, esDecisionDeSistema, esLineaDeLaConcesion } from "./catalogos.ts";

export type ErrorDeCampo = { campo: string; mensaje: string };

export const LARGO_MAXIMO_DEL_SISTEMA = 200;
export const LARGO_MAXIMO_DEL_FUNDAMENTO = 4000;
export const LARGO_MAXIMO_DE_LA_REFERENCIA = 200;

/** Lo que se registra de la transición de una línea y de su decisión. Las fechas van como `AAAA-MM-DD`. */
export type DatosDeDecision = {
  linea: string;
  /** Firma del contrato: desde acá corren los 120 días de la transición (PBCG 3.2.11). */
  firmaDelContrato: string;
  /** Toma de posesión: el SGCTF comunicado rige desde este día (contrato 5.2.2 inc. 2). */
  tomaDePosesion: string;
  /** `null` mientras la línea no decidió. */
  decision: DecisionDeSistema | null;
  decididaEl: string | null;
  /** Nombre del sistema: obligatorio para el sistema alternativo (contrato 7.7.2). */
  sistema: string | null;
  /** Licencias, certificaciones y adecuaciones que respaldan la decisión (contrato 5.2.1 inc. 7 y 7.7.2). */
  fundamento: string | null;
};

/** Lo que dice una comunicación a la AC: la decisión y el sistema que informó. */
export type Comunicado = { decision: DecisionDeSistema; sistema: string | null };

export type DatosDeComunicacion = {
  /** Fecha de la nota a la AC (`AAAA-MM-DD`). */
  comunicadaEl: string;
  /** Número de la nota o del expediente con que se presentó. */
  referencia: string;
};

const vacio = (texto: string | null) => texto === null || texto.trim() === "";

/** Las faltas de los datos de una decisión, todas juntas. */
export function erroresDeDecision(datos: DatosDeDecision): ErrorDeCampo[] {
  const errores: ErrorDeCampo[] = [];
  if (!esLineaDeLaConcesion(datos.linea)) {
    errores.push({ campo: "linea", mensaje: "Una de las líneas de la concesión: belgrano, san-martin o urquiza" });
  }
  const firmaValida = esFechaCivil(datos.firmaDelContrato);
  if (!firmaValida) errores.push({ campo: "firmaDelContrato", mensaje: "Fecha AAAA-MM-DD" });
  if (!esFechaCivil(datos.tomaDePosesion)) {
    errores.push({ campo: "tomaDePosesion", mensaje: "Fecha AAAA-MM-DD" });
  } else if (firmaValida && datos.tomaDePosesion <= datos.firmaDelContrato) {
    errores.push({ campo: "tomaDePosesion", mensaje: "Posterior a la firma del contrato" });
  }

  if (datos.decision !== null && !esDecisionDeSistema(datos.decision)) {
    errores.push({ campo: "decision", mensaje: "mantener_bcyl o sistema_alternativo" });
  }
  // La decisión y su fecha van juntas: o la línea decidió (con fecha) o todavía no.
  if (datos.decision === null && datos.decididaEl !== null) {
    errores.push({ campo: "decision", mensaje: "Con fecha de decisión, la decisión es obligatoria" });
  }
  if (datos.decision !== null && datos.decididaEl === null) {
    errores.push({ campo: "decididaEl", mensaje: "La fecha en que se decidió es obligatoria" });
  }
  if (datos.decididaEl !== null) {
    if (!esFechaCivil(datos.decididaEl)) errores.push({ campo: "decididaEl", mensaje: "Fecha AAAA-MM-DD" });
    else if (firmaValida && datos.decididaEl < datos.firmaDelContrato) {
      errores.push({ campo: "decididaEl", mensaje: "No anterior a la firma del contrato: se decide en la transición" });
    }
  }

  // Contrato 7.7.2: el sistema alternativo se identifica; el de BCyL ya es conocido.
  if (datos.decision === "sistema_alternativo" && vacio(datos.sistema)) {
    errores.push({ campo: "sistema", mensaje: "El nombre del sistema alternativo es obligatorio" });
  } else if (datos.sistema !== null && datos.sistema.length > LARGO_MAXIMO_DEL_SISTEMA) {
    errores.push({ campo: "sistema", mensaje: `Hasta ${LARGO_MAXIMO_DEL_SISTEMA} caracteres` });
  }
  if (datos.fundamento !== null && datos.fundamento.length > LARGO_MAXIMO_DEL_FUNDAMENTO) {
    errores.push({ campo: "fundamento", mensaje: `Hasta ${LARGO_MAXIMO_DEL_FUNDAMENTO} caracteres` });
  }
  return errores;
}

/**
 * Las faltas de una comunicación a la AC: solo se comunica una decisión tomada (contrato 5.2.2 inc. 2), en una fecha
 * no anterior a la decisión ni a la última comunicación ya registrada (`ultimaComunicadaEl`: lo que conoce la AC es
 * lo último que se le comunicó, y una nota anterior cambiaría en silencio cuál es), ni posterior a hoy, y con la
 * referencia de la nota.
 */
export function erroresDeComunicacion(
  decision: DatosDeDecision,
  comunicacion: DatosDeComunicacion,
  hoy: string,
  ultimaComunicadaEl: string | null = null,
): ErrorDeCampo[] {
  const errores: ErrorDeCampo[] = [];
  if (decision.decision === null) {
    errores.push({ campo: "decision", mensaje: "La línea todavía no decidió su sistema de tráfico" });
  }
  if (!esFechaCivil(comunicacion.comunicadaEl)) {
    errores.push({ campo: "comunicadaEl", mensaje: "Fecha AAAA-MM-DD" });
  } else if (decision.decididaEl !== null && comunicacion.comunicadaEl < decision.decididaEl) {
    errores.push({ campo: "comunicadaEl", mensaje: "No anterior a la fecha de la decisión" });
  } else if (ultimaComunicadaEl !== null && comunicacion.comunicadaEl < ultimaComunicadaEl) {
    errores.push({
      campo: "comunicadaEl",
      mensaje: `No anterior a la última comunicación registrada (${ultimaComunicadaEl})`,
    });
  } else if (comunicacion.comunicadaEl > hoy) {
    errores.push({ campo: "comunicadaEl", mensaje: "No posterior a hoy" });
  }
  if (vacio(comunicacion.referencia)) {
    errores.push({ campo: "referencia", mensaje: "El número de la nota o del expediente es obligatorio" });
  } else if (comunicacion.referencia.length > LARGO_MAXIMO_DE_LA_REFERENCIA) {
    errores.push({ campo: "referencia", mensaje: `Hasta ${LARGO_MAXIMO_DE_LA_REFERENCIA} caracteres` });
  }
  return errores;
}

const informa = (decision: Pick<DatosDeDecision, "decision" | "sistema">, c: Comunicado) =>
  c.decision === decision.decision && c.sistema === decision.sistema;

/**
 * La AC conoce el sistema que va a regir: la última comunicación (en el orden en que se presentaron) informó la
 * decisión y el sistema actuales. Lo que conoce la AC es lo último que se le comunicó: si la línea cambia de decisión
 * o de sistema después de comunicar, o vuelve a una que ya había comunicado antes de otra, hace falta comunicar de
 * nuevo (contrato 5.2.2 inc. 2).
 */
export function comunicacionVigente(
  decision: Pick<DatosDeDecision, "decision" | "sistema">,
  comunicaciones: readonly Comunicado[],
): boolean {
  if (decision.decision === null) return false;
  const ultima = comunicaciones.at(-1);
  return ultima !== undefined && informa(decision, ultima);
}

/**
 * Desde cuándo la AC conoce la decisión y el sistema actuales: la primera de la racha final de comunicaciones que los
 * informaron, o `null` si la última no los informó. Se ordenan por fecha de la nota; a igual fecha se respeta el orden
 * recibido (el de registro). Con esa fecha se cumplen los hitos del reloj (contrato 5.2.2 inc. 2).
 */
export function comunicadaVigenteEl(
  decision: Pick<DatosDeDecision, "decision" | "sistema">,
  comunicaciones: readonly (Comunicado & { comunicadaEl: string })[],
): string | null {
  if (decision.decision === null) return null;
  // `sort` es estable: a igual fecha queda el orden de registro.
  const ordenadas = [...comunicaciones].sort((a, b) =>
    a.comunicadaEl < b.comunicadaEl ? -1 : a.comunicadaEl > b.comunicadaEl ? 1 : 0,
  );
  let desde: string | null = null;
  for (let i = ordenadas.length - 1; i >= 0; i--) {
    const c = ordenadas[i];
    if (c === undefined || !informa(decision, c)) break;
    desde = c.comunicadaEl;
  }
  return desde;
}

/** Lanza un 422 con todas las faltas juntas, para que la persona las corrija de una vez. */
export function exigirSinErrores(
  errores: readonly ErrorDeCampo[],
  que = "La decisión del sistema de tráfico",
  codigo = "decision-invalida",
) {
  if (errores.length === 0) return;
  throw new ErrorDeDominio({
    codigo,
    titulo: `${que} tiene datos inválidos`,
    estado: 422,
    detalle: errores.map((e) => `${e.campo}: ${e.mensaje}`).join("; "),
    errores: [...errores],
  });
}
