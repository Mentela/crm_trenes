// Almacén de archivos y evidencias sobre S3 con bloqueo de objetos (ADR 0002).
// Técnico 17.2.2 y anexo IV 7: órdenes de servicio y pruebas documentales inalterables. Cada versión queda en
// modo COMPLIANCE hasta la fecha de retención: nadie, ni la cuenta raíz, la puede borrar, sobrescribir ni acortar.
// El almacén no guarda metadatos de negocio: cada módulo registra clave, versión y huella en su propio esquema.
import { createHash } from "node:crypto";
import { GetObjectCommand, PutObjectCommand, S3Client } from "@aws-sdk/client-s3";
import { conflicto, ErrorDeDominio, noEncontrado, type Reloj, relojDelSistema } from "@crm/nucleo";
import type { ConfiguracionArchivos } from "./configuracion.ts";
import { asegurarBucketConBloqueo, cabeceraDelObjeto, estadoHttp, firmarUrl } from "./s3.ts";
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

/** Lo que el almacén sabe de un archivo que llegó, sin bajar su contenido. */
export type ArchivoConsultado = {
  clave: string;
  version: string;
  /** SHA-256 registrado por `subir` al guardarlo (no se recalcula: para eso está `leer`). */
  huella: string;
  tipo: string;
  tamano: number;
};

export type Almacen = {
  /** Crea el bucket con bloqueo de objetos si no existe y se niega a seguir si existe sin bloqueo. */
  prepararBucket(): Promise<void>;
  subir(entrada: { clave: string; tipo: string; contenido: Uint8Array }): Promise<ArchivoGuardado>;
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

/** El almacén real: siempre trae `consultar`. */
export type AlmacenS3 = Almacen & { consultar(clave: string): Promise<ArchivoConsultado | null> };

const DIA_MS = 24 * 60 * 60 * 1000;
const META_HUELLA = "sha256";
const HUELLA_SHA256 = /^[0-9a-f]{64}$/;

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

export function crearAlmacen(config: ConfiguracionArchivos, reloj: Reloj = relojDelSistema): AlmacenS3 {
  const s3 = crearClienteS3(config);
  const Bucket = config.bucket;

  return {
    async prepararBucket() {
      await asegurarBucketConBloqueo(s3, Bucket);
    },

    async subir({ clave, tipo, contenido }) {
      validarClaveComun(clave);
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

    // Sin VersionId: como `subir` escribe con IfNoneMatch "*", una clave del almacén tiene a lo sumo una versión.
    async consultar(clave) {
      validarClaveComun(clave);
      const cabecera = await cabeceraDelObjeto(s3, Bucket, { clave });
      if (!cabecera) return null;
      const huella = cabecera.Metadata?.[META_HUELLA];
      if (!huella || !HUELLA_SHA256.test(huella)) throw sinHuella(clave);
      if (!cabecera.VersionId)
        throw new Error(`El bucket ${Bucket} no devolvió versión de ${clave}: ¿tiene bloqueo de objetos?`);
      return {
        clave,
        version: cabecera.VersionId,
        huella,
        tipo: cabecera.ContentType ?? "",
        tamano: cabecera.ContentLength ?? 0,
      };
    },
  };
}
