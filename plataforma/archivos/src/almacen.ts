// Almacén de archivos y evidencias sobre S3 con bloqueo de objetos (ADR 0002).
// Técnico 17.2.2 y anexo IV 7: órdenes de servicio y pruebas documentales inalterables. Cada versión queda en
// modo COMPLIANCE hasta la fecha de retención: nadie, ni la cuenta raíz, la puede borrar, sobrescribir ni acortar.
// El almacén no guarda metadatos de negocio: cada módulo registra clave, versión y huella en su propio esquema.
import { createHash } from "node:crypto";
import { GetObjectCommand, GetObjectRetentionCommand, PutObjectCommand, S3Client } from "@aws-sdk/client-s3";
import { conflicto, ErrorDeDominio, noEncontrado, type Reloj, relojDelSistema } from "@crm/nucleo";
import type { ConfiguracionArchivos } from "./configuracion.ts";
import { asegurarBucketConBloqueo, cabeceraDelObjeto, estadoHttp, firmarUrl, paginasDeVersiones } from "./s3.ts";
import { huellaSha256, type TipoArchivo, validarArchivo, validarClaveComun, validarVersion } from "./validacion.ts";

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

/**
 * Lo que el almacén sabe de un archivo que llegó, sin bajar su contenido. Un objeto escrito directo en S3 sobre la clave
 * (salteando `subir`) también se devuelve: quien concilia decide con la retención, la fecha y el tipo si lo acepta como
 * evidencia inalterable (ADR 0002; técnico 17.2.2 y anexo IV 7).
 */
export type ArchivoConsultado = {
  clave: string;
  version: string;
  /** SHA-256 registrado por `subir` al guardarlo (no se recalcula: para eso está `leer`). */
  huella: string;
  /**
   * El `ContentType` que trae S3 para esta versión, sin normalizar: no es el que `subir` validó, porque quien escribe
   * directo en la clave pone el que quiere. Quien concilia lo compara con el tipo de su intención.
   */
  tipo: string;
  tamano: number;
  /**
   * Modo de retención de la versión según `GetObjectRetention`; `null` solo cuando S3 dice que no tiene
   * (`NoSuchObjectLockConfiguration`). Una evidencia del almacén es `COMPLIANCE`: `GOVERNANCE` se puede saltear y
   * borrar. Una falla al leerla (403 sin `s3:GetObjectRetention`, red) se propaga: no se confunde con «sin retención».
   */
  modoBloqueo: "COMPLIANCE" | "GOVERNANCE" | null;
  /**
   * Hasta cuándo está retenida la versión; `null` junto con `modoBloqueo`. Compararla con
   * `retencionMinimaDesde(modificadoEn)` menos una tolerancia con nombre de quien concilia: `subir` la calcula con su
   * reloj antes del `PutObject`, así que puede quedar apenas por debajo (ver `AlmacenS3.retencionMinimaDesde`).
   */
  bloqueadoHasta: Date | null;
  /**
   * `LastModified` de la versión: la hora del servidor S3 al guardarla, truncada al segundo. Es la referencia para
   * medir la retención (`retencionMinimaDesde(modificadoEn)`): la pone S3, quien escribe directo en la clave no la puede
   * elegir, y es el mismo reloj con que S3 hace cumplir la retención. No usar la hora de registro de quien llama: es
   * otro reloj, y un desfase dejaría fuera una evidencia legítima. S3 la fija al terminar de guardar, después de que
   * `subir` calculó `bloqueadoHasta`: por eso la comparación lleva una tolerancia (ver `AlmacenS3.retencionMinimaDesde`).
   */
  modificadoEn: Date;
};

/**
 * Retención de una versión según `GetObjectRetention`. `sin-retencion`: S3 dice que la versión no tiene
 * (`NoSuchObjectLockConfiguration`). `sin-permiso`: la credencial no tiene `s3:GetObjectRetention` (403 `AccessDenied`):
 * la versión existe, pero el almacén no sabe si está retenida y lo dice, en vez de suponerlo.
 */
export type RetencionDeVersion =
  | { estado: "bloqueada"; modo: "COMPLIANCE" | "GOVERNANCE"; hasta: Date }
  | { estado: "sin-retencion" }
  | { estado: "sin-permiso" };

/**
 * Una versión o una marca de borrado de una clave del almacén común, tal como la lista S3 (T1-298). Una marca de borrado
 * no tiene contenido ni retención: es lo que deja un `DeleteObject` sin `VersionId`, que S3 admite aun con COMPLIANCE.
 * La versión que tapa sigue retenida (ADR 0002); para HeadObject la clave «no existe» y `consultar` da `null`.
 */
