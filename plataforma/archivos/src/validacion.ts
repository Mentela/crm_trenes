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

export const huellaSha256 = (contenido: Uint8Array): string => createHash("sha256").update(contenido).digest("hex");
