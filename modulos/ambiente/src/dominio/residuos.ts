// Retiros de residuos y materiales hasta su disposición final (REQ-AMB-011; técnico 21.4.1 y 21.4.2, 25.2.10.17,
// 25.3.14 y 25.3.26.1; anexo IV 5.5: 5.000 UP por infracción y 1.000 UP por día sin subsanar). Cada retiro registra el
// tipo de residuo (catálogo con marca de peligroso), la cantidad y su unidad, el origen (obra, ramal y km), el
// transportista y el destino de disposición final. El pliego no cita la ley de residuos peligrosos: que el certificado
// de disposición final sea lo que cierra un retiro peligroso es lectura propia («Interpretación: validar con el asesor»).
import type { ErrorDeCampo } from "./captura.ts";
import { fechaValida, TIPOS_DE_DOCUMENTO } from "./documentos.ts";

/** Unidades de la cantidad retirada: kilos, toneladas, metros cúbicos, litros o unidades (postes, durmientes). */
export const UNIDADES_DE_RESIDUO = ["kg", "t", "m3", "l", "unidad"] as const;
export type UnidadDeResiduo = (typeof UNIDADES_DE_RESIDUO)[number];

/** Un retiro está abierto hasta que se registra su disposición final. */
export const ESTADOS_DE_RETIRO = ["abierto", "cerrado"] as const;
export type EstadoDeRetiro = (typeof ESTADOS_DE_RETIRO)[number];

/** Dimensiones de los totales: por tipo, por origen (línea, ramal y obra) y por período. */
export const DIMENSIONES_DE_TOTALES = ["tipo", "origen", "periodo"] as const;
export type DimensionDeTotales = (typeof DIMENSIONES_DE_TOTALES)[number];

export const PERIODOS_DE_TOTALES = ["mes", "anio"] as const;
export type PeriodoDeTotales = (typeof PERIODOS_DE_TOTALES)[number];

export const LARGO_MAXIMO_DE_NOMBRE = 200;
export const LARGO_MAXIMO_DEL_MANIFIESTO = 100;
/** Tope de la cantidad de un retiro: entra en `numeric(14, 3)`. */
export const CANTIDAD_MAXIMA = 99_999_999_999;

export type DatosDeRetiro = {
  linea: string;
  ramal: string;
  km: number;
  /** La obra o la actividad que generó el residuo. */
  obra: string;
  /** Código del catálogo de tipos de residuo. */
  tipo: string;
  cantidad: number;
  unidad: UnidadDeResiduo;
  /** `AAAA-MM-DD`: el día del retiro, no futuro. */
  retiradoEl: string;
  transportista: string;
  /** Destino de disposición final: el operador o la planta que recibe el residuo. */
  destino: string;
  /** Número del manifiesto o remito de transporte, si lo hay. */
  manifiesto: string | null;
};

const incluido = <T extends string>(lista: readonly T[], valor: string): valor is T =>
  (lista as readonly string[]).includes(valor);

function erroresDeTexto(valor: string, campo: string, largo: number, falta: string, errores: ErrorDeCampo[]) {
  const texto = valor.trim();
  if (texto === "") errores.push({ campo, mensaje: falta });
  else if (texto.length > largo) errores.push({ campo, mensaje: `Hasta ${largo} caracteres` });
}

const conHastaTresDecimales = (n: number) => Math.abs(Math.round(n * 1000) - n * 1000) < 1e-6;