export type VersionDeClave = {
  clave: string;
  version: string;
  /** `LastModified` que da el servidor S3. */
  modificado: Date;
  /** `IsLatest` de S3: la versión o marca que hoy está encima de la clave. A lo sumo una por clave. La lista no viene
   * en orden cronológico (por página, versiones antes que marcas): lo que está encima se sabe por esto. */
  ultima: boolean;
} & ({ marcaDeBorrado: true } | { marcaDeBorrado: false; retencion: RetencionDeVersion });

/** El plazo del pedido lo pone quien llama: con el plazo vencido, la operación se corta y lanza. */
export type OpcionesDeLectura = { signal?: AbortSignal };

/** El plazo de la subida lo pone quien llama (T1-309): ver `Almacen.subir`. */
export type OpcionesDeSubida = { signal?: AbortSignal };

export type OpcionesDelAlmacen = {
  /** Tope de entradas por página de ListObjectVersions (S3 admite hasta 1000). Para los tests de paginación. */
  versionesPorPagina?: number;
};

export type Almacen = {
  /** Crea el bucket con bloqueo de objetos si no existe y se niega a seguir si existe sin bloqueo. */
  prepararBucket(): Promise<void>;
  /**
   * Guarda una clave nueva en COMPLIANCE. `signal` (opcional) es el plazo de quien llama: va como `abortSignal` al
   * `PutObject`, así que abortarla corta el pedido en curso **y** los reintentos que el cliente S3 tenga pendientes
   * (`maxAttempts`); con la señal ya abortada no manda nada y lanza su motivo. Abortar no deshace nada: si el
   * `PutObject` ya llegó al servidor, el objeto puede haber quedado escrito y retenido igual, así que quien llama trata
   * el aborto como una subida sin confirmar (la concilia con `consultar` o `versionesDe`), nunca como «no se subió».
   */
  subir(
    entrada: { clave: string; tipo: string; contenido: Uint8Array },
    opciones?: OpcionesDeSubida,
  ): Promise<ArchivoGuardado>;
  /**
   * Lee una versión exacta y verifica que el contenido coincide con la huella registrada al subirlo. Una versión vacía
   * o solo con espacios se rechaza con `version-invalida` (400).
   */
  leer(referencia: { clave: string; version: string }): Promise<ArchivoLeido>;
  /** URL de descarga temporal de una versión exacta (de 1 s a 1 h; 5 min por omisión). Rechaza una versión vacía. */
  urlFirmada(referencia: { clave: string; version: string; expiraEnSegundos?: number }): Promise<string>;
  /**
   * Si el archivo de una clave llegó al almacén, con su versión y su huella; `null` solo si S3 dice que la clave no
   * existe. Para quien guardó la clave pero perdió la versión (la respuesta de `subir` no llegó). Cualquier otra falla
   * se propaga. Opcional para que los dobles de `Almacen` sigan compilando: `crearAlmacen` siempre lo trae y quien lo
   * necesita lo exige al armarse.
   */
  consultar?(clave: string): Promise<ArchivoConsultado | null>;
};

/** El almacén real: siempre trae `consultar` y la retención mínima con que `subir` escribe. */
export type AlmacenS3 = Almacen & {
  consultar(clave: string): Promise<ArchivoConsultado | null>;
  /**
   * La fecha de retención que `subir` pone a un archivo escrito en `desde`: `desde` más `retencionDias` de la
   * configuración, redondeado hacia arriba al segundo (la precisión con que S3 la guarda). Pura, sin llamar a S3.
   *
   * `retencionMinimaDesde(modificadoEn)` es la retención que `subir` habría puesto si la subida hubiera terminado en
   * `modificadoEn`. Pero `subir` calcula `bloqueadoHasta` con su reloj antes del `PutObject` y S3 fija `LastModified`
   * al terminar, así que quien concilia exige `bloqueadoHasta >= retencionMinimaDesde(modificadoEn) - tolerancia`, sin
   * leer la configuración por su cuenta, con una tolerancia con nombre, suya (por ejemplo
   * `TOLERANCIA_DE_LA_RETENCION_MS` de `modulos/bienes`, T1-285), que cubra la duración de la subida con sus reintentos
   * y el desfase de relojes, despreciable frente a la retención. Sin tolerancia, una subida legítima que termina
   * en un segundo posterior al que `subir` redondeó daría un falso rechazo. Este paquete no fija ni exporta la
   * tolerancia: es una decisión de quien concilia.
   */
  retencionMinimaDesde(desde: Date): Date;
  /**
   * Todas las versiones y marcas de borrado de una clave exacta, con ListObjectVersions paginado hasta el final (T1-298).
   * Distingue una clave que nunca llegó (lista vacía) de una con una marca de borrado encima de la versión retenida
   * (contrato 5.4.2 y 34.3: la evidencia sigue y el borrado es un indicio de manipulación). Solo claves del almacén
   * común. Un bucket inexistente lanza un error que lo nombra; cualquier otra falla de S3 se propaga. Más de
   * `MAXIMO_DE_VERSIONES_POR_CLAVE` entradas (versiones más marcas) lanzan antes de leer retenciones un `Error` de código
   * `CODIGO_DE_VERSIONES_EXCEDIDAS` (T1-357; se reconoce con `esErrorDeVersionesExcedidas`): nunca trunca.
   */
  versionesDe(clave: string, opciones?: OpcionesDeLectura): Promise<VersionDeClave[]>;
};

