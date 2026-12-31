// Inspecciones y monitoreo ambiental y social (REQ-AMB-009; contrato 19.3.1 y 19.3.2; técnico 17.1.2, 19.2.4 y
// 25.4.1.4.1.1) y los desvíos que abre un resultado «no conforme» (REQ-AMB-013; contrato 19.6.3). Cada inspección se
// ubica por ramal y km, en la traza, una obra o un obrador, con su ámbito (obra, tráfico o mantenimiento), un aspecto del
// catálogo versionado vigente a su fecha, el resultado y las evidencias con huella.
import type { ErrorDeCampo } from "./captura.ts";
import { TIPOS_DE_DOCUMENTO } from "./documentos.ts";
import { faltaDeNumero, KM } from "./numeros.ts";
import { fechaValida } from "./remediacion.ts";

/** Contrato 19.3.1: los aspectos ambientales y sociales de las obras, la gestión del tráfico y el mantenimiento. */
export const AMBITOS_DE_INSPECCION = ["obra", "trafico", "mantenimiento"] as const;
export type AmbitoDeInspeccion = (typeof AMBITOS_DE_INSPECCION)[number];

/** Dónde, además del ramal y el km: la traza, una obra o un obrador (técnico 19.2.4: también en los obradores). */
export const SITIOS_DE_INSPECCION = ["traza", "obra", "obrador"] as const;
export type SitioDeInspeccion = (typeof SITIOS_DE_INSPECCION)[number];

/** Un «no conforme» abre un desvío (contrato 19.6.3). */
export const RESULTADOS_DE_INSPECCION = ["conforme", "no_conforme"] as const;
export type ResultadoDeInspeccion = (typeof RESULTADOS_DE_INSPECCION)[number];

export const LARGO_MAXIMO_DEL_RESPONSABLE = 200;
export const LARGO_MAXIMO_DEL_SITIO = 200;
export const LARGO_MAXIMO_DE_TEXTO = 4000;
/** Tope de evidencias por pedido. */
export const MAXIMO_DE_EVIDENCIAS = 10;
/** Tipos de archivo de una evidencia: fotos o documentos (actas, informes de monitoreo). */
export const TIPOS_DE_EVIDENCIA = TIPOS_DE_DOCUMENTO;

export type UbicacionDeInspeccion = {
  linea: string;
  ramal: string;
  km: number;
  sitio: SitioDeInspeccion;
  /** El nombre de la obra o del obrador; `null` en la traza. */
  sitioNombre: string | null;
};

export type DatosDeInspeccion = UbicacionDeInspeccion & {
  /** `AAAA-MM-DD`. */
  realizadaEl: string;
  responsable: string;
  ambito: AmbitoDeInspeccion;
  aspecto: string;
  resultado: ResultadoDeInspeccion;
  /** Lo que se encontró: obligatorio en un «no conforme», es la descripción del desvío. */
  observaciones: string | null;
  /** El legajo ambiental del contratista inspeccionado (REQ-AMB-014), si lo hay. */
  legajoId: string | null;
};

/** Una evidencia propuesta: su tipo de archivo y, si la trae, su descripción. */
export type EvidenciaPropuesta = { tipo: string; descripcion?: string | null | undefined };

function erroresDeTexto(valor: string, campo: string, largo: number, falta: string, errores: ErrorDeCampo[]) {
  const texto = valor.trim();
  if (texto === "") errores.push({ campo, mensaje: falta });
  else if (texto.length > largo) errores.push({ campo, mensaje: `Hasta ${largo} caracteres` });
}

/** Faltas de las evidencias de una inspección o de una implementación: al menos una, de un tipo permitido. */
export function erroresDeEvidencias(
  evidencias: readonly EvidenciaPropuesta[],
  falta: string,
  errores: ErrorDeCampo[] = [],
): ErrorDeCampo[] {
  if (evidencias.length === 0) errores.push({ campo: "evidencias", mensaje: falta });
  if (evidencias.length > MAXIMO_DE_EVIDENCIAS) {
    errores.push({ campo: "evidencias", mensaje: `Hasta ${MAXIMO_DE_EVIDENCIAS} evidencias` });
  }
  evidencias.forEach((evidencia, i) => {
    if (!(TIPOS_DE_EVIDENCIA as readonly string[]).includes(evidencia.tipo)) {
      errores.push({ campo: `evidencias[${i}].tipo`, mensaje: `Uno de: ${TIPOS_DE_EVIDENCIA.join(", ")}` });
    }
    if ((evidencia.descripcion?.trim().length ?? 0) > LARGO_MAXIMO_DE_TEXTO) {
      errores.push({ campo: `evidencias[${i}].descripcion`, mensaje: `Hasta ${LARGO_MAXIMO_DE_TEXTO} caracteres` });
    }
  });
  return errores;
}

/** Faltas de la ubicación: el km y, en una obra o un obrador, su nombre. */
export function erroresDeUbicacion(datos: UbicacionDeInspeccion, errores: ErrorDeCampo[] = []): ErrorDeCampo[] {
  const faltaDelKm = faltaDeNumero(datos.km, KM);
  if (faltaDelKm) errores.push({ campo: "km", mensaje: faltaDelKm });
  if (datos.sitio !== "traza") {
    erroresDeTexto(
      datos.sitioNombre ?? "",
      "sitioNombre",
      LARGO_MAXIMO_DEL_SITIO,
      datos.sitio === "obra" ? "Indicá la obra" : "Indicá el obrador",
      errores,
    );
  }
  return errores;
}

/** Faltas de lo que se puede editar de una inspección: el responsable y la ubicación. */
export function erroresEditables(
  datos: UbicacionDeInspeccion & { responsable: string },
  errores: ErrorDeCampo[] = [],
): ErrorDeCampo[] {
  erroresDeTexto(
    datos.responsable,
    "responsable",
    LARGO_MAXIMO_DEL_RESPONSABLE,
    "Indicá quién hizo la inspección",
    errores,
  );
  return erroresDeUbicacion(datos, errores);
}

/**
 * Faltas de una inspección (REQ-AMB-009): fecha no futura, responsable, ubicación y, en un «no conforme», lo que se
 * encontró. El aspecto lo valida el catálogo vigente a la fecha, que está en la base.
 */
export function erroresDeInspeccion(
  datos: DatosDeInspeccion,
  contexto: { hoy: string; evidencias: readonly EvidenciaPropuesta[] },
): ErrorDeCampo[] {
  const errores: ErrorDeCampo[] = [];
  if (!fechaValida(datos.realizadaEl)) {
    errores.push({ campo: "realizadaEl", mensaje: "Fecha de la inspección como AAAA-MM-DD" });
  } else if (datos.realizadaEl > contexto.hoy) {
    errores.push({ campo: "realizadaEl", mensaje: "La inspección no puede ser futura" });
  }
  erroresEditables(datos, errores);
  if (datos.resultado === "no_conforme" && (datos.observaciones ?? "").trim() === "") {
    errores.push({ campo: "observaciones", mensaje: "Describí lo que no es conforme: es el desvío que se abre" });
  } else if ((datos.observaciones ?? "").trim().length > LARGO_MAXIMO_DE_TEXTO) {
    errores.push({ campo: "observaciones", mensaje: `Hasta ${LARGO_MAXIMO_DE_TEXTO} caracteres` });
  }
  erroresDeEvidencias(contexto.evidencias, "Al menos una evidencia: la inspección se respalda", errores);
  return errores;
}

/** Contrato 19.6.3: un resultado «no conforme» abre un desvío. */
export const abreDesvio = (resultado: ResultadoDeInspeccion): boolean => resultado === "no_conforme";
