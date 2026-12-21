// Almacén de anclas de la cadena de auditoría (ADR 0021; técnico 9.1.4: registros inalterables y auditables por la
// CNRT). Los anclajes `{ secuencia, huella }` que publica `anclarCabeza()` van a un bucket propio con bloqueo
// COMPLIANCE: los escribe solo el worker y los lee la API. El almacén no crea ni prepara el bucket (ADR 0021, punto 2):
// las credenciales de la aplicación no tienen `s3:ListBucket`, `s3:CreateBucket` ni
// `s3:GetBucketObjectLockConfiguration` sobre él; crearlo y comprobar su bloqueo es del administrador (T1-289). Sus
// únicas operaciones de S3 son ListObjectVersions, GetObject con `VersionId` y PutObject con su retención.
// Decidir qué es manipulación (marcas de borrado, segundas versiones, claves no canónicas) es de `@crm/auditoria`
// (T1-288): este almacén lista todo lo que hay bajo el prefijo, sin filtrar ni resumir.
import { createHash } from "node:crypto";
import { GetObjectCommand, PutObjectCommand, type S3Client } from "@aws-sdk/client-s3";
import { ErrorDeDominio, noEncontrado, type Reloj, relojDelSistema } from "@crm/nucleo";
import { crearClienteS3 } from "./almacen.ts";
import { type ConfiguracionArchivos, RETENCION_PREDETERMINADA_DIAS } from "./configuracion.ts";
import { estadoHttp, paginasDeVersiones, TopeDePaginasExcedido } from "./s3.ts";
import { PREFIJO_ANCLAS, validarVersion } from "./validacion.ts";

// Contrato 24.3.3: conservar todo durante la concesión y 10 años desde la terminación.
/**
 * Retención de cada anclaje, fija en el código (ADR 0021, punto 7): no se lee de `ARCHIVOS_RETENCION_DIAS` ni de
 * ninguna variable de entorno, porque un valor corto dejaría vencer un anclaje antes de tiempo. Es la misma que la
 * retención por omisión del almacén común (la concesión más 10 años); en COMPLIANCE se puede extender, nunca acortar.
 */
export const RETENCION_DE_ANCLAS_DIAS = RETENCION_PREDETERMINADA_DIAS;

/** Un anclaje son unos 100 bytes: algo mucho mayor no es un anclaje y se rechaza sin leerlo entero. */
export const TAMANO_MAXIMO_DE_ANCLA = 1024;

/** Lo más que S3 devuelve en una página de ListObjectVersions, pida lo que pida `MaxKeys`. */
const VERSIONES_POR_PAGINA_DE_S3 = 1000;

/**
 * Versiones que puede llegar a tener el bucket de anclas, con margen. `@crm/auditoria` publica un anclaje por período
 * fijo de un día (`PERIODO_DE_ANCLAJE_MS`, T1-288; se cita y no se importa: este paquete no depende de
 * `@crm/auditoria`) y el bucket los guarda durante la concesión más 10 años (contrato 24.3.3,
 * `RETENCION_DE_ANCLAS_DIAS`): a lo sumo un anclaje por día de retención. El margen de 4 cubre lo que no es un
 * anclaje canónico y igual se lista: marcas de borrado, segundas versiones escritas sin `If-None-Match` y claves no
 * canónicas (ADR 0021, punto 1), y anclajes más seguidos que uno por día.
 */
const VERSIONES_ESPERABLES_DE_ANCLAS = RETENCION_DE_ANCLAS_DIAS * 4;

/**
 * Tope de páginas de `listar` (T1-309): las versiones esperables divididas por las versiones por página, redondeado
 * hacia arriba. Con un `versionesPorPagina` menor que el de S3, el tope se calcula con ese valor (hacen falta más
 * páginas para lo mismo); con uno mayor, con el de S3, que nunca da más de 1000.
 */
export function maximoDePaginasDeAnclas(versionesPorPagina: number = VERSIONES_POR_PAGINA_DE_S3): number {
  const pedidas = Number.isFinite(versionesPorPagina) ? Math.floor(versionesPorPagina) : VERSIONES_POR_PAGINA_DE_S3;
  const porPagina = Math.max(1, Math.min(pedidas, VERSIONES_POR_PAGINA_DE_S3));
  return Math.ceil(VERSIONES_ESPERABLES_DE_ANCLAS / porPagina);
}

/**
 * Pasado este tope de páginas, `listar` lanza en vez de seguir: un servidor o un proxy que inventa un marcador distinto
 * en cada página (con `IsTruncated`) no se corta con los marcadores vistos, y sin `signal` el listado no tendría fin
 * ni cota de memoria. Con las páginas de S3 (1000 versiones) son 88.
 */