/**
 * Tope de entradas (versiones más marcas de borrado) que `versionesDe` acepta de una clave (T1-315; valor confirmado
 * por delegación el 2026-12-15, `plan/decisiones.md`). `subir` escribe una sola vez por clave (`IfNoneMatch: "*"`),
 * así que una clave sana tiene una versión y a lo sumo una marca encima: 100 entradas ya son una clave manipulada a
 * mano. Las marcas cuentan porque cada una es una entrada más de ListObjectVersions y alarga el listado y su
 * paginación. Pasarlo lanza: una lista truncada haría creer a quien concilia que la clave tiene menos versiones.
 */
export const MAXIMO_DE_VERSIONES_POR_CLAVE = 100;

/**
 * Código del error de `versionesDe` al pasar `MAXIMO_DE_VERSIONES_POR_CLAVE` (T1-357; mismo patrón que
 * `CODIGO_DE_ANCLAS_EXCEDIDAS`, T1-325). Es un `Error` común con la propiedad `codigo`, no un `ErrorDeDominio`: un
 * `ErrorDeDominio` llega a la respuesta HTTP y este mensaje nombra el bucket (los errores del bucket no salen al
 * cliente, `@crm/nucleo` errores.ts). Distingue una clave manipulada de una caída del almacén: quien concilia (bienes,
 * ADR 0017) lo reconoce con `esErrorDeVersionesExcedidas`, no por el texto del mensaje.
 */
export const CODIGO_DE_VERSIONES_EXCEDIDAS = "versiones-excedidas";

/** El error de `versionesDe` al pasar el tope: un `Error` común marcado con `CODIGO_DE_VERSIONES_EXCEDIDAS`. */
export type ErrorDeVersionesExcedidas = Error & { readonly codigo: typeof CODIGO_DE_VERSIONES_EXCEDIDAS };

/** Reconoce el error de `versionesDe` al pasar el tope por su marca (un `ErrorDeDominio` nunca lo es). */
export function esErrorDeVersionesExcedidas(error: unknown): error is ErrorDeVersionesExcedidas {
  return (
    error instanceof Error &&
    !(error instanceof ErrorDeDominio) &&
    (error as { codigo?: unknown }).codigo === CODIGO_DE_VERSIONES_EXCEDIDAS
  );
}

function versionesExcedidas(clave: string, bucket: string): ErrorDeVersionesExcedidas {
  return Object.assign(
    new Error(
      `La clave ${clave} del bucket ${bucket} tiene más de ${MAXIMO_DE_VERSIONES_POR_CLAVE} versiones y marcas de borrado: subir escribe una sola vez por clave, así que no se lista truncada`,
    ),
    { codigo: CODIGO_DE_VERSIONES_EXCEDIDAS } as const,
  );
}

/**
 * Mediana de `versionesDe` con 10 versiones por encima de la cual las retenciones se leerían con concurrencia acotada
 * en vez de en serie (T1-315; umbral confirmado por delegación el 2026-12-15, `plan/decisiones.md`). No se usa en
 * tiempo de ejecución: documenta la decisión. Medido contra el MinIO de `pruebas.ts` (5 corridas, mediana): 1 versión
 * ~6 ms, 10 versiones ~24 ms, 50 versiones ~100 ms; con 10 versiones queda diez veces por debajo, así que la lectura
 * sigue en serie. Contra un S3 remoto se vuelve a medir (ver SPEC.md).
 */
export const UMBRAL_DE_LA_LECTURA_EN_SERIE_MS = 250;

const DIA_MS = 24 * 60 * 60 * 1000;
const META_HUELLA = "sha256";
const HUELLA_SHA256 = /^[0-9a-f]{64}$/;
/** Código con que S3 y MinIO dicen que una versión no tiene retención (probado contra MinIO en almacen.test.ts). */
const SIN_RETENCION = "NoSuchObjectLockConfiguration";

