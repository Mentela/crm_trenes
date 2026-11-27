// Documentos ambientales con vigencia y vencimiento: versiones del SGAS (REQ-AMB-004; contrato 19.1.1, 19.1.2 y
// 19.6.1), licencias y permisos ambientales (REQ-AMB-005; contrato 19.1.2, 19.3.2 y 11.4) y legajos ambientales de
// contratistas, proveedores y explotadores (REQ-AMB-014; contrato 19.6.6, 21.4 y 10.3). Reglas puras: el caso de uso
// las aplica con la fecha argentina de hoy.
import { ErrorDeDominio } from "@crm/nucleo";
import type { ErrorDeCampo } from "./captura.ts";

/** Días antes del vencimiento en que un documento empieza a avisar si no se configura otra cosa. */
export const AVISO_DE_VENCIMIENTO_POR_DEFECTO_DIAS = 30;
/** Tope de la anticipación configurable: un año. */
export const AVISO_MAXIMO_DIAS = 365;

/** Tipos de archivo del documento de respaldo (los que el almacén reconoce por su firma). */
export const TIPOS_DE_DOCUMENTO = ["application/pdf", "image/jpeg", "image/png"] as const;

/** Contrato 19.1.2 y 19.3.2: licencias y permisos para obras, instalaciones, y la operación de una línea o un ramal. */
export const ALCANCES_DE_LICENCIA = ["obra", "instalacion", "linea", "ramal"] as const;
export type AlcanceDeLicencia = (typeof ALCANCES_DE_LICENCIA)[number];

/** Contrato 19.6.6 y 21.4: contratistas, subcontratistas, proveedores y terceros explotadores de inmuebles. */
export const TIPOS_DE_TERCERO = ["contratista", "subcontratista", "proveedor", "explotador"] as const;
export type TipoDeTercero = (typeof TIPOS_DE_TERCERO)[number];

/** Contrato 21.4 y 10.3: lo que cada tercero tiene que tener vigente para estar habilitado ambientalmente. */
export const TIPOS_DE_DOCUMENTO_DE_LEGAJO = ["permiso", "seguro", "plan_de_gestion_ambiental"] as const;
export type TipoDeDocumentoDeLegajo = (typeof TIPOS_DE_DOCUMENTO_DE_LEGAJO)[number];

/** REQ-AMB-014: a qué se asigna un tercero. */
export const DESTINOS_DE_ASIGNACION = ["obra", "actividad", "inmueble"] as const;
export type DestinoDeAsignacion = (typeof DESTINOS_DE_ASIGNACION)[number];

export type Vigencia = "vigente" | "por_vencer" | "vencido";
export type SituacionDelObjeto = "con_permiso_vigente" | "sin_permiso_vigente";

const CODIGO = /^[a-z0-9][a-z0-9-]*$/;
const FECHA = /^\d{4}-\d{2}-\d{2}$/;
const LARGO_DE_TEXTO = 200;
const LARGO_DE_DESCRIPCION = 500;
const MAXIMO_DE_NORMAS = 30;

const incluido = <T extends string>(lista: readonly T[], valor: string): valor is T =>
  (lista as readonly string[]).includes(valor);

/** Fecha `AAAA-MM-DD` que existe en el calendario (ni mes 13 ni 30 de febrero). */
export function fechaValida(texto: string): boolean {
  if (!FECHA.test(texto)) return false;
  const instante = Date.parse(`${texto}T00:00:00Z`);
  return !Number.isNaN(instante) && new Date(instante).toISOString().slice(0, 10) === texto;
}

