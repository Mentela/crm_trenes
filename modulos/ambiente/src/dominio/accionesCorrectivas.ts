// Acciones correctivas de los desvíos del SGAS con verificación de eficacia (REQ-AMB-013; contrato 19.6.3 y 19.6.4).
// Cada acción nace de un desvío con análisis de causa, responsable y fecha de implementación; pasa a «implementada» solo
// con evidencia adjunta y a «cerrada» solo con una verificación de eficacia con fecha, autor y resultado. Una
// verificación «no eficaz» la reabre (la ronda siguiente se implementa con evidencia nueva), y una acción vencida sin
// implementar genera una alerta.
import type { ErrorDeCampo } from "./captura.ts";
import { fechaValida } from "./remediacion.ts";

export const ESTADOS_DE_ACCION = ["abierta", "implementada", "cerrada"] as const;
export type EstadoDeAccion = (typeof ESTADOS_DE_ACCION)[number];

export const RESULTADOS_DE_VERIFICACION = ["eficaz", "no_eficaz"] as const;
export type ResultadoDeVerificacion = (typeof RESULTADOS_DE_VERIFICACION)[number];

/** El estado de un desvío sale de sus acciones: cerrado cuando tiene al menos una y todas están cerradas. */
export const ESTADOS_DE_DESVIO = ["abierto", "cerrado"] as const;
export type EstadoDeDesvio = (typeof ESTADOS_DE_DESVIO)[number];

export const LARGO_MAXIMO_DEL_RESPONSABLE = 200;
export const LARGO_MAXIMO_DE_TEXTO = 4000;

export type DatosDeAccion = {
  /** Contrato 19.6.4: por qué ocurrió el desvío. */
  analisisDeCausa: string;
  /** Qué se hace para corregirlo. */
  descripcion: string;
  /** Persona o área responsable de implementarla. */
  responsable: string;
  /** `AAAA-MM-DD`: el plazo de implementación. */
  fechaImplementacion: string;
};

export type ContextoDeLaAccion = {
  /** Fecha del desvío (`AAAA-MM-DD`): la acción no se implementa antes de que exista. */
  detectadoEl: string;
  /** Fin de la concesión (`AAAA-MM-DD`). */
  finDeConcesion: string;
};

function erroresDeTexto(valor: string, campo: string, largo: number, falta: string, errores: ErrorDeCampo[]) {
  const texto = valor.trim();
  if (texto === "") errores.push({ campo, mensaje: falta });
  else if (texto.length > largo) errores.push({ campo, mensaje: `Hasta ${largo} caracteres` });
}

/** Contrato 19.6.4: sin análisis de causa, responsable y fecha de implementación no hay acción correctiva. */
export function erroresDeAccion(datos: DatosDeAccion, contexto: ContextoDeLaAccion): ErrorDeCampo[] {
  const errores: ErrorDeCampo[] = [];
  erroresDeTexto(
    datos.analisisDeCausa,
    "analisisDeCausa",
    LARGO_MAXIMO_DE_TEXTO,
    "Describí el análisis de causa del desvío",
    errores,
  );
  erroresDeTexto(datos.descripcion, "descripcion", LARGO_MAXIMO_DE_TEXTO, "Describí la acción correctiva", errores);
  erroresDeTexto(
    datos.responsable,
    "responsable",
    LARGO_MAXIMO_DEL_RESPONSABLE,
    "Indicá quién es responsable de implementarla",
    errores,
  );
  if (!fechaValida(datos.fechaImplementacion)) {
    errores.push({ campo: "fechaImplementacion", mensaje: "Fecha de implementación como AAAA-MM-DD" });
  } else if (datos.fechaImplementacion < contexto.detectadoEl) {
    errores.push({ campo: "fechaImplementacion", mensaje: "La fecha de implementación no es anterior al desvío" });
  } else if (datos.fechaImplementacion > contexto.finDeConcesion) {
    errores.push({ campo: "fechaImplementacion", mensaje: "No después del fin de la concesión" });
  }
  return errores;
}

/** Faltas de la fecha de implementación: no anterior al desvío ni futura. Las evidencias, aparte. */
export function erroresDeImplementacion(
  implementadaEl: string,
  contexto: { detectadoEl: string; hoy: string },
): ErrorDeCampo[] {
  if (!fechaValida(implementadaEl)) return [{ campo: "implementadaEl", mensaje: "Fecha como AAAA-MM-DD" }];
  if (implementadaEl < contexto.detectadoEl) {
    return [{ campo: "implementadaEl", mensaje: "La implementación no es anterior al desvío" }];
  }
  if (implementadaEl > contexto.hoy) return [{ campo: "implementadaEl", mensaje: "La implementación no es futura" }];
  return [];
}

export type VerificacionPropuesta = {
  /** `AAAA-MM-DD`. */
  verificadaEl: string;
  resultado: ResultadoDeVerificacion;
  observaciones: string | null;
};

/** Faltas de una verificación de eficacia: fecha no anterior a la implementación ni futura; si no es eficaz, por qué. */
export function erroresDeVerificacion(
  verificacion: VerificacionPropuesta,
  contexto: { implementadaEl: string; hoy: string },
): ErrorDeCampo[] {
  const errores: ErrorDeCampo[] = [];
  if (!fechaValida(verificacion.verificadaEl)) {
    errores.push({ campo: "verificadaEl", mensaje: "Fecha de la verificación como AAAA-MM-DD" });
  } else if (verificacion.verificadaEl < contexto.implementadaEl) {
    errores.push({ campo: "verificadaEl", mensaje: "La verificación no es anterior a la implementación" });
  } else if (verificacion.verificadaEl > contexto.hoy) {
    errores.push({ campo: "verificadaEl", mensaje: "La verificación no puede ser futura" });
  }
  const observaciones = verificacion.observaciones?.trim() ?? "";
  if (verificacion.resultado === "no_eficaz" && observaciones === "") {
    errores.push({ campo: "observaciones", mensaje: "Explicá por qué no fue eficaz" });
  } else if (observaciones.length > LARGO_MAXIMO_DE_TEXTO) {
    errores.push({ campo: "observaciones", mensaje: `Hasta ${LARGO_MAXIMO_DE_TEXTO} caracteres` });
  }
  return errores;
}

/** Contrato 19.6.4: eficaz la cierra; no eficaz la reabre para una nueva implementación. */
export const estadoTrasVerificacion = (resultado: ResultadoDeVerificacion): EstadoDeAccion =>
  resultado === "eficaz" ? "cerrada" : "abierta";

/** Vencida: sin implementar y con la fecha de implementación ya pasada (desde el día siguiente). */
export const accionVencida = (accion: { estado: EstadoDeAccion; fechaImplementacion: string }, hoy: string): boolean =>
  accion.estado === "abierta" && accion.fechaImplementacion < hoy;

/** El desvío se cierra cuando tiene al menos una acción y todas están cerradas. */
export const estadoDelDesvio = (acciones: readonly { estado: EstadoDeAccion }[]): EstadoDeDesvio =>
  acciones.length > 0 && acciones.every((a) => a.estado === "cerrada") ? "cerrado" : "abierto";
