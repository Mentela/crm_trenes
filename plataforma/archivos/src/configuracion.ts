// Configuración del almacén por variables de entorno (los secretos nunca van al código; arquitectura, "Seguridad").
import { esTipoConocido, type TipoArchivo } from "./validacion.ts";

/**
 * Contrato 24.3.3: los registros se conservan durante la concesión y 10 años más, unos 60 años
 * (docs/arquitectura.md, "Criticidad"). En modo compliance la retención se puede extender pero nunca acortar,
 * así que el valor por omisión cubre el plazo completo.
 */
export const RETENCION_PREDETERMINADA_DIAS = 60 * 365 + 15;

export type ConfiguracionArchivos = {
  /** Vacío para AWS S3; la URL del servicio compatible (MinIO) en desarrollo. */
  endpoint?: string | undefined;
  region: string;
  bucket: string;
  /** Sin credenciales, el SDK usa su cadena estándar (rol de la instancia, variables AWS_*). */
  credenciales?: { accessKeyId: string; secretAccessKey: string } | undefined;
  retencionDias: number;
  /** En bytes. */
  tamanoMaximo: number;
  tiposPermitidos: readonly TipoArchivo[];
};

const MB = 1024 * 1024;

function enteroPositivo(entorno: Record<string, string | undefined>, variable: string, porOmision: number): number {
  const valor = entorno[variable];
  if (valor === undefined || valor === "") return porOmision;
  const numero = Number(valor);
  if (!Number.isInteger(numero) || numero <= 0) throw new Error(`${variable} debe ser un entero positivo`);
  return numero;
}

function tipos(entorno: Record<string, string | undefined>): TipoArchivo[] {
  const valor = entorno.ARCHIVOS_TIPOS_PERMITIDOS;
  if (!valor) return ["application/pdf", "image/png", "image/jpeg"];
  return valor.split(",").map((tipo) => {
    const limpio = tipo.trim();
    if (!esTipoConocido(limpio)) throw new Error(`ARCHIVOS_TIPOS_PERMITIDOS: el almacén no reconoce ${limpio}`);
    return limpio;
  });
}

export function configuracionDesdeEntorno(entorno: Record<string, string | undefined>): ConfiguracionArchivos {
  const bucket = entorno.ARCHIVOS_S3_BUCKET;
  if (!bucket) throw new Error("Falta ARCHIVOS_S3_BUCKET");
  const accessKeyId = entorno.ARCHIVOS_S3_ACCESS_KEY_ID;
  const secretAccessKey = entorno.ARCHIVOS_S3_SECRET_ACCESS_KEY;
  if (Boolean(accessKeyId) !== Boolean(secretAccessKey)) {
    throw new Error("ARCHIVOS_S3_ACCESS_KEY_ID y ARCHIVOS_S3_SECRET_ACCESS_KEY van juntas");
  }
  return {
    endpoint: entorno.ARCHIVOS_S3_ENDPOINT || undefined,
    region: entorno.ARCHIVOS_S3_REGION || "us-east-1",
    bucket,
    credenciales: accessKeyId && secretAccessKey ? { accessKeyId, secretAccessKey } : undefined,
    retencionDias: enteroPositivo(entorno, "ARCHIVOS_RETENCION_DIAS", RETENCION_PREDETERMINADA_DIAS),
    tamanoMaximo: enteroPositivo(entorno, "ARCHIVOS_TAMANO_MAXIMO_MB", 50) * MB,
    tiposPermitidos: tipos(entorno),
  };
}

/** ADR 0015: la exportación completa vence sola si nadie la borra después de entregarla. */
export const VENCIMIENTO_PREDETERMINADO_EXPORTACIONES_DIAS = 30;

export type ConfiguracionExportaciones = {
  /** Días desde la subida hasta que la exportación vence y S3 elimina su versión. */
  vencimientoDias: number;
  /** Clave de KMS para cifrar con aws:kms; sin ella, SSE-S3 (AES256). */
  kmsKeyId: string | undefined;
};

export function configuracionDeExportacionesDesdeEntorno(
  entorno: Record<string, string | undefined>,
): ConfiguracionExportaciones {
  return {
    vencimientoDias: enteroPositivo(
      entorno,
      "ARCHIVOS_EXPORTACIONES_VENCIMIENTO_DIAS",
      VENCIMIENTO_PREDETERMINADO_EXPORTACIONES_DIAS,
    ),
    kmsKeyId: entorno.ARCHIVOS_S3_KMS_KEY_ID || undefined,
  };
}