export const MAXIMO_DE_PAGINAS_DE_ANCLAS = maximoDePaginasDeAnclas();

/**
 * Código del error de `listar` al pasar el tope de páginas (T1-325). Es un `Error` común con la propiedad `codigo`, no
 * un `ErrorDeDominio`: un `ErrorDeDominio` llega a la respuesta HTTP y este mensaje nombra el bucket (los errores del
 * bucket no salen al cliente, `@crm/nucleo` errores.ts). Distingue el tope de una caída del almacén: un prefijo de
 * anclas inundado de versiones, o un servidor que inventa un marcador en cada página, es señal de manipulación del
 * bucket (ADR 0021, punto 1; técnico 9.1.4), no de indisponibilidad. `@crm/auditoria` no depende de este paquete y lo
 * reconoce por esta marca, sin importar la clase (T1-326).
 */
export const CODIGO_DE_ANCLAS_EXCEDIDAS = "anclas-excedidas";

/** El error de `listar` al pasar el tope de páginas: un `Error` común marcado con `CODIGO_DE_ANCLAS_EXCEDIDAS`. */
export type ErrorDeAnclasExcedidas = Error & { readonly codigo: typeof CODIGO_DE_ANCLAS_EXCEDIDAS };

/** Reconoce el error de `listar` al pasar el tope de páginas por su marca (un `ErrorDeDominio` nunca lo es). */
export function esErrorDeAnclasExcedidas(error: unknown): error is ErrorDeAnclasExcedidas {
  return (
    error instanceof Error &&
    !(error instanceof ErrorDeDominio) &&
    (error as { codigo?: unknown }).codigo === CODIGO_DE_ANCLAS_EXCEDIDAS
  );
}

function anclasExcedidas(tope: TopeDePaginasExcedido): ErrorDeAnclasExcedidas {
  return Object.assign(
    new Error(
      `El bucket de anclas ${tope.bucket} pasó el tope de ${tope.maximoDePaginas} páginas del listado sin terminar: más versiones de las que puede tener, o un servidor que no termina el listado`,
      { cause: tope },
    ),
    { codigo: CODIGO_DE_ANCLAS_EXCEDIDAS } as const,
  );
}

/** ADR 0021, punto 1: la única forma canónica de la clave de un anclaje. */
const CLAVE_CANONICA = /^auditoria\/anclas\/(0|[1-9][0-9]*)\.json$/;
/** ADR 0021, punto 3: la huella es un SHA-256 en hexadecimal en minúsculas. */
const HUELLA = /^[0-9a-f]{64}$/;
const DIA_MS = 24 * 60 * 60 * 1000;

/** Bucket, endpoint y credencial propios: nunca los de evidencias (ADR 0021, punto 2). */
export type ConfiguracionAnclas = Pick<ConfiguracionArchivos, "endpoint" | "region" | "bucket" | "credenciales">;

/**
 * Lee la configuración del almacén de anclas:
 * - `ARCHIVOS_ANCLAS_S3_BUCKET` (obligatoria): el bucket dedicado, distinto de `ARCHIVOS_S3_BUCKET`.
 * - `ARCHIVOS_ANCLAS_S3_ACCESS_KEY_ID` y `ARCHIVOS_ANCLAS_S3_SECRET_ACCESS_KEY` (juntas): la credencial propia. Sin
 *   ellas, la cadena estándar del SDK; nunca la credencial de evidencias.
 * - `ARCHIVOS_ANCLAS_S3_ENDPOINT` y `ARCHIVOS_ANCLAS_S3_REGION`: si faltan, las del almacén común
 *   (`ARCHIVOS_S3_ENDPOINT`, `ARCHIVOS_S3_REGION`), que no son secretas.
 * La retención no se configura: es `RETENCION_DE_ANCLAS_DIAS`.
 */
