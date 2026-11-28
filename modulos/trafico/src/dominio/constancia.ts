// La constancia de la comunicación a la AC (REQ-TRA-002): la nota presentada o su acuse, en PDF o imagen. Se guarda
// con su huella SHA-256 y bloqueo de objeto (REQ-PLA-008), así que antes se comprueba que el archivo es lo que dice
// ser: un PDF que no empieza con «%PDF» o una imagen con otra firma no entran.
import { ErrorDeDominio } from "@crm/nucleo";
import { TIPOS_DE_CONSTANCIA } from "./catalogos.ts";

/** 20 MB: una nota escaneada con sus anexos. */
export const MAXIMO_DE_BYTES = 20 * 1024 * 1024;

export type Constancia = { tipo: string; contenido: Uint8Array };

const FIRMAS: Record<(typeof TIPOS_DE_CONSTANCIA)[number], readonly number[]> = {
  "application/pdf": [0x25, 0x50, 0x44, 0x46],
  "image/jpeg": [0xff, 0xd8, 0xff],
  "image/png": [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a],
};

const esTipoAdmitido = (tipo: string): tipo is keyof typeof FIRMAS => Object.hasOwn(FIRMAS, tipo);

/** Lanza 415 si el tipo no se admite, 413 si es demasiado grande y 422 si está vacía o no es del tipo declarado. */
export function validarConstancia({ tipo, contenido }: Constancia): void {
  if (!esTipoAdmitido(tipo)) {
    throw new ErrorDeDominio({
      codigo: "tipo-no-permitido",
      titulo: "Tipo de constancia no permitido",
      estado: 415,
      detalle: `La constancia va en ${TIPOS_DE_CONSTANCIA.join(", ")}`,
      errores: [{ campo: "constancia.tipo", mensaje: TIPOS_DE_CONSTANCIA.join(", ") }],
    });
  }
  if (contenido.length > MAXIMO_DE_BYTES) {
    throw new ErrorDeDominio({
      codigo: "constancia-demasiado-grande",
      titulo: "Constancia demasiado grande",
      estado: 413,
      detalle: `Hasta ${MAXIMO_DE_BYTES / 1024 / 1024} MB`,
    });
  }
  const firma = FIRMAS[tipo];
  if (contenido.length <= firma.length || firma.some((byte, i) => contenido[i] !== byte)) {
    throw new ErrorDeDominio({
      codigo: "constancia-invalida",
      titulo: "La constancia no es un archivo válido",
      estado: 422,
      detalle: `El contenido no es un ${tipo}`,
      errores: [{ campo: "constancia.contenido", mensaje: `Un archivo ${tipo}` }],
    });
  }
}
