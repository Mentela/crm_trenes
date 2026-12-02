// Almacén de exportaciones (ADR 0015, técnico 9.2.6: entrega de datos al final de la concesión).
// La exportación completa pesa varios GB y lleva los datos personales reservados de toda la concesión (Ley 25.326),
// así que, a diferencia de las evidencias, no queda bloqueada 60 años: se guarda cifrada del lado del servidor, sin
// bloqueo COMPLIANCE, en el prefijo exportaciones/ del mismo bucket, y se borra (la versión, no una marca de borrado)
// una vez entregada o al vencer. Se sube en partes, sin cargar el archivo entero en memoria.
import { createHash } from "node:crypto";
import {
  AbortMultipartUploadCommand,
  type CompletedPart,
  CompleteMultipartUploadCommand,
  CreateMultipartUploadCommand,
  DeleteObjectCommand,
  GetBucketLifecycleConfigurationCommand,
  HeadBucketCommand,
  HeadObjectCommand,
  type LifecycleRule,
  PutBucketLifecycleConfigurationCommand,
  UploadPartCommand,
} from "@aws-sdk/client-s3";
import { conflicto, ErrorDeDominio } from "@crm/nucleo";
import { crearClienteS3 } from "./almacen.ts";
import type { ConfiguracionArchivos, ConfiguracionExportaciones } from "./configuracion.ts";
import { asegurarBucketConBloqueo, estadoHttp, firmarUrl } from "./s3.ts";
import {
  PREFIJO_EXPORTACIONES,
  type TipoEmpaquetado,
  validarClaveDeExportacion,
  validarFirmaEmpaquetado,
  validarTipoEmpaquetado,
} from "./validacion.ts";

export type ExportacionGuardada = {
  clave: string;
  /** Id de versión de S3: es lo que se borra al entregarla. */
  version: string;
  /** SHA-256 del contenido completo, en hexadecimal. El llamador la registra junto con clave y versión. */
  huella: string;
  tipo: TipoEmpaquetado;
  tamano: number;
  cifrado: "AES256" | "aws:kms";
};

export type AlmacenDeExportaciones = {
  /**
   * Paso del despliegue, no del arranque: corre una sola vez al desplegar, desde un único proceso (ver
   * `prepararBucket` abajo). Asegura el bucket (con bloqueo, como el común), se niega a seguir si tiene una retención
   * por defecto y agrega la regla de vencimiento del prefijo, conservando las demás.
   */
  prepararBucket(): Promise<void>;
  /** Sube en partes lo que produce `contenido` (un tar o un zip), sin juntarlo en memoria. */
  subir(entrada: { clave: string; tipo: string; contenido: AsyncIterable<Uint8Array> }): Promise<ExportacionGuardada>;
  /** URL de descarga temporal de una versión exacta (de 1 s a 1 h; 5 min por omisión). */
  urlFirmada(referencia: { clave: string; version: string; expiraEnSegundos?: number }): Promise<string>;
  /** Elimina la versión (no agrega una marca de borrado): una vez entregada, la copia deja de existir. */
  borrar(referencia: { clave: string; version: string }): Promise<void>;
  /**
   * Si la versión exacta todavía está en el almacén. `false` solo cuando S3 dice que la clave o la versión no existen;
   * cualquier otra falla (permiso, red) se propaga, para no confundir un problema del almacén con un archivo borrado.
   * Un bucket inexistente (mal configurado o borrado) también da 404 al HeadObject: se confirma con HeadBucket y se
   * lanza un error de configuración, no `false`.
   */
  existe(referencia: { clave: string; version: string }): Promise<boolean>;
};

/** Códigos con los que S3 dice que la clave o la versión no existen (HeadObject no trae cuerpo: a veces solo el 404). */
const NO_EXISTE = new Set(["NotFound", "NoSuchKey", "NoSuchVersion"]);

/** Id de la regla de ciclo de vida del prefijo de exportaciones en el bucket. */
export const REGLA_DE_VENCIMIENTO = "crm-exportaciones-vencimiento";

const MB = 1024 * 1024;
/** Cada parte se junta en memoria antes de enviarla: el tope de memoria de una subida es del orden de una parte. */
const TAMANO_PARTE = 8 * MB;
/** S3 admite hasta 10.000 partes por subida: con partes de 8 MB, unos 78 GB. */
const MAXIMO_PARTES = 10_000;