/** Solo usa endpoint, región y credencial: el almacén de anclas arma el suyo con su propia configuración. */
export function crearClienteS3(config: Pick<ConfiguracionArchivos, "endpoint" | "region" | "credenciales">): S3Client {
  return new S3Client({
    region: config.region,
    ...(config.endpoint ? { endpoint: config.endpoint, forcePathStyle: true } : {}),
    ...(config.credenciales ? { credentials: config.credenciales } : {}),
    maxAttempts: 3,
    requestHandler: { connectionTimeout: 5_000, requestTimeout: 30_000 },
  });
}

const huellaNoCoincide = (clave: string) =>
  new ErrorDeDominio({
    codigo: "huella-no-coincide",
    titulo: "El archivo no coincide con su huella",
    estado: 500,
    detalle: `El contenido de ${clave} no coincide con la huella SHA-256 registrada al subirlo`,
  });

const sinHuella = (clave: string) =>
  new ErrorDeDominio({
    codigo: "archivo-sin-huella",
    titulo: "El archivo no tiene huella registrada",
    estado: 500,
    detalle: `${clave} no tiene la huella SHA-256 que el almacén registra al subir: no lo subió el almacén`,
  });

/**
 * `cliente`: un S3 ya armado (en los tests, uno que simula una falla puntual). Por omisión, uno con `config`.
 * `versionesPorPagina`: tope de entradas por página de `versionesDe` (por omisión, el de S3).
 */