/** Faltas de un retiro (REQ-AMB-011). El tipo lo valida el catálogo, que está en la base. */
export function erroresDeRetiro(datos: DatosDeRetiro, contexto: { hoy: string }): ErrorDeCampo[] {
  const errores: ErrorDeCampo[] = [];
  if (!fechaValida(datos.retiradoEl))
    errores.push({ campo: "retiradoEl", mensaje: "Fecha del retiro como AAAA-MM-DD" });
  else if (datos.retiradoEl > contexto.hoy)
    errores.push({ campo: "retiradoEl", mensaje: "El retiro no puede ser futuro" });
  if (!Number.isFinite(datos.km) || datos.km < 0) errores.push({ campo: "km", mensaje: "Km mayor o igual a 0" });
  erroresDeTexto(datos.obra, "obra", LARGO_MAXIMO_DE_NOMBRE, "Indicá la obra o actividad de origen", errores);
  if (
    !Number.isFinite(datos.cantidad) ||
    datos.cantidad <= 0 ||
    datos.cantidad > CANTIDAD_MAXIMA ||
    !conHastaTresDecimales(datos.cantidad)
  ) {
    errores.push({ campo: "cantidad", mensaje: "Cantidad mayor que 0, con hasta tres decimales" });
  }
  if (!incluido(UNIDADES_DE_RESIDUO, datos.unidad)) {
    errores.push({ campo: "unidad", mensaje: `Una de: ${UNIDADES_DE_RESIDUO.join(", ")}` });
  }
  erroresDeTexto(datos.transportista, "transportista", LARGO_MAXIMO_DE_NOMBRE, "Indicá el transportista", errores);
  erroresDeTexto(datos.destino, "destino", LARGO_MAXIMO_DE_NOMBRE, "Indicá el destino de disposición final", errores);
  if ((datos.manifiesto ?? "").trim().length > LARGO_MAXIMO_DEL_MANIFIESTO) {
    errores.push({ campo: "manifiesto", mensaje: `Hasta ${LARGO_MAXIMO_DEL_MANIFIESTO} caracteres` });
  }
  return errores;
}

export type CierreDeRetiroPropuesto = {
  /** `AAAA-MM-DD`: el día de la disposición final. */
  dispuestoEl: string;
  /** El certificado de disposición final, si se adjunta (su tipo de archivo). */
  certificado: { tipo: string } | null;
};

/**
 * Técnico 21.4.2 y 25.3.14: un retiro de residuo peligroso no se cierra sin el certificado de disposición final con
 * huella. La disposición no es anterior al retiro ni futura.
 */
export function erroresDeCierreDeRetiro(
  cierre: CierreDeRetiroPropuesto,
  contexto: { peligroso: boolean; retiradoEl: string; hoy: string },
): ErrorDeCampo[] {
  const errores: ErrorDeCampo[] = [];
  if (!fechaValida(cierre.dispuestoEl)) {
    errores.push({ campo: "dispuestoEl", mensaje: "Fecha de la disposición final como AAAA-MM-DD" });
  } else if (cierre.dispuestoEl < contexto.retiradoEl) {
    errores.push({ campo: "dispuestoEl", mensaje: "La disposición final no puede ser anterior al retiro" });
  } else if (cierre.dispuestoEl > contexto.hoy) {
    errores.push({ campo: "dispuestoEl", mensaje: "La disposición final no puede ser futura" });
  }
  if (cierre.certificado === null) {
    if (!retiroCerrable({ peligroso: contexto.peligroso, conCertificado: false })) {
      errores.push({
        campo: "certificado",
        mensaje: "Un residuo peligroso no se cierra sin el certificado de disposición final",
      });
    }
  } else if (!incluido(TIPOS_DE_DOCUMENTO, cierre.certificado.tipo)) {
    errores.push({ campo: "certificado.tipo", mensaje: `Uno de: ${TIPOS_DE_DOCUMENTO.join(", ")}` });
  }
  return errores;
}

/** Técnico 21.4.2: el peligroso solo se cierra con certificado; el resto, con o sin él. */
export const retiroCerrable = (retiro: { peligroso: boolean; conCertificado: boolean }): boolean =>
  !retiro.peligroso || retiro.conCertificado;

/** El período de los totales al que pertenece un retiro: `AAAA-MM` o `AAAA`. */
export const periodoDe = (fecha: string, periodo: PeriodoDeTotales): string =>
  periodo === "mes" ? fecha.slice(0, 7) : fecha.slice(0, 4);