/** Suma días de calendario a una fecha `AAAA-MM-DD`. */
export function sumarDias(fecha: string, dias: number): string {
  const d = new Date(`${fecha}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + dias);
  return d.toISOString().slice(0, 10);
}

const textoValido = (texto: string, largo = LARGO_DE_TEXTO) => {
  const limpio = texto.trim();
  return limpio !== "" && limpio.length <= largo;
};

const avisoValido = (dias: number) => Number.isInteger(dias) && dias >= 0 && dias <= AVISO_MAXIMO_DIAS;

/**
 * Vigencia de un documento a una fecha: rige hasta el final del día del vencimiento; desde `avisoDiasAntes` días antes
 * está «por vencer» (el aviso con anticipación configurable de REQ-AMB-005 y REQ-AMB-014).
 */
export function vigencia(documento: { venceEl: string; avisoDiasAntes?: number }, hoy: string): Vigencia {
  if (hoy > documento.venceEl) return "vencido";
  const avisoDesde = sumarDias(documento.venceEl, -(documento.avisoDiasAntes ?? AVISO_DE_VENCIMIENTO_POR_DEFECTO_DIAS));
  return hoy >= avisoDesde ? "por_vencer" : "vigente";
}

/** Lanza el 422 con todas las faltas juntas. */
export function exigirSinFaltas(errores: readonly ErrorDeCampo[], codigo: string, titulo: string): void {
  if (errores.length === 0) return;
  throw new ErrorDeDominio({
    codigo,
    titulo,
    estado: 422,
    detalle: errores.map((e) => `${e.campo}: ${e.mensaje}`).join("; "),
    errores: [...errores],
  });
}

// SGAS (REQ-AMB-004).

export type DatosDeVersionDelSgas = {
  /** `AAAA-MM-DD`: desde cuándo rige la versión. */
  vigenteDesde: string;
  /** Quién responde por esta versión del SGAS. */
  responsable: string;
  /** Contrato 19.1.1 y 1.1.1.151: Ley 25.675, normas de desempeño de la IFC, del Banco Mundial y del BID. */
  normasDeReferencia: readonly string[];
};

/**
 * Faltas de una versión del SGAS: fecha válida que no sea anterior a la de la versión vigente (una versión nueva no
 * reescribe lo que regía antes), responsable y al menos una norma de referencia, sin repetir.
 */
export function erroresDeVersionDelSgas(
  datos: DatosDeVersionDelSgas,
  contexto: { ultimaVigenteDesde: string | null },
): ErrorDeCampo[] {
  const errores: ErrorDeCampo[] = [];
  if (!fechaValida(datos.vigenteDesde)) {
    errores.push({ campo: "vigenteDesde", mensaje: "Fecha de la versión como AAAA-MM-DD" });
  } else if (contexto.ultimaVigenteDesde && datos.vigenteDesde < contexto.ultimaVigenteDesde) {
    errores.push({
      campo: "vigenteDesde",
      mensaje: `No puede regir antes que la versión anterior (${contexto.ultimaVigenteDesde})`,
    });
  }
  if (!textoValido(datos.responsable)) {
    errores.push({ campo: "responsable", mensaje: `Responsable de la versión, hasta ${LARGO_DE_TEXTO} caracteres` });
  }
  if (datos.normasDeReferencia.length === 0 || datos.normasDeReferencia.length > MAXIMO_DE_NORMAS) {
    errores.push({
      campo: "normasDeReferencia",
      mensaje: `Entre 1 y ${MAXIMO_DE_NORMAS} normas (Ley 25.675, normas de desempeño de la IFC…)`,
    });
  }
  const vistas = new Set<string>();
  datos.normasDeReferencia.forEach((norma, i) => {
    const clave = norma.trim().toLocaleLowerCase("es");
    if (!textoValido(norma)) {
      errores.push({ campo: `normasDeReferencia[${i}]`, mensaje: `Norma, hasta ${LARGO_DE_TEXTO} caracteres` });
    } else if (vistas.has(clave)) {
      errores.push({ campo: `normasDeReferencia[${i}]`, mensaje: "Norma repetida" });
    }
    vistas.add(clave);
  });
  return errores;
}

/**
 * La versión que regía en una fecha: la última (por fecha y, a igual fecha, por número) vigente desde esa fecha o
 * antes. Antes de la primera, ninguna.
 */
export function versionVigenteEn<T extends { numero: number; vigenteDesde: string }>(
  versiones: readonly T[],
  fecha: string,
): T | null {
  let vigente: T | null = null;
  for (const v of versiones) {
    if (v.vigenteDesde > fecha) continue;
    if (
      !vigente ||
      v.vigenteDesde > vigente.vigenteDesde ||
      (v.vigenteDesde === vigente.vigenteDesde && v.numero > vigente.numero)
    ) {
      vigente = v;
    }
  }
  return vigente;
}

// Licencias y permisos (REQ-AMB-005).

export type AlcanceDeLaLicencia = {
  tipo: string;
  linea: string;
  /** Obligatorio salvo en el alcance de toda una línea. */
  ramal: string | null;
  /** La obra, instalación o actividad que cubre. */
  objeto: string;
};

export type DatosDeLicencia = {
  autoridad: string;
  numero: string;
  alcance: AlcanceDeLaLicencia;
  emitidaEl: string;
  venceEl: string;
  avisoDiasAntes: number;
};

export function erroresDeLicencia(datos: DatosDeLicencia): ErrorDeCampo[] {
  const errores: ErrorDeCampo[] = [];
  if (!textoValido(datos.autoridad)) {
    errores.push({ campo: "autoridad", mensaje: `Autoridad emisora, hasta ${LARGO_DE_TEXTO} caracteres` });
  }
  if (!textoValido(datos.numero, 100)) errores.push({ campo: "numero", mensaje: "Número, hasta 100 caracteres" });
  const { alcance } = datos;
  if (!incluido(ALCANCES_DE_LICENCIA, alcance.tipo)) {
    errores.push({ campo: "alcance.tipo", mensaje: `Uno de: ${ALCANCES_DE_LICENCIA.join(", ")}` });
  }
  if (!CODIGO.test(alcance.linea)) errores.push({ campo: "alcance.linea", mensaje: "Código de línea de la red" });
  if (alcance.tipo === "linea") {
    if (alcance.ramal !== null) {
      errores.push({ campo: "alcance.ramal", mensaje: "El alcance de toda una línea no lleva ramal" });
    }
  } else if (alcance.ramal === null || !CODIGO.test(alcance.ramal)) {
    errores.push({ campo: "alcance.ramal", mensaje: "Código de ramal de la red" });
  }
  if (!textoValido(alcance.objeto)) {
    errores.push({
      campo: "alcance.objeto",
      mensaje: `Obra, instalación o actividad que cubre, hasta ${LARGO_DE_TEXTO} caracteres`,
    });
  }
  const emision = fechaValida(datos.emitidaEl);
  if (!emision) errores.push({ campo: "emitidaEl", mensaje: "Fecha de emisión como AAAA-MM-DD" });
  if (!fechaValida(datos.venceEl)) {
    errores.push({ campo: "venceEl", mensaje: "Fecha de vencimiento como AAAA-MM-DD" });
  } else if (emision && datos.venceEl <= datos.emitidaEl) {
    errores.push({ campo: "venceEl", mensaje: "El vencimiento es posterior a la emisión" });
  }
  if (!avisoValido(datos.avisoDiasAntes)) {
    errores.push({ campo: "avisoDiasAntes", mensaje: `Días enteros entre 0 y ${AVISO_MAXIMO_DIAS}` });
  }
  return errores;
}

/**
 * Clave de la obra, instalación o actividad que cubre una licencia, para reconocer sus renovaciones: el objeto sin
 * espacios de más ni diferencias de mayúsculas.
 */
export const claveDelObjeto = (objeto: string): string => objeto.trim().replace(/\s+/g, " ").toLocaleLowerCase("es");

/**
 * REQ-AMB-005: una obra o actividad está «sin permiso vigente» si ninguna de sus licencias rige hoy (todas vencidas, o
 * ninguna). Una renovación es otra licencia sobre el mismo objeto.
 */
export const situacionDelObjeto = (vencimientos: readonly string[], hoy: string): SituacionDelObjeto =>
  vencimientos.some((venceEl) => venceEl >= hoy) ? "con_permiso_vigente" : "sin_permiso_vigente";

// Legajos ambientales (REQ-AMB-014).

export type DatosDeLegajo = {
  razonSocial: string;
  cuit: string;
  tipo: string;
  /** Dónde actúa, si se acota a una línea o a un ramal. */
  linea: string | null;
  ramal: string | null;
};

export const normalizarCuit = (cuit: string) => cuit.trim().replace(/-/g, "");

const PESOS_DEL_CUIT = [5, 4, 3, 2, 7, 6, 5, 4, 3, 2];

/** CUIT de 11 dígitos (con o sin guiones) con su dígito verificador (módulo 11). */
export function cuitValido(cuit: string): boolean {
  const limpio = cuit.trim();
  if (!/^\d{2}-?\d{8}-?\d$/.test(limpio)) return false;
  const digitos = [...normalizarCuit(limpio)].map(Number);
  const suma = PESOS_DEL_CUIT.reduce((total, peso, i) => total + peso * (digitos[i] as number), 0);
  const resto = suma % 11;
  if (resto === 1) return false;
  return (resto === 0 ? 0 : 11 - resto) === digitos[10];
}

export function erroresDeLegajo(datos: DatosDeLegajo): ErrorDeCampo[] {
  const errores: ErrorDeCampo[] = [];
  if (!textoValido(datos.razonSocial)) {
    errores.push({ campo: "razonSocial", mensaje: `Razón social, hasta ${LARGO_DE_TEXTO} caracteres` });
  }
  if (!cuitValido(datos.cuit)) errores.push({ campo: "cuit", mensaje: "CUIT de 11 dígitos con verificador válido" });
  if (!incluido(TIPOS_DE_TERCERO, datos.tipo)) {
    errores.push({ campo: "tipo", mensaje: `Uno de: ${TIPOS_DE_TERCERO.join(", ")}` });
  }
  if (datos.linea !== null && !CODIGO.test(datos.linea)) {
    errores.push({ campo: "linea", mensaje: "Código de línea de la red" });
  }
  if (datos.ramal !== null && (datos.linea === null || !CODIGO.test(datos.ramal))) {
    errores.push({ campo: "ramal", mensaje: "Código de ramal de la red, con su línea" });
  }
  return errores;
}

export type DatosDeDocumentoDeLegajo = {
  tipo: string;
  /** Qué es: número de póliza, de permiso o versión del plan. */
  descripcion: string;
  emitidoEl: string | null;
  venceEl: string;
  avisoDiasAntes: number;
};

export function erroresDeDocumentoDeLegajo(datos: DatosDeDocumentoDeLegajo): ErrorDeCampo[] {
  const errores: ErrorDeCampo[] = [];
  if (!incluido(TIPOS_DE_DOCUMENTO_DE_LEGAJO, datos.tipo)) {
    errores.push({ campo: "tipo", mensaje: `Uno de: ${TIPOS_DE_DOCUMENTO_DE_LEGAJO.join(", ")}` });
  }
  if (!textoValido(datos.descripcion, LARGO_DE_DESCRIPCION)) {
    errores.push({ campo: "descripcion", mensaje: `Qué documento es, hasta ${LARGO_DE_DESCRIPCION} caracteres` });
  }
  const emision = datos.emitidoEl !== null && fechaValida(datos.emitidoEl);
  if (datos.emitidoEl !== null && !emision) {
    errores.push({ campo: "emitidoEl", mensaje: "Fecha de emisión como AAAA-MM-DD" });
  }
  if (!fechaValida(datos.venceEl)) {
    errores.push({ campo: "venceEl", mensaje: "Fecha de vencimiento como AAAA-MM-DD" });
  } else if (emision && datos.venceEl <= (datos.emitidoEl as string)) {
    errores.push({ campo: "venceEl", mensaje: "El vencimiento es posterior a la emisión" });
  }
  if (!avisoValido(datos.avisoDiasAntes)) {
    errores.push({ campo: "avisoDiasAntes", mensaje: `Días enteros entre 0 y ${AVISO_MAXIMO_DIAS}` });
  }
  return errores;
}

export type Habilitacion = {
  habilitado: boolean;
  /** Tipos sin ningún documento cargado. */
  faltantes: TipoDeDocumentoDeLegajo[];
  /** Tipos cuyos documentos están todos vencidos. */
  vencidos: TipoDeDocumentoDeLegajo[];
};

/**
 * REQ-AMB-014 (contrato 21.4 y 10.3): el tercero está habilitado ambientalmente solo si tiene, de cada tipo (permisos,
 * seguros y plan de gestión ambiental), algún documento que rige hoy. Uno renovado tapa al vencido.
 */
export function habilitacionAmbiental(
  documentos: readonly { tipo: string; venceEl: string }[],
  hoy: string,
): Habilitacion {
  const faltantes: TipoDeDocumentoDeLegajo[] = [];
  const vencidos: TipoDeDocumentoDeLegajo[] = [];
  for (const tipo of TIPOS_DE_DOCUMENTO_DE_LEGAJO) {
    const deTipo = documentos.filter((d) => d.tipo === tipo);
    if (deTipo.length === 0) faltantes.push(tipo);
    else if (!deTipo.some((d) => d.venceEl >= hoy)) vencidos.push(tipo);
  }
  return { habilitado: faltantes.length === 0 && vencidos.length === 0, faltantes, vencidos };
}

export type DatosDeAsignacion = {
  destino: string;
  /** La obra, actividad o inmueble. */
  objeto: string;
  linea: string | null;
  ramal: string | null;
};

export function erroresDeAsignacion(datos: DatosDeAsignacion): ErrorDeCampo[] {
  const errores: ErrorDeCampo[] = [];
  if (!incluido(DESTINOS_DE_ASIGNACION, datos.destino)) {
    errores.push({ campo: "destino", mensaje: `Uno de: ${DESTINOS_DE_ASIGNACION.join(", ")}` });
  }
  if (!textoValido(datos.objeto)) {
    errores.push({ campo: "objeto", mensaje: `Obra, actividad o inmueble, hasta ${LARGO_DE_TEXTO} caracteres` });
  }
  if (datos.linea !== null && !CODIGO.test(datos.linea)) {
    errores.push({ campo: "linea", mensaje: "Código de línea de la red" });
  }
  if (datos.ramal !== null && (datos.linea === null || !CODIGO.test(datos.ramal))) {
    errores.push({ campo: "ramal", mensaje: "Código de ramal de la red, con su línea" });
  }
  return errores;
}
