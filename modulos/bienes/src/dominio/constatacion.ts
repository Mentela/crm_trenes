// Reglas puras de la constatación de la AC en el reclamo (REQ-BIE-007; contrato 9.6.7; anexo IV 5, regla general; ADR
// 0017, opción A + D; T1-175).
//
// El escudo del 9.6.7 (`no_sancionable`) no queda en manos de quien se beneficia de él: pide el acta (o el acuse) de
// constatación de la AC adjunta como evidencia, con la huella SHA-256 de su PDF, y la confirmación de una persona
// distinta de quien la cargó (revisión de la PR #200, `plan/decisiones.md`). El estado constatado que cuenta es el que
// figura en el acta y se carga con ella. Lo que el sistema registra es la «constancia de quién constató según el acta»
// (nombre y cargo en la AC y la fecha de la constatación): que el PDF diga eso lo verifica una persona mirándolo.
import {
  aFechaArgentina,
  type ErrorDeCampo,
  ESTADOS_DE_BIEN,
  type EstadoDeBien,
  esEstadoDeBien,
  fechaValida,
} from "./bienes.ts";
import { type RespaldoDeLaConstatacion, texto, textoDeLaMarca } from "./lineaDeBase.ts";
import { faltasDeLaPersona } from "./textosEnLaAuditoria.ts";

export type { RespaldoDeLaConstatacion } from "./lineaDeBase.ts";

/** Constancia de quién constató según el acta: lo que figura en el PDF, tal como lo carga una persona. */
export type ConstanciaDeQuienConstato = { nombre: string; cargo: string };

export type DatosDeLaConstatacion = {
  /** El estado del bien que figura en el acta de constatación (escala del estado). */
  estadoConstatado: EstadoDeBien;
  constatadaPor: ConstanciaDeQuienConstato;
  /** AAAA-MM-DD de la constatación que figura en el acta. */
  fechaDeConstatacion: string;
};

export type EntradaDeConstatacion = {
  estadoConstatado?: string | null;
  constatadaPor?: { nombre?: string | null; cargo?: string | null } | null;
  fechaDeConstatacion?: string | null;
};

/**
 * Las fechas contra las que se mide la del acta de constatación: la del reclamo que respalda y la del Acta de TdP que
 * rige para el bien (`tdpQueRige`: la más tardía entre la de la línea del reclamo y la de la línea de base del bien;
 * T1-318), `null` si no hay ninguna.
 */
export type LimitesDeLaConstatacion = { fechaDelReclamo: string; fechaDeLaTdp: string | null };

/**
 * La fecha del Acta de TdP contra la que se mide el acta de constatación (T1-318, revisión de la PR #404): la más tardía
 * entre la de la línea del reclamo (el inventario inicial congelado de su empresa y su línea) y la `fechaDelActa` de la
 * línea de base del bien (el inventario inicial que lo contiene); si hay una sola, esa; sin ninguna, `null`.
 *
 * Contrato 9.6.7 y 5.4.2: nunca se acepta un acta anterior a una TdP que aplique al bien. Un bien que pasa a una línea
 * sin TdP (o con una anterior) se recibió igual con la TdP de su línea de base; uno que pasa a una línea con TdP
 * posterior queda en esa línea desde entonces. El costo: un acta que valía contra la línea de base se rechaza si el
 * bien pasa a una línea con TdP posterior (aceptado por delegación el 2026-12-21; validar con el asesor).
 */
export function tdpQueRige(deLaLineaDelReclamo: string | null, deLaLineaDeBase: string | null): string | null {
  // AAAA-MM-DD ordena como fecha: la última del orden es la más tardía.
  const presentes = [deLaLineaDelReclamo, deLaLineaDeBase]
    .filter((fecha): fecha is string => fecha !== null)
    .map((fecha) => aFechaArgentina(fecha) ?? fecha)
    .sort();
  return presentes.at(-1) ?? null;
}

/** Lo que cita cada marca de un acta anterior a la TdP que pasa a regir (T1-369). */
export const CITA_DE_LA_MARCA = "Contrato 9.6.7 y 5.4.2";

