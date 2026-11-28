// Remediación de los pasivos ambientales a cargo del concesionario (REQ-AMB-008; contrato 19.5.2 a 19.5.4; circular 5,
// consulta 68). Los pasivos generados por sus obras o servicios, y los atribuibles a él que no estén en la línea de base,
// son a su exclusivo cargo y se remedian antes del acta de reversión (si no, se ejecuta la garantía de la segunda fase,
// 19.5.4). Cada uno tiene un plan con responsable, acciones y fecha comprometida, y no pasa a «remediado» sin evidencia
// del cierre: fotos con su huella y su captura y, si el plan lo pide, un informe o análisis.
import { ErrorDeDominio } from "@crm/nucleo";
import { type Captura, type ErrorDeCampo, resolverCaptura } from "./captura.ts";
import { TIPOS_DE_DOCUMENTO } from "./documentos.ts";
import { celda } from "./exportacion.ts";
import { type FotoPropuesta, fechaArgentina, MAXIMO_DE_FOTOS, TIPOS_DE_FOTO } from "./lineaDeBase.ts";
import type { Clasificacion } from "./pasivosDetectados.ts";

/** Estados de una remediación. «Remediada» solo se alcanza con el cierre con evidencia. */
export const ESTADOS_DE_REMEDIACION = ["planificada", "en_curso", "remediada"] as const;
export type EstadoDeRemediacion = (typeof ESTADOS_DE_REMEDIACION)[number];

/** Los estados que se eligen a mano: «remediada» es el cierre. */
export const ESTADOS_ABIERTOS = ["planificada", "en_curso"] as const;
export type EstadoAbierto = (typeof ESTADOS_ABIERTOS)[number];

/** Documentos que respaldan el cierre además de las fotos: un informe o un análisis (de suelo, agua, etc.). */
export const CLASES_DE_DOCUMENTO_DE_CIERRE = ["informe", "analisis"] as const;
export type ClaseDeDocumentoDeCierre = (typeof CLASES_DE_DOCUMENTO_DE_CIERRE)[number];

/**
 * Contrato 19.5.2 y 19.5.3: el pasivo generado por las obras o servicios del concesionario es siempre suyo. El
 * preexistente no conocido pasa a serlo si no se informa a la AC en 20 días hábiles (19.5.1; consulta 68): la
 * comunicación con constancia lo marca «eximición en riesgo» (`comunicaciones.ts`), pero que la eximición se pierda lo
 * decide una persona; hasta esa decisión no se suma acá.
 */
export const CLASIFICACIONES_A_CARGO: readonly Clasificacion[] = ["generado_por_obras_o_servicios"];

export const aCargoDelConcesionario = (clasificacion: string | null): boolean =>
  clasificacion !== null && (CLASIFICACIONES_A_CARGO as readonly string[]).includes(clasificacion);

export const LARGO_MAXIMO_DEL_RESPONSABLE = 200;
export const LARGO_MAXIMO_DE_TEXTO = 4000;
/** Tope de documentos de cierre por pedido. */
export const MAXIMO_DE_DOCUMENTOS = 5;

/** Margen para el reloj del dispositivo que tomó la foto: un poco adelantado no la vuelve futura. */
const MARGEN_DEL_DISPOSITIVO_MS = 5 * 60 * 1000;

const FECHA = /^\d{4}-\d{2}-\d{2}$/;

export function fechaValida(texto: string): boolean {
  if (!FECHA.test(texto)) return false;
  const instante = new Date(`${texto}T00:00:00Z`);
  return !Number.isNaN(instante.getTime()) && instante.toISOString().slice(0, 10) === texto;
}

export type DatosDePlan = {
  /** Quién responde por la remediación (persona o área). */
  responsable: string;
  /** Qué se va a hacer para remediar. */
  acciones: string;
  /** `AAAA-MM-DD`: el último día comprometido para remediar. */
  fechaComprometida: string;
  /** Si el cierre exige además un informe o análisis (por ejemplo, de suelo o agua). */
  requiereInforme: boolean;
};

export type ContextoDelPlan = {
  /** Fecha argentina de la detección del pasivo (`AAAA-MM-DD`). */
  detectadoEl: string;
  /** Fin de la concesión (`AAAA-MM-DD`): la reversión, antes de la cual se remedia (contrato 19.5.4). */
  finDeConcesion: string;
};