export function configuracionDeAnclasDesdeEntorno(entorno: Record<string, string | undefined>): ConfiguracionAnclas {
  const bucket = entorno.ARCHIVOS_ANCLAS_S3_BUCKET;
  if (!bucket) throw new Error("Falta ARCHIVOS_ANCLAS_S3_BUCKET");
  if (bucket === entorno.ARCHIVOS_S3_BUCKET) {
    throw new Error("ARCHIVOS_ANCLAS_S3_BUCKET tiene que ser un bucket distinto del de evidencias (ADR 0021)");
  }
  const accessKeyId = entorno.ARCHIVOS_ANCLAS_S3_ACCESS_KEY_ID;
  const secretAccessKey = entorno.ARCHIVOS_ANCLAS_S3_SECRET_ACCESS_KEY;
  if (Boolean(accessKeyId) !== Boolean(secretAccessKey)) {
    throw new Error("ARCHIVOS_ANCLAS_S3_ACCESS_KEY_ID y ARCHIVOS_ANCLAS_S3_SECRET_ACCESS_KEY van juntas");
  }
  return {
    endpoint: entorno.ARCHIVOS_ANCLAS_S3_ENDPOINT || entorno.ARCHIVOS_S3_ENDPOINT || undefined,
    region: entorno.ARCHIVOS_ANCLAS_S3_REGION || entorno.ARCHIVOS_S3_REGION || "us-east-1",
    bucket,
    credenciales: accessKeyId && secretAccessKey ? { accessKeyId, secretAccessKey } : undefined,
  };
}

/** Una versión o una marca de borrado bajo `auditoria/anclas/`, tal como la lista S3. */
export type VersionDeAncla = {
  clave: string;
  version: string;
  marcaDeBorrado: boolean;
  /** El `LastModified` que da el servidor S3. */
  modificado: Date;
};

export type AnclaLeida = {
  clave: string;
  version: string;
  /** Los bytes tal cual: validar el esquema es de `leerAnclajes()` (T1-288). */
  contenido: Uint8Array;
  modificado: Date;
};

export type AnclaPublicada = {
  clave: string;
  version: string;
  secuencia: number;
  huella: string;
  modoBloqueo: "COMPLIANCE";
  bloqueadoHasta: Date;
};

/** El plazo de cada pedido lo pone la composición (ADR 0021, punto 5): si vence, la operación se corta y lanza. */
export type OpcionesDePedido = { signal?: AbortSignal };

export type AlmacenDeAnclas = {
  /**
   * Todas las versiones y marcas de borrado del prefijo, paginando hasta el final, sin filtrar. Lanza al pasar
   * `MAXIMO_DE_PAGINAS_DE_ANCLAS` (o el tope de `maximoDePaginasDeAnclas(versionesPorPagina)`), con un `Error` común
   * de código `CODIGO_DE_ANCLAS_EXCEDIDAS` (T1-325; se reconoce con `esErrorDeAnclasExcedidas`).
   */
  listar(opciones?: OpcionesDePedido): Promise<VersionDeAncla[]>;
  /** Una versión exacta por su `VersionId`, nunca la última de la clave. Solo claves canónicas. */
  leer(referencia: { clave: string; version: string }, opciones?: OpcionesDePedido): Promise<AnclaLeida>;
  /** Escribe `{ secuencia, huella }` en `auditoria/anclas/<secuencia>.json`, sin reemplazar una clave existente. */
  publicar(ancla: { secuencia: number; huella: string }, opciones?: OpcionesDePedido): Promise<AnclaPublicada>;
};

/** La clave canónica de la secuencia (ADR 0021, punto 1). Lanza `ancla-invalida` si no es un entero seguro ≥ 0. */
export function claveDeAncla(secuencia: number): string {
  validarSecuencia(secuencia);
  return `${PREFIJO_ANCLAS}${secuencia}.json`;
}

const anclaInvalida = (campo: string, mensaje: string) =>
  new ErrorDeDominio({
    codigo: "ancla-invalida",
    titulo: "Anclaje inválido",
    estado: 400,
    detalle: "El anclaje no cumple el esquema { secuencia, huella } (ADR 0021, punto 3)",
    errores: [{ campo, mensaje }],
  });

function validarSecuencia(secuencia: unknown): asserts secuencia is number {
  if (typeof secuencia !== "number" || !Number.isSafeInteger(secuencia) || secuencia < 0) {
    throw anclaInvalida("secuencia", "Entero seguro mayor o igual a 0");
  }
}

/**
 * ADR 0021, punto 3: el cuerpo de un anclaje es exactamente `{ secuencia, huella }`, con `secuencia` entero seguro
 * ≥ 0 y `huella` de 64 caracteres hex en minúsculas, sin otra propiedad. Repite la regla de `leerAnclajes()` (T1-288)
 * porque este paquete no importa `@crm/auditoria`: un anclaje fuera del esquema quedaría en COMPLIANCE para siempre.
 */
function validarCuerpo(cuerpo: Record<string, unknown>): void {
  const propiedades = Object.keys(cuerpo).sort();
  if (propiedades.length !== 2 || propiedades[0] !== "huella" || propiedades[1] !== "secuencia") {
    throw anclaInvalida("ancla", "Solo secuencia y huella");
  }
  validarSecuencia(cuerpo.secuencia);
  if (typeof cuerpo.huella !== "string" || !HUELLA.test(cuerpo.huella)) {
    throw anclaInvalida("huella", "SHA-256 de 64 caracteres hex en minúsculas");
  }
}

