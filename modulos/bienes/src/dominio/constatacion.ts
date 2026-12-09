// Reglas puras de la constatación de la AC en el reclamo (REQ-BIE-007; contrato 9.6.7; anexo IV 5, regla general; ADR
// 0017, opción A + D; T1-175).
//
// El escudo del 9.6.7 (`no_sancionable`) no queda en manos de quien se beneficia de él: pide el acta (o el acuse) de
// constatación de la AC adjunta como evidencia, con la huella SHA-256 de su PDF, y la confirmación de una persona
// distinta de quien la cargó (revisión de la PR #200, `plan/decisiones.md`). El estado constatado que cuenta es el que
// figura en el acta y se carga con ella. Lo que el sistema registra es la «constancia de quién constató según el acta»
// (nombre y cargo en la AC y la fecha de la constatación): que el PDF diga eso lo verifica una persona mirándolo.
import { type ErrorDeCampo, ESTADOS_DE_BIEN, type EstadoDeBien, esEstadoDeBien, fechaValida } from "./bienes.ts";
import { type RespaldoDeLaConstatacion, texto } from "./lineaDeBase.ts";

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
 * Valida lo que se carga con el acta de constatación: el estado que figura en ella (de la escala; sin él no se adjunta
 * el acta), nombre y cargo de quien constató según el acta y la fecha de la constatación (no futura). Devuelve los datos
 * y todas las faltas, para juntarlas con las del PDF en un solo 422.
 */
export function validarConstatacion(
  entrada: EntradaDeConstatacion,
  hoy: string,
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
  const fecha = entrada.fechaDeConstatacion ?? null;
  if (fecha === null || !fechaValida(fecha) || fecha > hoy) {
    errores.push({
      campo: "fechaDeConstatacion",
      mensaje: "Fecha AAAA-MM-DD de la constatación en el acta, no futura",
    });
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
 * verifica una persona mirando el PDF.
 */
export function apoyoDeLaConstatacion(respaldo: RespaldoDeLaConstatacion | null): {
  apoyo: ApoyoDeLaConstatacion;
  huellaDelActa: string | null;
  detalle: string;
} {
  if (respaldo === null) {
    return {
      apoyo: "sin_acta",
      huellaDelActa: null,
      detalle:
        "Se apoya en: sin acta de constatación; el estado constatado, si vino, no cuenta para el escudo del 9.6.7",
    };
  }
  const acta = `Se apoya en: acta de constatación adjunta (huella ${respaldo.huellaDelActa})`;
  const quien = "; quién constató lo verifica una persona mirando el PDF";
  return respaldo.confirmada
    ? { apoyo: "acta_confirmada", huellaDelActa: respaldo.huellaDelActa, detalle: `${acta}, confirmada${quien}` }
    : {
        apoyo: "acta_sin_confirmar",
        huellaDelActa: respaldo.huellaDelActa,
        detalle: `${acta}, falta que la confirme una persona distinta de quien la cargó${quien}`,
      };
}