function erroresDeTexto(valor: string, campo: string, largo: number, falta: string, errores: ErrorDeCampo[]) {
  const texto = valor.trim();
  if (texto === "") errores.push({ campo, mensaje: falta });
  else if (texto.length > largo) errores.push({ campo, mensaje: `Hasta ${largo} caracteres` });
}

/** Faltas de un plan de remediación: para el alta y para cada edición. */
export function erroresDePlan(datos: DatosDePlan, contexto: ContextoDelPlan): ErrorDeCampo[] {
  const errores: ErrorDeCampo[] = [];
  erroresDeTexto(
    datos.responsable,
    "responsable",
    LARGO_MAXIMO_DEL_RESPONSABLE,
    "Indicá quién es responsable de la remediación",
    errores,
  );
  erroresDeTexto(datos.acciones, "acciones", LARGO_MAXIMO_DE_TEXTO, "Describí las acciones del plan", errores);
  if (!fechaValida(datos.fechaComprometida)) {
    errores.push({ campo: "fechaComprometida", mensaje: "Fecha comprometida como AAAA-MM-DD" });
  } else if (datos.fechaComprometida < contexto.detectadoEl) {
    errores.push({ campo: "fechaComprometida", mensaje: "La fecha comprometida no es anterior a la detección" });
  } else if (datos.fechaComprometida > contexto.finDeConcesion) {
    // Contrato 19.5.4: se remedia antes del acta de reversión, al terminar la concesión.
    errores.push({
      campo: "fechaComprometida",
      mensaje: "Se remedia antes de la reversión: no después del fin de la concesión",
    });
  }
  return errores;
}

/** Un documento de cierre propuesto: su clase y su tipo de archivo. */
export type DocumentoDeCierrePropuesto = { clase: string; tipo: string };

export type CierrePropuesto = {
  /** `AAAA-MM-DD`: cuándo quedó remediado. */
  remediadoEl: string;
  fotos: readonly FotoPropuesta[];
  documentos: readonly DocumentoDeCierrePropuesto[];
};

export type ContextoDelCierre = {
  detectadoEn: Date;
  ahora: Date;
  requiereInforme: boolean;
};

/**
 * Faltas del cierre de una remediación (REQ-AMB-008) y la captura de cada foto. Sin al menos una foto con fecha y
 * posición de captura posterior a la detección, no pasa a «remediado»; si el plan pide informe o análisis, tampoco
 * sin uno.
 */
export function erroresDeCierre(
  cierre: CierrePropuesto,
  contexto: ContextoDelCierre,
): { capturas: Captura[]; errores: ErrorDeCampo[] } {
  const errores: ErrorDeCampo[] = [];
  const detectadoEl = fechaArgentina(contexto.detectadoEn);
  const hoy = fechaArgentina(contexto.ahora);
  if (!fechaValida(cierre.remediadoEl)) {
    errores.push({ campo: "remediadoEl", mensaje: "Fecha de la remediación como AAAA-MM-DD" });
  } else if (cierre.remediadoEl < detectadoEl) {
    errores.push({ campo: "remediadoEl", mensaje: "La remediación no es anterior a la detección" });
  } else if (cierre.remediadoEl > hoy) {
    errores.push({ campo: "remediadoEl", mensaje: "La remediación no puede ser futura" });
  }

  if (cierre.fotos.length === 0) {
    errores.push({ campo: "fotos", mensaje: "Al menos una foto: sin evidencia no pasa a «remediado»" });
  }
  if (cierre.fotos.length > MAXIMO_DE_FOTOS)
    errores.push({ campo: "fotos", mensaje: `Hasta ${MAXIMO_DE_FOTOS} fotos` });
  const capturas: Captura[] = [];
  cierre.fotos.forEach((foto, i) => {
    if (!(TIPOS_DE_FOTO as readonly string[]).includes(foto.tipo)) {
      errores.push({ campo: `fotos[${i}].tipo`, mensaje: "Foto JPEG o PNG" });
    }
    const resultado = resolverCaptura(foto.exif, foto.dispositivo, `fotos[${i}]`);
    errores.push(...resultado.errores);
    if (!resultado.captura) return;
    const tomada = resultado.captura.tomadaEn.getTime();
    if (tomada < contexto.detectadoEn.getTime()) {
      errores.push({ campo: `fotos[${i}].tomadaEn`, mensaje: "Tomada antes de la detección: no prueba el cierre" });
    } else if (tomada > contexto.ahora.getTime() + MARGEN_DEL_DISPOSITIVO_MS) {
      errores.push({ campo: `fotos[${i}].tomadaEn`, mensaje: "La fecha de captura no puede ser futura" });
    }
    capturas.push(resultado.captura);
  });

  if (cierre.documentos.length > MAXIMO_DE_DOCUMENTOS) {
    errores.push({ campo: "documentos", mensaje: `Hasta ${MAXIMO_DE_DOCUMENTOS} documentos` });
  }
  cierre.documentos.forEach((documento, i) => {
    if (!(CLASES_DE_DOCUMENTO_DE_CIERRE as readonly string[]).includes(documento.clase)) {
      errores.push({ campo: `documentos[${i}].clase`, mensaje: `Una de: ${CLASES_DE_DOCUMENTO_DE_CIERRE.join(", ")}` });
    }
    if (!(TIPOS_DE_DOCUMENTO as readonly string[]).includes(documento.tipo)) {
      errores.push({ campo: `documentos[${i}].tipo`, mensaje: `Uno de: ${TIPOS_DE_DOCUMENTO.join(", ")}` });
    }
  });
  if (contexto.requiereInforme && cierre.documentos.length === 0) {
    errores.push({ campo: "documentos", mensaje: "El plan pide un informe o análisis para cerrar" });
  }
  return { capturas, errores };
}

