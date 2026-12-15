// Validación pura de lo que entra al almacén: tipo, contenido, tamaño y clave. No toca S3.
import { createHash } from "node:crypto";
import { ErrorDeDominio } from "@crm/nucleo";

/**
 * Catálogo de tipos que el almacén sabe reconocer. El tipo declarado no alcanza: el contenido tiene que empezar
 * con la firma del formato, así un ejecutable no entra como `application/pdf`.
 */
export const TIPOS = {
  "application/pdf": { firma: [0x25, 0x50, 0x44, 0x46, 0x2d] }, // %PDF-
  "image/png": { firma: [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a] },
  "image/jpeg": { firma: [0xff, 0xd8, 0xff] },
} as const satisfies Record<string, { firma: readonly number[] }>;

export type TipoArchivo = keyof typeof TIPOS;

export const esTipoConocido = (tipo: string): tipo is TipoArchivo => Object.hasOwn(TIPOS, tipo);

export type Limites = { tamanoMaximo: number; tiposPermitidos: readonly TipoArchivo[] };

export function validarArchivo(archivo: { tipo: string; contenido: Uint8Array }, limites: Limites): void {
  const { tipo, contenido } = archivo;
  if (!esTipoConocido(tipo) || !limites.tiposPermitidos.includes(tipo)) {
    throw new ErrorDeDominio({
      codigo: "tipo-no-permitido",
      titulo: "Tipo de archivo no permitido",
      estado: 415,
      detalle: `El tipo ${tipo} no está permitido`,
      errores: [{ campo: "tipo", mensaje: `Tipos permitidos: ${limites.tiposPermitidos.join(", ")}` }],
    });
  }
  if (contenido.length === 0) {
    throw new ErrorDeDominio({ codigo: "archivo-vacio", titulo: "El archivo está vacío", estado: 400 });
  }
  if (contenido.length > limites.tamanoMaximo) {
    throw new ErrorDeDominio({
      codigo: "archivo-demasiado-grande",
      titulo: "El archivo supera el tamaño máximo",
      estado: 413,
      detalle: `Pesa ${contenido.length} bytes; el máximo es ${limites.tamanoMaximo}`,
    });
  }
  const { firma } = TIPOS[tipo];
  if (!firma.every((byte, i) => contenido[i] === byte)) {
    throw new ErrorDeDominio({
      codigo: "contenido-no-coincide",
      titulo: "El contenido no corresponde al tipo declarado",
      estado: 415,
      detalle: `El archivo no es un ${tipo} válido`,
    });
  }
}

// Minúsculas, dígitos, guiones y puntos por segmento, separados por "/". Cada segmento empieza con letra o
// dígito: no hay "." ni "..", ni barras al inicio o al final, ni espacios. Así una clave nunca sale de su prefijo
// ni depende de cómo cada proveedor normaliza rutas.
const CLAVE = /^[a-z0-9][a-z0-9_-]*(\/[a-z0-9][a-z0-9_.-]*)*$/;
const CLAVE_MAXIMA = 512;

export function validarClave(clave: string): void {
  if (clave.length > CLAVE_MAXIMA || !CLAVE.test(clave)) {
    throw new ErrorDeDominio({
      codigo: "clave-invalida",
      titulo: "Clave de archivo inválida",
      estado: 400,
      detalle: "Usá <modulo>/<id>/<nombre> en minúsculas, sin espacios ni '..'",
      errores: [{ campo: "clave", mensaje: "Formato inválido" }],
    });
  }
}

/**
 * Id de versión de S3 que recibe una operación sobre una versión exacta: no vacío ni solo con espacios (la misma regla
 * que el `check (btrim(version) <> '')` de los pedidos de exportación). Una versión vacía es un dato roto del llamador:
 * sin esta validación el pedido saldría sin VersionId y S3 tomaría la última versión de la clave (en DeleteObject,
 * dejaría una marca de borrado en vez de borrar la versión). Se rechaza con 400, nunca se trata como inexistente.
 */
