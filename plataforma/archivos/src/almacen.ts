// Almacén de archivos y evidencias sobre S3 con bloqueo de objetos (ADR 0002).
// Técnico 17.2.2 y anexo IV 7: órdenes de servicio y pruebas documentales inalterables. Cada versión queda en
// modo COMPLIANCE hasta la fecha de retención: nadie, ni la cuenta raíz, la puede borrar, sobrescribir ni acortar.
// El almacén no guarda metadatos de negocio: cada módulo registra clave, versión y huella en su propio esquema.
import { createHash } from "node:crypto";
import {
  CreateBucketCommand,
  GetObjectCommand,
  GetObjectLockConfigurationCommand,
  HeadBucketCommand,
  PutObjectCommand,
  S3Client,
  S3ServiceException,
} from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import { conflicto, ErrorDeDominio, noEncontrado, type Reloj, relojDelSistema } from "@crm/nucleo";
import type { ConfiguracionArchivos } from "./configuracion.ts";
import { huellaSha256, type TipoArchivo, validarArchivo, validarClave } from "./validacion.ts";

export type ArchivoGuardado = {
  clave: string;
  /** Id de versión de S3: junto con la clave identifica el contenido exacto. */
  version: string;
  /** SHA-256 del contenido, en hexadecimal. */
  huella: string;
  tipo: TipoArchivo;
  tamano: number;
  modoBloqueo: "COMPLIANCE";
  bloqueadoHasta: Date;
};

export type ArchivoLeido = {
  clave: string;
  version: string;
  huella: string;
  tipo: string;
  tamano: number;
  contenido: Uint8Array;
};

export type Almacen = {
  /** Crea el bucket con bloqueo de objetos si no existe y se niega a seguir si existe sin bloqueo. */
  prepararBucket(): Promise<void>;
  subir(entrada: { clave: string; tipo: string; contenido: Uint8Array }): Promise<ArchivoGuardado>;
  /** Lee una versión exacta y verifica que el contenido coincide con la huella registrada al subirlo. */
  leer(referencia: { clave: string; version: string }): Promise<ArchivoLeido>;
  /** URL de descarga temporal de una versión exacta (de 1 s a 1 h; 5 min por omisión). */
  urlFirmada(referencia: { clave: string; version: string; expiraEnSegundos?: number }): Promise<string>;
};

const DIA_MS = 24 * 60 * 60 * 1000;
const EXPIRACION_MAXIMA_S = 60 * 60;
const META_HUELLA = "sha256";

export function crearClienteS3(config: ConfiguracionArchivos): S3Client {
  return new S3Client({
    region: config.region,
    ...(config.endpoint ? { endpoint: config.endpoint, forcePathStyle: true } : {}),
    ...(config.credenciales ? { credentials: config.credenciales } : {}),
    maxAttempts: 3,
    requestHandler: { connectionTimeout: 5_000, requestTimeout: 30_000 },
  });
}

const estadoHttp = (error: unknown) =>
  error instanceof S3ServiceException ? error.$metadata.httpStatusCode : undefined;

const huellaNoCoincide = (clave: string) =>
  new ErrorDeDominio({
    codigo: "huella-no-coincide",
    titulo: "El archivo no coincide con su huella",
    estado: 500,
    detalle: `El contenido de ${clave} no coincide con la huella SHA-256 registrada al subirlo`,
  });

export function crearAlmacen(config: ConfiguracionArchivos, reloj: Reloj = relojDelSistema): Almacen {
  const s3 = crearClienteS3(config);
  const Bucket = config.bucket;

  return {
    async prepararBucket() {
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
    },

    async subir({ clave, tipo, contenido }) {
      validarClave(clave);
      validarArchivo({ tipo, contenido }, config);
      const tipoValido = tipo as TipoArchivo;
      const digesto = createHash("sha256").update(contenido).digest();
      const huella = digesto.toString("hex");
      // Redondeado hacia arriba al segundo: S3 guarda la fecha con esa precisión y nunca se acorta.
      const bloqueadoHasta = new Date(
        Math.ceil((reloj.ahora().getTime() + config.retencionDias * DIA_MS) / 1000) * 1000,
      );
      try {
        const respuesta = await s3.send(
          new PutObjectCommand({
            Bucket,
            Key: clave,
            Body: contenido,
            ContentType: tipoValido,
            ContentLength: contenido.length,
            // S3 verifica que lo recibido coincide con lo que calculamos antes de aceptarlo.
            ChecksumSHA256: digesto.toString("base64"),
            Metadata: { [META_HUELLA]: huella },
            // Una clave se escribe una sola vez: sin esto, S3 apilaría otra versión encima de la evidencia.
            IfNoneMatch: "*",
            ObjectLockMode: "COMPLIANCE",
            ObjectLockRetainUntilDate: bloqueadoHasta,
          }),
        );
        if (!respuesta.VersionId)
          throw new Error(`El bucket ${Bucket} no devolvió versión: ¿tiene bloqueo de objetos?`);
        return {
          clave,
          version: respuesta.VersionId,
          huella,
          tipo: tipoValido,
          tamano: contenido.length,
          modoBloqueo: "COMPLIANCE",
          bloqueadoHasta,
        };
      } catch (error) {
        if (estadoHttp(error) === 412) throw conflicto(`Ya existe un archivo con la clave ${clave}`);
        throw error;
      }
    },

    async leer({ clave, version }) {
      validarClave(clave);
      const respuesta = await s3
        .send(new GetObjectCommand({ Bucket, Key: clave, VersionId: version }))
        .catch((error: unknown) => {
          // Un id de versión con formato inválido (400 InvalidArgument): para quien lee, tampoco existe.
          const versionInvalida = estadoHttp(error) === 400 && (error as Error).name === "InvalidArgument";
          if (estadoHttp(error) === 404 || versionInvalida) throw noEncontrado("Archivo", clave);
          throw error;
        });
      const contenido = await respuesta.Body?.transformToByteArray();
      const huella = contenido ? huellaSha256(contenido) : "";
      if (!contenido || respuesta.Metadata?.[META_HUELLA] !== huella) throw huellaNoCoincide(clave);
      return { clave, version, huella, tipo: respuesta.ContentType ?? "", tamano: contenido.length, contenido };
    },

    async urlFirmada({ clave, version, expiraEnSegundos = 300 }) {
      validarClave(clave);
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
    },
  };
}