function validarClaveDeAncla(clave: string): void {
  const coincide = typeof clave === "string" ? CLAVE_CANONICA.exec(clave) : null;
  if (!coincide || !Number.isSafeInteger(Number(coincide[1]))) {
    throw new ErrorDeDominio({
      codigo: "clave-de-ancla-invalida",
      titulo: "Clave de anclaje inválida",
      estado: 400,
      detalle: "La clave de un anclaje es auditoria/anclas/<secuencia>.json, en su forma canónica",
      errores: [{ campo: "clave", mensaje: "Formato inválido" }],
    });
  }
}

const anclaYaPublicada = (clave: string) =>
  new ErrorDeDominio({
    codigo: "ancla-ya-publicada",
    titulo: "El anclaje ya está publicado",
    estado: 409,
    detalle: `Ya existe ${clave}: un anclaje no se reemplaza`,
  });

const anclaDemasiadoGrande = (clave: string) =>
  new ErrorDeDominio({
    codigo: "ancla-demasiado-grande",
    titulo: "El objeto es demasiado grande para ser un anclaje",
    estado: 500,
    detalle: `${clave} supera los ${TAMANO_MAXIMO_DE_ANCLA} bytes de un anclaje`,
  });

/**
 * Códigos con los que S3 dice que la clave o la versión no existen en un bucket que sí existe. `NoSuchBucket` también
 * llega con 404, pero es un error de configuración del almacén (ADR 0021, punto 3: anclajes no disponibles), no un
 * anclaje que falta.
 */
const ANCLA_INEXISTENTE = new Set(["NoSuchKey", "NoSuchVersion"]);

/**
 * Envuelve un `NoSuchBucket` en un error que nombra el bucket y la variable, y el tope de páginas del listado en el
 * error con código `anclas-excedidas` (T1-325); cualquier otro error sale tal cual.
 */
function errorDelBucket(error: unknown, Bucket: string): unknown {
  if (error instanceof TopeDePaginasExcedido) return anclasExcedidas(error);
  if (error instanceof Error && error.name === "NoSuchBucket") {
    return new Error(
      `El bucket de anclas ${Bucket} no existe: revisá ARCHIVOS_ANCLAS_S3_BUCKET (lo crea su administrador)`,
      { cause: error },
    );
  }
  return error;
}

/** Corta antes de mandar nada si el plazo ya venció (el SDK también corta un pedido en marcha). */
function exigirPlazo(signal: AbortSignal | undefined): void {
  signal?.throwIfAborted();
}

/** Lee el cuerpo de a trozos y se corta al pasar el tope, sin juntar el objeto entero en memoria. */
async function leerConTope(
  cuerpo: AsyncIterable<Uint8Array>,
  clave: string,
  signal: AbortSignal | undefined,
): Promise<Uint8Array> {
  const trozos: Uint8Array[] = [];
  let leidos = 0;
  for await (const trozo of cuerpo) {
    exigirPlazo(signal);
    leidos += trozo.length;
    // Salir del for await cierra el flujo (y la conexión) sin bajar el resto.
    if (leidos > TAMANO_MAXIMO_DE_ANCLA) throw anclaDemasiadoGrande(clave);
    trozos.push(trozo);
  }
  return Buffer.concat(trozos);
}

export type OpcionesDelAlmacenDeAnclas = {
  /** Cliente S3 ya armado (en los tests, uno que registra los comandos). Por omisión, uno con `config`. */
  cliente?: S3Client;
  reloj?: Reloj;
  /** Tope de entradas por página de ListObjectVersions (S3 admite hasta 1000). */
  versionesPorPagina?: number;
};