export function crearAlmacen(
  config: ConfiguracionArchivos,
  reloj: Reloj = relojDelSistema,
  cliente?: S3Client,
  { versionesPorPagina }: OpcionesDelAlmacen = {},
): AlmacenS3 {
  const s3 = cliente ?? crearClienteS3(config);
  const Bucket = config.bucket;
  // Redondeado hacia arriba al segundo: S3 guarda la fecha con esa precisión y nunca se acorta.
  const retencionMinimaDesde = (desde: Date) =>
    new Date(Math.ceil((desde.getTime() + config.retencionDias * DIA_MS) / 1000) * 1000);

  // GetObjectRetention de una versión exacta: `undefined` solo si S3 dice que no tiene. Cualquier otra falla lanza.
  const retencionDe = (clave: string, version: string, signal?: AbortSignal) =>
    s3.send(new GetObjectRetentionCommand({ Bucket, Key: clave, VersionId: version }), { abortSignal: signal }).then(
      ({ Retention }) => {
        if (!Retention) return undefined;
        const { Mode, RetainUntilDate } = Retention;
        if (!(Mode === "COMPLIANCE" || Mode === "GOVERNANCE") || !RetainUntilDate)
          throw new Error(`El bucket ${Bucket} devolvió una retención incompleta de ${clave} (versión ${version})`);
        return { modo: Mode, hasta: RetainUntilDate };
      },
      (error: unknown) => {
        if (error instanceof Error && error.name === SIN_RETENCION) return undefined;
        throw error;
      },
    );

  return {
    async prepararBucket() {
      await asegurarBucketConBloqueo(s3, Bucket);
    },

    async subir({ clave, tipo, contenido }, { signal } = {}) {
      validarClaveComun(clave);
      validarArchivo({ tipo, contenido }, config);
      // Con el plazo vencido no se manda nada (el SDK también corta el pedido en marcha y sus reintentos).
      signal?.throwIfAborted();
      const tipoValido = tipo as TipoArchivo;
      const digesto = createHash("sha256").update(contenido).digest();
      const huella = digesto.toString("hex");
      const bloqueadoHasta = retencionMinimaDesde(reloj.ahora());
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
          { abortSignal: signal },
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
      validarClaveComun(clave);
      // Sin esto, GetObject saldría con un VersionId vacío: una versión vacía es un error del llamador, no un 404.
      validarVersion(version);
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
      validarClaveComun(clave);
      return firmarUrl(s3, Bucket, { clave, version, expiraEnSegundos });
    },

    retencionMinimaDesde,

    // Sin VersionId: como `subir` escribe con IfNoneMatch "*", una clave del almacén tiene a lo sumo una versión.
    async consultar(clave) {
      validarClaveComun(clave);
      const cabecera = await cabeceraDelObjeto(s3, Bucket, { clave });
      if (!cabecera) return null;
      const huella = cabecera.Metadata?.[META_HUELLA];
      if (!huella || !HUELLA_SHA256.test(huella)) throw sinHuella(clave);
      const version = cabecera.VersionId;
      if (!version) throw new Error(`El bucket ${Bucket} no devolvió versión de ${clave}: ¿tiene bloqueo de objetos?`);
      if (!cabecera.LastModified)
        throw new Error(`El bucket ${Bucket} no devolvió LastModified de ${clave} (versión ${version})`);
      // No se toma de HeadObject: omite el modo y la fecha tanto si la versión no tiene retención como si la
      // credencial no tiene s3:GetObjectRetention. GetObjectRetention distingue los dos casos.
      const retencion = await retencionDe(clave, version);
      return {
        clave,
        version,
        huella,
        tipo: cabecera.ContentType ?? "",
        tamano: cabecera.ContentLength ?? 0,
        modoBloqueo: retencion?.modo ?? null,
        bloqueadoHasta: retencion?.hasta ?? null,
        modificadoEn: cabecera.LastModified,
      };
    },

    // Prefijo exacto y filtro por clave igual: el prefijo también trae las claves que empiezan con esta (`acta.pdf.1`).
    async versionesDe(clave, { signal } = {}) {
      validarClaveComun(clave);
      const listadas: { clave: string; version: string; modificado: Date; ultima: boolean; marcaDeBorrado: boolean }[] =
        [];
      try {
        for await (const pagina of paginasDeVersiones(s3, Bucket, {
          Prefix: clave,
          porPagina: versionesPorPagina,
          signal,
        })) {
          const entradas = [
            ...(pagina.Versions ?? []).map((v) => ({ ...v, marcaDeBorrado: false })),
            ...(pagina.DeleteMarkers ?? []).map((v) => ({ ...v, marcaDeBorrado: true })),
          ];
          for (const { Key, VersionId, LastModified, IsLatest, marcaDeBorrado } of entradas) {
            // Sin clave no se sabe si la entrada es de esta clave o de una vecina: cortar ahí perdería en silencio las
            // versiones de las páginas siguientes (como en anclas.listar, es un error del almacén).
            if (!Key) throw new Error(`El bucket ${Bucket} listó una versión sin clave al buscar ${clave}`);
            if (Key !== clave) continue;
            if (!VersionId || !LastModified) {
              throw new Error(`El bucket ${Bucket} listó una versión de ${clave} sin VersionId o LastModified`);
            }
            // Antes de sumarla y antes de leer retenciones: se corta el listado (no se pide la página siguiente) y nunca
            // se devuelve una lista truncada.
            if (listadas.length >= MAXIMO_DE_VERSIONES_POR_CLAVE) throw versionesExcedidas(clave, Bucket);
            listadas.push({
              clave,
              version: VersionId,
              modificado: LastModified,
              ultima: IsLatest === true,
              marcaDeBorrado,
            });
          }
          // S3 lista por clave en orden: la clave exacta es la primera de su prefijo, así que una clave distinta en la
          // página quiere decir que ya no quedan versiones de esta y no hace falta recorrer las vecinas.
          const claves = [...(pagina.Versions ?? []), ...(pagina.DeleteMarkers ?? [])].map((v) => v.Key);
          if (claves.some((k) => k !== clave)) break;
        }
      } catch (error) {
        if (error instanceof Error && error.name === "NoSuchBucket") {
          throw new Error(
            `El bucket ${Bucket} no existe: revisá ARCHIVOS_S3_BUCKET o corré prepararBucket al desplegar`,
            {
              cause: error,
            },
          );
        }
        throw error;
      }
      // Una por una, en el orden del listado: son pocas por clave (subir escribe una sola vez y el tope las acota). En
      // serie y no concurrente porque la medición quedó lejos del umbral (UMBRAL_DE_LA_LECTURA_EN_SERIE_MS).
      const encontradas: VersionDeClave[] = [];
      for (const { marcaDeBorrado, ...base } of listadas) {
        if (marcaDeBorrado) {
          encontradas.push({ ...base, marcaDeBorrado: true });
          continue;
        }
        signal?.throwIfAborted();
        const retencion = await retencionDe(clave, base.version, signal).then(
          (leida): RetencionDeVersion => (leida ? { estado: "bloqueada", ...leida } : { estado: "sin-retencion" }),
          (error: unknown): RetencionDeVersion => {
            // Sin s3:GetObjectRetention: la versión existe, pero su retención no se puede leer. Se dice, no se supone.
            if (estadoHttp(error) === 403 && (error as Error).name === "AccessDenied") return { estado: "sin-permiso" };
            throw error;
          },
        );
        encontradas.push({ ...base, marcaDeBorrado: false, retencion });
      }
      return encontradas;
    },
  };
}