/** Contrato 19.5.4: una fecha comprometida pasada sin remediar está vencida desde el día siguiente. */
export const remediacionVencida = (
  remediacion: { estado: EstadoDeRemediacion; fechaComprometida: string },
  hoy: string,
): boolean => remediacion.estado !== "remediada" && remediacion.fechaComprometida < hoy;

/** Lanza el 422 con todas las faltas juntas. */
export function exigirRemediacionValida(errores: readonly ErrorDeCampo[]): void {
  if (errores.length === 0) return;
  throw new ErrorDeDominio({
    codigo: "remediacion-invalida",
    titulo: "La remediación no es válida",
    estado: 422,
    detalle: errores.map((e) => `${e.campo}: ${e.mensaje}`).join("; "),
    errores: [...errores],
  });
}

/** Un renglón del listado de pasivos abiertos a cargo del concesionario a una fecha de corte. */
export type PasivoAbiertoEnListado = {
  pasivoDetectadoId: string;
  linea: string;
  ramal: string;
  kmInicio: number;
  kmFin: number;
  tipo: string;
  descripcion: string;
  detectadoEn: string;
  remediacion: {
    id: string;
    responsable: string;
    fechaComprometida: string;
    vencidaAlCorte: boolean;
    estadoActual: string;
  } | null;
};

export const COLUMNAS_DE_PASIVOS_ABIERTOS = [
  "corte",
  "pasivo_detectado_id",
  "linea",
  "ramal",
  "km_inicio",
  "km_fin",
  "tipo",
  "descripcion",
  "detectado_en",
  "remediacion_id",
  "responsable",
  "fecha_comprometida",
  "vencida_al_corte",
  "estado_actual",
] as const;

/** CSV (RFC 4180, CRLF) del listado de pasivos abiertos por línea con fecha de corte: una fila por pasivo. */
export function pasivosAbiertosEnCsv(corte: string, pasivos: readonly PasivoAbiertoEnListado[]): string {
  const filas = pasivos.map((p) => [
    corte,
    p.pasivoDetectadoId,
    p.linea,
    p.ramal,
    p.kmInicio,
    p.kmFin,
    p.tipo,
    p.descripcion,
    p.detectadoEn,
    p.remediacion?.id ?? null,
    p.remediacion?.responsable ?? null,
    p.remediacion?.fechaComprometida ?? null,
    p.remediacion ? (p.remediacion.vencidaAlCorte ? "si" : "no") : null,
    p.remediacion?.estadoActual ?? "sin_plan",
  ]);
  return [[...COLUMNAS_DE_PASIVOS_ABIERTOS], ...filas]
    .map((fila) => fila.map(celda).join(","))
    .join("\r\n")
    .concat("\r\n");
}