/** Reparte el flujo en partes de `tamano` bytes (la última, más chica). */
async function* enPartes(contenido: AsyncIterable<Uint8Array>, tamano: number): AsyncGenerator<Buffer> {
  let parte: Buffer | undefined;
  let usado = 0;
  for await (const trozo of contenido) {
    let desde = 0;
    while (desde < trozo.length) {
      parte ??= Buffer.allocUnsafe(tamano);
      const copiados = Math.min(tamano - usado, trozo.length - desde);
      parte.set(trozo.subarray(desde, desde + copiados), usado);
      usado += copiados;
      desde += copiados;
      if (usado === tamano) {
        yield parte;
        parte = undefined;
        usado = 0;
      }
    }
  }
  if (parte && usado > 0) yield parte.subarray(0, usado);
}

const sha256 = (datos: Uint8Array) => createHash("sha256").update(datos).digest("base64");

export function crearAlmacenDeExportaciones(
  config: ConfiguracionArchivos,
  exportaciones: ConfiguracionExportaciones,
): AlmacenDeExportaciones {
  const s3 = crearClienteS3(config);
  const Bucket = config.bucket;
  const cifrado = exportaciones.kmsKeyId
    ? ({ ServerSideEncryption: "aws:kms", SSEKMSKeyId: exportaciones.kmsKeyId } as const)
    : ({ ServerSideEncryption: "AES256" } as const);

  return {
    // Corre una sola vez al desplegar, desde un único proceso: nunca en cada arranque de la API o el worker ni desde
    // varios procesos a la vez. PutBucketLifecycleConfiguration reemplaza todas las reglas del bucket y S3 no tiene
    // escritura condicional para el ciclo de vida, así que dos lecturas y escrituras cruzadas (de este almacén o de
    // cualquier otro que toque el ciclo de vida) pueden perder reglas que no son suyas; ni releer después de escribir
    // detecta una regla que otro agregó entre nuestra lectura y nuestra escritura.
    async prepararBucket() {
      const bloqueo = await asegurarBucketConBloqueo(s3, Bucket);
      // Una exportación se sube sin modo de bloqueo propio, así que hereda la retención por defecto del bucket. Con
      // COMPLIANCE nadie podría borrarla ni la vencería el ciclo de vida hasta que termine la retención; con
      // GOVERNANCE, `borrar` (que no pide saltear la retención) tampoco. Se rechaza el bucket sin tocar su bloqueo:
      // una copia de los datos reservados de la concesión que nadie puede eliminar es peor que no exportar.
      const retencion = bloqueo.Rule?.DefaultRetention;
      if (retencion) {
        throw new Error(
          `El bucket ${Bucket} tiene una retención por defecto ${retencion.Mode} ` +
            `(ObjectLockConfiguration.Rule.DefaultRetention: ${JSON.stringify(retencion)}): ` +
            "las exportaciones la heredarían y no se podrían borrar " +
            "al entregarlas ni vencer antes de ese plazo. Quitá la retención por defecto del bucket (las evidencias " +
            "fijan la suya en cada objeto).",
        );
      }
      // El bucket tiene versionado (lo exige el bloqueo de objetos): vencer la versión actual solo le pone una marca
      // de borrado encima, así que la regla también elimina la versión que queda como anterior al día siguiente.
      const regla: LifecycleRule = {
        ID: REGLA_DE_VENCIMIENTO,
        Status: "Enabled",
        Filter: { Prefix: PREFIJO_EXPORTACIONES },
        Expiration: { Days: exportaciones.vencimientoDias },
        NoncurrentVersionExpiration: { NoncurrentDays: 1 },
        AbortIncompleteMultipartUpload: { DaysAfterInitiation: 1 },
      };
      // La configuración de ciclo de vida se reemplaza entera: se conservan las reglas que no son de este almacén.
      const actuales = await s3.send(new GetBucketLifecycleConfigurationCommand({ Bucket })).then(
        (respuesta) => respuesta.Rules ?? [],
        (error: unknown) => {
          if (estadoHttp(error) === 404) return [];
          throw error;
        },
      );
      const Rules = [...actuales.filter((r) => r.ID !== REGLA_DE_VENCIMIENTO), regla];
      await s3.send(new PutBucketLifecycleConfigurationCommand({ Bucket, LifecycleConfiguration: { Rules } }));
    },

    async subir({ clave, tipo, contenido }) {
      validarClaveDeExportacion(clave);
      validarTipoEmpaquetado(tipo);
      const partes = enPartes(contenido, TAMANO_PARTE);
      let parte: IteratorResult<Buffer>;
      try {
        parte = await partes.next();
        if (parte.done)
          throw new ErrorDeDominio({ codigo: "archivo-vacio", titulo: "El archivo está vacío", estado: 400 });
        // La firma se verifica antes de crear nada en S3.
        validarFirmaEmpaquetado(tipo, parte.value);
      } catch (error) {
        await partes.return(undefined);
        throw error;
      }

      const { UploadId } = await s3.send(
        new CreateMultipartUploadCommand({
          Bucket,
          Key: clave,
          ContentType: tipo,
          ChecksumAlgorithm: "SHA256",
          ...cifrado,
        }),
      );
      if (!UploadId) throw new Error(`El bucket ${Bucket} no devolvió id de subida para ${clave}`);
      try {
        const huella = createHash("sha256");
        const completadas: CompletedPart[] = [];
        let tamano = 0;
        while (!parte.done) {
          const PartNumber = completadas.length + 1;
          if (PartNumber > MAXIMO_PARTES) {
            throw new ErrorDeDominio({
              codigo: "archivo-demasiado-grande",
              titulo: "El archivo supera el tamaño máximo",
              estado: 413,
              detalle: `Una exportación admite hasta ${MAXIMO_PARTES} partes de ${TAMANO_PARTE} bytes`,
            });
          }
          // S3 verifica cada parte contra su SHA-256 antes de aceptarla.
          const ChecksumSHA256 = sha256(parte.value);
          const { ETag } = await s3.send(
            new UploadPartCommand({ Bucket, Key: clave, UploadId, PartNumber, Body: parte.value, ChecksumSHA256 }),
          );
          huella.update(parte.value);
          tamano += parte.value.length;
          completadas.push({ PartNumber, ETag, ChecksumSHA256 });
          parte = await partes.next();
        }
        const respuesta = await s3.send(
          new CompleteMultipartUploadCommand({
            Bucket,
            Key: clave,
            UploadId,
            MultipartUpload: { Parts: completadas },
            // Una clave se escribe una sola vez: otra versión encima dejaría la anterior sin entregar ni borrar.
            IfNoneMatch: "*",
          }),
        );
        if (!respuesta.VersionId) throw new Error(`El bucket ${Bucket} no devolvió versión: ¿tiene versionado?`);
        return {
          clave,
          version: respuesta.VersionId,
          huella: huella.digest("hex"),
          tipo,
          tamano,
          cifrado: cifrado.ServerSideEncryption,
        };
      } catch (error) {
        await partes.return(undefined);
        // Sin esto las partes ya subidas quedarían ocupando espacio (y con datos reservados) hasta el ciclo de vida.
        await s3.send(new AbortMultipartUploadCommand({ Bucket, Key: clave, UploadId })).catch(() => undefined);
        if (estadoHttp(error) === 412) throw conflicto(`Ya existe una exportación con la clave ${clave}`);
        throw error;
      }
    },

    async urlFirmada({ clave, version, expiraEnSegundos = 300 }) {
      validarClaveDeExportacion(clave);
      return firmarUrl(s3, Bucket, { clave, version, expiraEnSegundos });
    },

    async borrar({ clave, version }) {
      validarClaveDeExportacion(clave);
      await s3.send(new DeleteObjectCommand({ Bucket, Key: clave, VersionId: version }));
    },

    // La descarga (T1-149) distingue con esto una exportación borrada o vencida (410 archivo-no-disponible) de una
    // vigente: urlFirmada firma igual aunque la versión ya no exista.
    async existe({ clave, version }) {
      validarClaveDeExportacion(clave);
      return s3.send(new HeadObjectCommand({ Bucket, Key: clave, VersionId: version })).then(
        () => true,
        (error: unknown) => {
          if (!(estadoHttp(error) === 404 || (error instanceof Error && NO_EXISTE.has(error.name)))) throw error;
          // HeadObject no trae cuerpo: el 404 de un bucket inexistente no se distingue del de una versión borrada
          // sin preguntarle al bucket. Solo se pregunta en este camino, así la consulta de una vigente sigue siendo una.
          return s3.send(new HeadBucketCommand({ Bucket })).then(
            () => false,
            (errorDelBucket: unknown) => {
              if (estadoHttp(errorDelBucket) === 404) {
                throw new Error(
                  `El bucket ${Bucket} no existe: revisá ARCHIVOS_S3_BUCKET o corré prepararBucket al desplegar`,
                  { cause: errorDelBucket },
                );
              }
              throw errorDelBucket;
            },
          );
        },
      );
    },
  };
}
