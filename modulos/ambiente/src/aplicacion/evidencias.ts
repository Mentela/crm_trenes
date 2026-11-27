// Evidencias de las inspecciones (REQ-AMB-009), de la implementación de las acciones correctivas (REQ-AMB-013) y de las
// medidas de contención de los incidentes (REQ-AMB-010): fotos o documentos que se suben al almacén con bloqueo de
// objetos antes de abrir la transacción y quedan con su huella.
import type { Almacen } from "@crm/archivos";
import { nuevoId } from "@crm/nucleo";
import type { EvidenciaConHuella } from "../contratos.ts";

/** Una evidencia tal como llega al caso de uso. */
export type EvidenciaNueva = { tipo: string; contenido: Uint8Array; descripcion?: string | null | undefined };

/** La evidencia guardada: el archivo exacto (clave y versión) con su huella SHA-256. */
export type Evidencia = {
  id: string;
  descripcion: string | null;
  clave: string;
  version: string;
  huella: string;
  tipo: string;
  tamano: number;
};

const EXTENSIONES: Record<string, string> = { "application/pdf": "pdf", "image/jpeg": "jpg", "image/png": "png" };

/**
 * Sube las evidencias fuera de la transacción (nada de llamadas a terceros adentro). Cada clave es única y el almacén
 * la bloquea en modo compliance: si la transacción falla, los archivos quedan sin registro que los nombre, pero nunca
 * se pisan. El almacén rechaza un contenido que no coincide con su tipo (415).
 */
export async function subirEvidencias(
  almacen: Almacen,
  carpeta: string,
  prefijo: "evi" | "eac" | "emc",
  evidencias: readonly EvidenciaNueva[],
): Promise<Evidencia[]> {
  const subidas: Evidencia[] = [];
  for (const evidencia of evidencias) {
    const id = nuevoId(prefijo);
    const guardado = await almacen.subir({
      clave: `ambiente/${carpeta}/${id}.${EXTENSIONES[evidencia.tipo] ?? "bin"}`,
      tipo: evidencia.tipo,
      contenido: evidencia.contenido,
    });
    subidas.push({
      id,
      descripcion: evidencia.descripcion?.trim() || null,
      clave: guardado.clave,
      version: guardado.version,
      huella: guardado.huella,
      tipo: guardado.tipo,
      tamano: guardado.tamano,
    });
  }
  return subidas;
}

/** Una fila de evidencia leída de la base. */
export const evidenciaDe = (fila: {
  id: string;
  descripcion: string | null;
  clave: string;
  version_archivo: string;
  huella: string;
  tipo: string;
  tamano: string | number;
}): Evidencia => ({
  id: fila.id,
  descripcion: fila.descripcion,
  clave: fila.clave,
  version: fila.version_archivo,
  huella: fila.huella,
  tipo: fila.tipo,
  tamano: Number(fila.tamano),
});

/** Columnas comunes del INSERT de una evidencia. */
export const columnasDeEvidencia = (e: Evidencia, orden: number) => ({
  id: e.id,
  orden,
  descripcion: e.descripcion,
  clave: e.clave,
  version_archivo: e.version,
  huella: e.huella,
  tipo: e.tipo,
  tamano: e.tamano,
});

export const conHuella = (e: Evidencia): EvidenciaConHuella => ({ evidenciaId: e.id, huella: e.huella });
