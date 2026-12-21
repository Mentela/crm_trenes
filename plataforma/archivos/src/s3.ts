// Piezas de S3 que comparten los almacenes (evidencias, exportaciones y anclas). No se exportan desde el paquete.
import {
  CreateBucketCommand,
  GetObjectCommand,
  GetObjectLockConfigurationCommand,
  HeadBucketCommand,
  HeadObjectCommand,
  type HeadObjectCommandOutput,
  ListObjectVersionsCommand,
  type ListObjectVersionsCommandOutput,
  type ObjectLockConfiguration,
  type S3Client,
  S3ServiceException,
} from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import { ErrorDeDominio } from "@crm/nucleo";
import { validarVersion } from "./validacion.ts";

const EXPIRACION_MAXIMA_S = 60 * 60;

export const estadoHttp = (error: unknown) =>
  error instanceof S3ServiceException ? error.$metadata.httpStatusCode : undefined;

/** Códigos con los que S3 dice que la clave o la versión no existen (HeadObject no trae cuerpo: a veces solo el 404). */
const NO_EXISTE = new Set(["NotFound", "NoSuchKey", "NoSuchVersion"]);

/**
 * Cabecera de un objeto (de una versión exacta o, sin `version`, de la última), o `null` solo cuando S3 dice que la
 * clave o la versión no existen. «Sin versión» es `version === undefined`: una versión vacía o solo con espacios se
 * rechaza con `version-invalida` (400) antes de llamar a S3, en vez de consultar la última. Cualquier otra falla
 * (permiso, red) se propaga, para no confundir un problema del almacén con un archivo que no está. Un bucket
 * inexistente (mal configurado o borrado) también da 404 al HeadObject: se confirma con HeadBucket y se lanza un error
 * de configuración que lo nombra, no `null`.
 */
export async function cabeceraDelObjeto(
  s3: S3Client,
  Bucket: string,
  { clave, version }: { clave: string; version?: string },
): Promise<HeadObjectCommandOutput | null> {
  if (version !== undefined) validarVersion(version);
  return s3
    .send(new HeadObjectCommand({ Bucket, Key: clave, ...(version !== undefined ? { VersionId: version } : {}) }))
    .catch((error: unknown) => {
      if (!(estadoHttp(error) === 404 || (error instanceof Error && NO_EXISTE.has(error.name)))) throw error;
      // Solo se pregunta al bucket en este camino, así la consulta de un objeto que está sigue siendo una.
      return s3.send(new HeadBucketCommand({ Bucket })).then(
        () => null,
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
    });
}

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

/** URL de descarga temporal de una versión exacta (de 1 s a 1 h). Una versión vacía se rechaza (`version-invalida`). */
export async function firmarUrl(
  s3: S3Client,
  Bucket: string,
  { clave, version, expiraEnSegundos }: { clave: string; version: string; expiraEnSegundos: number },
): Promise<string> {
  validarVersion(version);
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

/**
 * Lo que lanza `paginasDeVersiones` al llegar al tope de páginas con la última truncada (T1-309). Es interno del paquete
 * (no sale por `src/index.ts`): solo lo recibe quien pasa `maximoDePaginas`, hoy el listado de anclas, que lo traduce a
 * su error con código `anclas-excedidas` (T1-325). `versionesDe` no pasa tope y nunca lo ve.
 */
export class TopeDePaginasExcedido extends Error {
  constructor(
    readonly bucket: string,
    readonly maximoDePaginas: number,
  ) {
    super(`El bucket ${bucket} pasó el tope de ${maximoDePaginas} páginas del listado sin terminar`);
    this.name = "TopeDePaginasExcedido";
  }
}

/**
 * Las páginas de ListObjectVersions bajo `Prefix`, de la primera a la última. Lo comparten el listado de anclas
 * (T1-287) y las versiones de una clave del almacén común (T1-298), con la misma regla de terminación (T1-297): se
 * guardan todos los pares `KeyMarker` + `VersionIdMarker` ya pedidos, no solo el anterior, porque un servidor o un
 * proxy que alterna entre dos (A, B, A…) dejaría el listado en un bucle sin fin, y sin plazo si quien llama no pasó
 * `signal`. Un marcador repetido o una página cortada sin marcador lanzan. Con `maximoDePaginas`, además, una página
 * truncada que llega al tope lanza `TopeDePaginasExcedido` sin pedir la siguiente (T1-309): un servidor que inventa un marcador distinto en cada
 * página no se detecta con los marcadores vistos. Con el plazo vencido, no manda el pedido siguiente y lanza. Los
 * errores de S3 salen tal cual: cada almacén los traduce.
 */
export async function* paginasDeVersiones(
  s3: S3Client,
  Bucket: string,
  {
    Prefix,
    porPagina,
    maximoDePaginas,
    signal,
  }: { Prefix: string; porPagina?: number; maximoDePaginas?: number; signal?: AbortSignal },
): AsyncGenerator<ListObjectVersionsCommandOutput> {
  let marcador: { KeyMarker?: string; VersionIdMarker?: string } = {};
  const vistos = new Set<string>();
  for (let paginas = 1; ; paginas++) {
    signal?.throwIfAborted();
    const pagina: ListObjectVersionsCommandOutput = await s3.send(
      new ListObjectVersionsCommand({ Bucket, Prefix, ...marcador, ...(porPagina ? { MaxKeys: porPagina } : {}) }),
      { abortSignal: signal },
    );
    yield pagina;
    if (!pagina.IsTruncated) return;
    if (maximoDePaginas !== undefined && paginas >= maximoDePaginas) {
      throw new TopeDePaginasExcedido(Bucket, maximoDePaginas);
    }
    if (!pagina.NextKeyMarker && !pagina.NextVersionIdMarker) {
      throw new Error(`El bucket ${Bucket} cortó el listado sin decir dónde seguir`);
    }
    const siguiente = {
      ...(pagina.NextKeyMarker ? { KeyMarker: pagina.NextKeyMarker } : {}),
      ...(pagina.NextVersionIdMarker ? { VersionIdMarker: pagina.NextVersionIdMarker } : {}),
    };
    // JSON y no una concatenación: dos pares distintos de marcadores nunca dan la misma cadena.
    const visto = JSON.stringify([siguiente.KeyMarker ?? null, siguiente.VersionIdMarker ?? null]);
    if (vistos.has(visto)) throw new Error(`El bucket ${Bucket} repitió un marcador del listado sin avanzar`);
    vistos.add(visto);
    marcador = siguiente;
  }
}