/**
 * Si un acta de constatación es anterior a la TdP que rige (contrato 9.6.7 y 5.4.2; T1-369), con el límite de
 * `faltaPorFechaAnterior`: la misma fecha no es anterior.
 */
export function anteriorALaTdp(fechaDeConstatacion: string, fechaDeLaTdp: string): boolean {
  const constatacion = aFechaArgentina(fechaDeConstatacion);
  const tdp = aFechaArgentina(fechaDeLaTdp);
  return constatacion !== null && tdp !== null && constatacion < tdp;
}

/**
 * La fecha de la TdP que rige si el acta de constatación está marcada y sigue siendo anterior a ella; si no, `null`
 * (contrato 9.6.7 y 5.4.2; T1-369). Es la única regla que dice si una marca vale: quita el escudo y se muestra solo con
 * esto. La marca es el registro de lo que pasó al congelar y no cambia, pero la TdP que rige sí: si después se congela
 * otra línea con el bien en su inventario y una TdP más temprana, esa pasa a ser su línea de base (`tdpQueRige`). Así el
 * resultado no depende del orden en que se congelan las líneas.
 */
export function tdpDeLaMarcaVigente({
  marcada,
  fechaDeConstatacion,
  fechaDeLaTdp,
}: {
  marcada: boolean;
  fechaDeConstatacion: string;
  /** La del Acta de TdP que rige hoy para el bien, no la de cuando se marcó. */
  fechaDeLaTdp: string | null;
}): string | null {
  return marcada && fechaDeLaTdp !== null && anteriorALaTdp(fechaDeConstatacion, fechaDeLaTdp) ? fechaDeLaTdp : null;
}

/**
 * La falta de una constatación fechada antes del reclamo o antes del Acta de TdP (T1-253), o `null`. El límite es
 * inclusivo: la misma fecha se acepta. Las fechas se comparan como fechas argentinas (`aFechaArgentina`).
 *
 * Contrato 9.6.7: los 2 años del escudo y el inventario de inicio con el que se compara corren desde la TdP; contrato
 * 5.4.2: el Acta de TdP fija ese inventario de inicio; anexo IV 7, paso 1: el acta de constatación lleva lugar, fecha y
 * hora de lo constatado. Un acta anterior al reclamo o a la TdP no constata el estado del bien en el reclamo.
 * Interpretación (el pliego no lo dice con estas palabras): validar con el asesor.
 */
export function faltaPorFechaAnterior(
  fechaDeConstatacion: string,
  { fechaDelReclamo, fechaDeLaTdp }: LimitesDeLaConstatacion,
): ErrorDeCampo | null {
  const constatacion = aFechaArgentina(fechaDeConstatacion);
  if (constatacion === null) return null;
  const reclamo = aFechaArgentina(fechaDelReclamo);
  const tdp = fechaDeLaTdp === null ? null : aFechaArgentina(fechaDeLaTdp);
  // Se informa el límite más tardío: es el que hay que cumplir.
  if (tdp !== null && constatacion < tdp && (reclamo === null || tdp >= reclamo)) {
    return {
      campo: "fechaDeConstatacion",
      mensaje: `La constatación no puede ser anterior al Acta de TdP que rige para el bien (${tdp}): desde ahí corren los 2 años y el inventario de inicio (contrato 9.6.7 y 5.4.2)`,
    };
  }
  if (reclamo !== null && constatacion < reclamo) {
    return {
      campo: "fechaDeConstatacion",
      mensaje: `La constatación no puede ser anterior al reclamo que respalda (${reclamo}): el acta constata el estado del bien en el reclamo (contrato 9.6.7; anexo IV 7)`,
    };
  }
  return null;
}

/**
 * Valida lo que se carga con el acta de constatación: el estado que figura en ella (de la escala; sin él no se adjunta
 * el acta), nombre y cargo de quien constató según el acta y la fecha de la constatación (no futura y, con `limites`, no
 * anterior al reclamo ni al Acta de TdP: `faltaPorFechaAnterior`). Devuelve los datos y todas las faltas, para juntarlas
 * con las del PDF en un solo 422.
 */
