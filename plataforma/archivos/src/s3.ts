// Piezas de S3 que comparten el almacén de evidencias y el de exportaciones. No se exportan desde el paquete.
import {
  CreateBucketCommand,
  GetObjectCommand,
  GetObjectLockConfigurationCommand,
  HeadBucketCommand,
  type ObjectLockConfiguration,
  type S3Client,
  S3ServiceException,
} from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import { ErrorDeDominio } from "@crm/nucleo";

const EXPIRACION_MAXIMA_S = 60 * 60;

export const estadoHttp = (error: unknown) =>
  error instanceof S3ServiceException ? error.$metadata.httpStatusCode : undefined;

/**
 * Crea el bucket con bloqueo de objetos si no existe y se niega a seguir si existe sin bloqueo.
 * Devuelve la configuración de bloqueo leída, para quien necesite revisar su regla por defecto.
 */
export async function asegurarBucketConBloqueo(s3: S3Client, Bucket: string): Promise<ObjectLockConfiguration> {
  const existe = await s3.send(new HeadBucketCommand({ Bucket })).then(
    () => true,
    (error: unknown) => {
      if (estadoHttp(error) === 404) return false;
      throw error;
    },
  );
  if (!existe) await s3.send(new CreateBucketCommand({ Bucket, ObjectLockEnabledForBucket: true }));
  // Sin bloqueo confirmado no se usa: S3 responde 404 si el bucket no lo tiene, y cualquier otra falla
  // tampoco deja confirmarlo. La causa original viaja en `cause`.
  const sinBloqueo = (cause?: unknown) =>
    new Error(`El bucket ${Bucket} no tiene bloqueo de objetos: no se puede usar para evidencias`, { cause });
  const bloqueo = await s3.send(new GetObjectLockConfigurationCommand({ Bucket })).catch((error: unknown) => {
    throw sinBloqueo(error);
  });
  if (bloqueo.ObjectLockConfiguration?.ObjectLockEnabled !== "Enabled") throw sinBloqueo();
  return bloqueo.ObjectLockConfiguration;
}

/** URL de descarga temporal de una versión exacta (de 1 s a 1 h). */
export async function firmarUrl(
  s3: S3Client,
  Bucket: string,
  { clave, version, expiraEnSegundos }: { clave: string; version: string; expiraEnSegundos: number },
): Promise<string> {
  if (!Number.isInteger(expiraEnSegundos) || expiraEnSegundos < 1 || expiraEnSegundos > EXPIRACION_MAXIMA_S) {
    throw new ErrorDeDominio({
      codigo: "expiracion-invalida",
      titulo: "Expiración inválida",
      estado: 400,
      detalle: `La URL dura entre 1 y ${EXPIRACION_MAXIMA_S} segundos`,
      errores: [{ campo: "expiraEnSegundos", mensaje: `Entre 1 y ${EXPIRACION_MAXIMA_S}` }],
    });
  }
  return getSignedUrl(s3, new GetObjectCommand({ Bucket, Key: clave, VersionId: version }), {
    expiresIn: expiraEnSegundos,
  });
}