export function crearAlmacenDeAnclas(
  config: ConfiguracionAnclas,
  { cliente, reloj = relojDelSistema, versionesPorPagina }: OpcionesDelAlmacenDeAnclas = {},
): AlmacenDeAnclas {
  const s3 = cliente ?? crearClienteS3(config);
  const Bucket = config.bucket;

  return {
    // ADR 0021, punto 1: se listan las versiones, no las claves, porque el bloqueo protege versiones.
    async listar({ signal } = {}) {
      const encontradas: VersionDeAncla[] = [];
      try {
        for await (const pagina of paginasDeVersiones(s3, Bucket, {
          Prefix: PREFIJO_ANCLAS,
          porPagina: versionesPorPagina,
          maximoDePaginas: maximoDePaginasDeAnclas(versionesPorPagina),
          signal,
        })) {
          const entradas = [
            ...(pagina.Versions ?? []).map((v) => ({ ...v, marcaDeBorrado: false })),
            ...(pagina.DeleteMarkers ?? []).map((v) => ({ ...v, marcaDeBorrado: true })),
          ];
          for (const { Key, VersionId, LastModified, marcaDeBorrado } of entradas) {
            if (!Key || !VersionId || !LastModified) {
              throw new Error(`El bucket ${Bucket} listó una versión sin clave, VersionId o LastModified`);
            }
            encontradas.push({ clave: Key, version: VersionId, marcaDeBorrado, modificado: LastModified });
          }
        }
      } catch (error) {
        throw errorDelBucket(error, Bucket);
      }
      return encontradas;
    },

    async leer({ clave, version }, { signal } = {}) {
      validarClaveDeAncla(clave);
      // Sin esto, GetObject saldría sin VersionId y leería la última versión de la clave.
      validarVersion(version);
      exigirPlazo(signal);
      const respuesta = await s3
        .send(new GetObjectCommand({ Bucket, Key: clave, VersionId: version }), { abortSignal: signal })
        .catch((error: unknown) => {
          // 405: el VersionId es de una marca de borrado (no tiene contenido); para quien lee, no hay anclaje ahí.
          // De los 404, solo la clave o la versión inexistentes: un bucket que no existe es un error del almacén.
          const inexistente = error instanceof Error && ANCLA_INEXISTENTE.has(error.name);
          if (inexistente || estadoHttp(error) === 405) throw noEncontrado("Anclaje", `${clave}@${version}`);
          throw errorDelBucket(error, Bucket);
        });
      const cuerpo = respuesta.Body as AsyncIterable<Uint8Array> & { destroy?: () => void };
      if (respuesta.ContentLength !== undefined && respuesta.ContentLength > TAMANO_MAXIMO_DE_ANCLA) {
        cuerpo?.destroy?.();
        throw anclaDemasiadoGrande(clave);
      }
      if (respuesta.VersionId !== version || !respuesta.LastModified || !cuerpo) {
        cuerpo?.destroy?.();
        throw new Error(`El bucket ${Bucket} no devolvió la versión ${version} de ${clave} con su LastModified`);
      }
      const contenido = await leerConTope(cuerpo, clave, signal);
      return { clave, version, contenido, modificado: respuesta.LastModified };
    },

    async publicar({ secuencia, huella }, { signal } = {}) {
      // El cuerpo lo arma el almacén y se valida antes de tocar S3 (ADR 0021, puntos 2 y 3).
      const ancla = { secuencia, huella };
      validarCuerpo(ancla);
      const clave = claveDeAncla(secuencia);
      const contenido = Buffer.from(JSON.stringify(ancla));
      // Redondeado hacia arriba al segundo: S3 guarda la fecha con esa precisión y nunca se acorta.
      const bloqueadoHasta = new Date(
        Math.ceil((reloj.ahora().getTime() + RETENCION_DE_ANCLAS_DIAS * DIA_MS) / 1000) * 1000,
      );
      exigirPlazo(signal);
      try {
        const respuesta = await s3.send(
          new PutObjectCommand({
            Bucket,
            Key: clave,
            Body: contenido,
            ContentType: "application/json",
            ContentLength: contenido.length,
            ChecksumSHA256: createHash("sha256").update(contenido).digest("base64"),
            // ADR 0021, punto 2: no reemplaza una clave existente. La condición la pone el cliente y el bucket no la
            // exige: la defensa que no depende de quién escribe es la lectura por versiones (punto 1).
            IfNoneMatch: "*",
            // En un bucket sin bloqueo, S3 rechaza estos encabezados y no deja objeto.
            ObjectLockMode: "COMPLIANCE",
            ObjectLockRetainUntilDate: bloqueadoHasta,
          }),
          { abortSignal: signal },
        );
        if (!respuesta.VersionId)
          throw new Error(`El bucket ${Bucket} no devolvió versión: ¿tiene bloqueo de objetos?`);
        return { clave, version: respuesta.VersionId, secuencia, huella, modoBloqueo: "COMPLIANCE", bloqueadoHasta };
      } catch (error) {
        // 412: la clave ya existe. AWS responde 409 ConditionalRequestConflict si otra escritura condicional de la
        // misma clave está en curso: tampoco se reemplaza.
        const conflictoCondicional =
          estadoHttp(error) === 409 && (error as Error).name === "ConditionalRequestConflict";
        if (estadoHttp(error) === 412 || conflictoCondicional) throw anclaYaPublicada(clave);
        throw errorDelBucket(error, Bucket);
      }
    },
  };
}