export function validarVersion(version: string): void {
  if (typeof version !== "string" || version.trim() === "") {
    throw new ErrorDeDominio({
      codigo: "version-invalida",
      titulo: "Versión de archivo inválida",
      estado: 400,
      detalle: "La versión del archivo no puede estar vacía",
      errores: [{ campo: "version", mensaje: "Obligatoria, no vacía" }],
    });
  }
}

/**
 * Archivos empaquetados que acepta solo el almacén de exportaciones (ADR 0015). Igual que con TIPOS, el tipo
 * declarado no alcanza: el contenido trae la firma del formato en su desplazamiento.
 */
export const EMPAQUETADOS = {
  // Cabecera POSIX ustar: "ustar" en el byte 257 del primer bloque (también lo escribe GNU tar).
  "application/x-tar": { desplazamiento: 257, firma: [0x75, 0x73, 0x74, 0x61, 0x72] },
  "application/zip": { desplazamiento: 0, firma: [0x50, 0x4b, 0x03, 0x04] }, // PK\3\4
} as const satisfies Record<string, { desplazamiento: number; firma: readonly number[] }>;

export type TipoEmpaquetado = keyof typeof EMPAQUETADOS;

export function validarTipoEmpaquetado(tipo: string): asserts tipo is TipoEmpaquetado {
  if (!Object.hasOwn(EMPAQUETADOS, tipo)) {
    throw new ErrorDeDominio({
      codigo: "tipo-no-permitido",
      titulo: "Tipo de archivo no permitido",
      estado: 415,
      detalle: `El tipo ${tipo} no está permitido`,
      errores: [{ campo: "tipo", mensaje: `Tipos permitidos: ${Object.keys(EMPAQUETADOS).join(", ")}` }],
    });
  }
}

/** Valida la firma con el comienzo del archivo (alcanza con los primeros 262 bytes). */
export function validarFirmaEmpaquetado(tipo: TipoEmpaquetado, inicio: Uint8Array): void {
  const { desplazamiento, firma } = EMPAQUETADOS[tipo];
  if (!firma.every((byte, i) => inicio[desplazamiento + i] === byte)) {
    throw new ErrorDeDominio({
      codigo: "contenido-no-coincide",
      titulo: "El contenido no corresponde al tipo declarado",
      estado: 415,
      detalle: `El archivo no es un ${tipo} válido`,
    });
  }
}

/**
 * Prefijo reservado al almacén de exportaciones (ADR 0015): objetos sin bloqueo, cifrados y con vencimiento. El
 * almacén común no sube, lee ni firma esas claves, y el de exportaciones no toca ninguna otra.
 */
export const PREFIJO_EXPORTACIONES = "exportaciones/";

/**
 * Prefijo de los anclajes de la cadena de auditoría (ADR 0021, punto 2). Viven en un bucket dedicado, pero el almacén
 * común igual reserva el prefijo: ningún módulo puede crear por el almacén de evidencias una clave que se confunda con
 * un anclaje.
 */
export const PREFIJO_ANCLAS = "auditoria/anclas/";

const claveDeOtroAlmacen = (clave: string, almacen: string) =>
  new ErrorDeDominio({
    codigo: "clave-de-otro-almacen",
    titulo: "La clave no pertenece a este almacén",
    estado: 400,
    detalle: `La clave ${clave} no se puede usar en el almacén ${almacen}`,
    errores: [{ campo: "clave", mensaje: `El almacén ${almacen} no acepta esta clave` }],
  });

/** Clave del almacén común: válida y fuera de exportaciones/ y de auditoria/anclas/. */
export function validarClaveComun(clave: string): void {
  validarClave(clave);
  if (clave.startsWith(PREFIJO_EXPORTACIONES) || clave.startsWith(PREFIJO_ANCLAS)) {
    throw claveDeOtroAlmacen(clave, "de evidencias");
  }
}

/** Clave del almacén de exportaciones: válida y dentro de exportaciones/. */
export function validarClaveDeExportacion(clave: string): void {
  validarClave(clave);
  if (!clave.startsWith(PREFIJO_EXPORTACIONES)) throw claveDeOtroAlmacen(clave, "de exportaciones");
}

export const huellaSha256 = (contenido: Uint8Array): string => createHash("sha256").update(contenido).digest("hex");