export function validarConstatacion(
  entrada: EntradaDeConstatacion,
  hoy: string,
  limites?: LimitesDeLaConstatacion,
): { datos: DatosDeLaConstatacion | null; errores: ErrorDeCampo[] } {
  const errores: ErrorDeCampo[] = [];
  const estado = entrada.estadoConstatado ?? null;
  if (estado === null || !esEstadoDeBien(estado)) {
    errores.push({
      campo: "estadoConstatado",
      mensaje: `El estado que figura en el acta, uno de: ${ESTADOS_DE_BIEN.join(", ")} (contrato 9.6.7)`,
    });
  }
  const nombre = texto(entrada.constatadaPor?.nombre);
  if (nombre === null || nombre.length > 300) {
    errores.push({
      campo: "constatadaPor/nombre",
      mensaje: "Nombre de quien constató según el acta, hasta 300 caracteres",
    });
  }
  const cargo = texto(entrada.constatadaPor?.cargo);
  if (cargo === null || cargo.length > 300) {
    errores.push({
      campo: "constatadaPor/cargo",
      mensaje: "Cargo en la AC que figura en el acta, hasta 300 caracteres",
    });
  }
  // T1-499 (Ley 25.326): quedan en claro en la auditoría, sin documento, teléfono ni correo.
  errores.push(
    ...faltasDeLaPersona({ nombre, cargo }, { nombre: "constatadaPor/nombre", cargo: "constatadaPor/cargo" }),
  );
  const fecha = entrada.fechaDeConstatacion ?? null;
  if (fecha === null || !fechaValida(fecha) || fecha > hoy) {
    errores.push({
      campo: "fechaDeConstatacion",
      mensaje: "Fecha AAAA-MM-DD de la constatación en el acta, no futura",
    });
  } else if (limites) {
    const falta = faltaPorFechaAnterior(fecha, limites);
    if (falta) errores.push(falta);
  }
  if (errores.length > 0 || estado === null || !esEstadoDeBien(estado) || !nombre || !cargo || !fecha) {
    return { datos: null, errores };
  }
  return {
    datos: { estadoConstatado: estado, constatadaPor: { nombre, cargo }, fechaDeConstatacion: fecha },
    errores,
  };
}

export const APOYOS_DE_LA_CONSTATACION = ["sin_acta", "acta_sin_confirmar", "acta_confirmada"] as const;

export type ApoyoDeLaConstatacion = (typeof APOYOS_DE_LA_CONSTATACION)[number];

/**
 * En qué se apoya la constatación de un reclamo, para la respuesta de la calificación: el acta adjunta con su huella
 * (confirmada o no por otra persona) o «sin acta de constatación». No afirma que la AC constató nada: quién constató lo
 * verifica una persona mirando el PDF. Si el acta está marcada y sigue siendo anterior a la TdP que rige, lo dice, con la
 * fecha de esa TdP (T1-369; `tdpDeLaMarcaVigente`): está para revisión y no da el escudo.
 */
export function apoyoDeLaConstatacion(respaldo: RespaldoDeLaConstatacion | null): {
  apoyo: ApoyoDeLaConstatacion;
  huellaDelActa: string | null;
  detalle: string;
  anteriorALaTdp?: string;
} {
  if (respaldo === null) {
    return {
      apoyo: "sin_acta",
      huellaDelActa: null,
      detalle:
        "Se apoya en: sin acta de constatación; el estado constatado, si vino, no cuenta para el escudo del 9.6.7",
    };
  }
  const { anteriorALaTdp } = respaldo;
  const marca = anteriorALaTdp === undefined ? {} : { anteriorALaTdp };
  const acta = `Se apoya en: acta de constatación adjunta (huella ${respaldo.huellaDelActa})${textoDeLaMarca(respaldo)}`;
  const quien = "; quién constató lo verifica una persona mirando el PDF";
  return respaldo.confirmada
    ? {
        apoyo: "acta_confirmada",
        huellaDelActa: respaldo.huellaDelActa,
        detalle: `${acta}, confirmada${quien}`,
        ...marca,
      }
    : {
        apoyo: "acta_sin_confirmar",
        huellaDelActa: respaldo.huellaDelActa,
        detalle: `${acta}, falta que la confirme una persona distinta de quien la cargó${quien}`,
        ...marca,
      };
}
