// El historial de la clave de cada PDF que nombra el inventario inicial: el del acta (`archivo_version`) y la constancia
// de cada comunicación (`constancia_version`) (T1-356; REQ-BIE-006; contrato 5.4.2 y 34.3; ADR 0002 y 0017).
//
// `subir` escribe una sola vez por clave, en COMPLIANCE: una clave sana tiene una versión, la que registró la fila, y
// ninguna marca de borrado. Quien borra el PDF y lo vuelve a subir, aun con los mismos bytes, no toca la versión
// registrada (`almacen.leer` la sigue leyendo bien): deja la marca y la versión nueva encima. La conciliación (T1-354) lo
// ve en las intenciones que no terminaron; una `asentada` no la vuelve a mirar, así que lo mira la verificación.
import { type AlmacenS3, esErrorDeVersionesExcedidas, MAXIMO_DE_VERSIONES_POR_CLAVE } from "@crm/archivos";
import { ErrorDeDominio } from "@crm/nucleo";
import { type OtraEntrada, otrasEntradas } from "./conciliacionDePdfsDelActa.ts";
import { ErrorDelAlmacen } from "./errorDelAlmacen.ts";
import type { ArchivoGuardadoDelActa, MotivoDelContenido } from "./evidencias.ts";

/** Por qué el historial de una clave no es el de una evidencia sana. Los nombres son los de la conciliación (T1-354). */
export type MotivoDeManipulacion =
  /** La marca de borrado está encima: hoy la clave «no existe», aunque la versión siga retenida. */
  | "borrada-con-retencion"
  /** Hay una marca de borrado y otra versión encima: alguien lo borró y lo volvió a subir. */
  | "re-subida-despues-de-un-borrado"
  | "otras-versiones-en-la-clave"
  /** La versión que registró la fila no está en la clave (o la clave no tiene ninguna). */
  | "no-esta-la-version-registrada"
  /** Más de `MAXIMO_DE_VERSIONES_POR_CLAVE` entradas: `versionesDe` no las lista truncadas. */
  | "demasiadas-versiones";

/** Una clave manipulada, con lo que se vio en su historial (nunca el contenido). */
export type Manipulacion = {
  motivo: MotivoDeManipulacion;
  /** En palabras, para el detalle de la respuesta: sin la clave ni las versiones, que van en el log y la auditoría. */
  problema: string;
  clave: string;
  registrada: { version: string; modificado: Date | null };
  /** La versión o la marca que hoy está encima de la clave; `null` si no se sabe. */
  versionVigente: string | null;
  /** Las entradas de la clave que no son la registrada; `null` si no se listaron (`demasiadas-versiones`). */
  historial: OtraEntrada[] | null;
};

/** La manipulación de un PDF del inventario: de qué documento es (`aii_…` o `chi_…`). */
export type ManipulacionDeUnPdf = Manipulacion & {
  comprobado: "pdf-del-acta" | "constancia-de-envio";
  documentoId: string;
};

/** El almacén no deja ver el historial de la clave: no se sabe si es sana, y así se informa (sin nombrar la clave). */
export type HistorialSinPermiso = { motivo: "sin-permiso"; problema: string };

/** Un PDF del inventario cuyo historial no se pudo mirar, para la alerta y la auditoría. */
export type PdfSinVerificar = {
  comprobado: ManipulacionDeUnPdf["comprobado"];
  documentoId: string;
  clave: string;
  version: string;
  motivo: "sin-permiso";
};

/** Un PDF del inventario cuyo contenido no es el registrado, para la alerta y la auditoría. */
export type PdfAlterado = Omit<PdfSinVerificar, "motivo"> & { motivo: MotivoDelContenido };

/**
 * Un PDF que miró una verificación que terminó, con su clave y su versión y lo que no coincidió contra el almacén
 * (`motivos`, vacío si está sano). Va solo en la auditoría: la respuesta no nombra la clave ni la versión.
 */
export type PdfVerificado = Omit<PdfSinVerificar, "motivo"> & {
  motivos: (MotivoDelContenido | MotivoDeManipulacion | "sin-permiso")[];
};

/** El log de la verificación (el de la solicitud): `error` para las alertas. */
export type LogDeLaVerificacion = { error(objeto: object, mensaje?: string): void };

/** La clave no es del almacén común: viene de una fila reescrita y ya lo informa `contenidoContraElAlmacen`. */
const CLAVES_INVALIDAS = new Set(["clave-invalida", "clave-de-otro-almacen"]);

/**
 * Si S3 rechazó el pedido por falta de permiso: 403 `AccessDenied`, el mismo criterio con que `versionesDe` reconoce la
 * retención `sin-permiso` (`@crm/archivos`). Una firma o una credencial inválidas también dan 403 y no entran: ahí no
 * falta un permiso, no anda el almacén.
 */
const esFaltaDePermiso = (error: unknown): boolean =>
  error instanceof Error &&
  error.name === "AccessDenied" &&
  (error as { $metadata?: { httpStatusCode?: unknown } }).$metadata?.httpStatusCode === 403;

const enPalabras = (motivo: Exclude<MotivoDeManipulacion, "demasiadas-versiones">): string => {
  switch (motivo) {
    case "borrada-con-retencion":
      return "se borró: tiene una marca de borrado encima de su versión retenida";
    case "re-subida-despues-de-un-borrado":
      return "se borró y se volvió a subir: tiene una marca de borrado y otra versión";
    case "otras-versiones-en-la-clave":
      return "se escribió más de una vez: tiene otras versiones además de la registrada";
    case "no-esta-la-version-registrada":
      return "el almacén no tiene la versión registrada";
  }
};

/**
 * Compara el historial de la clave (`versionesDe`) con la versión que registró la fila; `null` si es el de una evidencia
 * sana: una sola entrada, esa versión. Sin `s3:ListBucketVersions` da `sin-permiso`: ni sana ni manipulada. Otro error
 * que no dice nada de la clave (el almacén caído) sale como `ErrorDelAlmacen`, como en `contenidoContraElAlmacen`.
 */
export async function contraElHistorial(
  almacen: Pick<AlmacenS3, "versionesDe">,
  { clave, version }: ArchivoGuardadoDelActa,
): Promise<Manipulacion | HistorialSinPermiso | null> {
  let versiones: Awaited<ReturnType<AlmacenS3["versionesDe"]>>;
  try {
    versiones = await almacen.versionesDe(clave);
  } catch (error) {
    if (error instanceof ErrorDeDominio && CLAVES_INVALIDAS.has(error.codigo)) return null;
    if (esFaltaDePermiso(error)) {
      return {
        motivo: "sin-permiso",
        problema: "no se pudo verificar su historial, el almacén no da permiso para verlo",
      };
    }
    if (!esErrorDeVersionesExcedidas(error)) throw new ErrorDelAlmacen(error, clave);
    return {
      motivo: "demasiadas-versiones",
      problema: `tiene más de ${MAXIMO_DE_VERSIONES_POR_CLAVE} versiones y marcas de borrado, y el almacén escribe una sola`,
      clave,
      registrada: { version, modificado: null },
      versionVigente: null,
      historial: null,
    };
  }
  const registrada = versiones.find((v) => v.version === version && !v.marcaDeBorrado);
  const historial = otrasEntradas(versiones, version);
  if (registrada && historial.length === 0) return null;
  const vigente = versiones.find((v) => v.ultima);
  const motivo = vigente?.marcaDeBorrado
    ? "borrada-con-retencion"
    : historial.some((v) => v.marcaDeBorrado)
      ? "re-subida-despues-de-un-borrado"
      : registrada
        ? "otras-versiones-en-la-clave"
        : "no-esta-la-version-registrada";
  return {
    motivo,
    problema: enPalabras(motivo),
    clave,
    registrada: { version, modificado: registrada?.modificado ?? null },
    versionVigente: vigente?.version ?? null,
    historial,
  };
}

/** Alerta de manipulación del almacén (log `error`): qué PDF y por qué, sin el contenido ni datos de personas. */
export function alertarManipulacion(
  log: LogDeLaVerificacion | undefined,
  inventarioId: string,
  manipulacion: ManipulacionDeUnPdf,
): void {
  log?.error(
    {
      inventarioId,
      comprobado: manipulacion.comprobado,
      documentoId: manipulacion.documentoId,
      clave: manipulacion.clave,
      motivo: manipulacion.motivo,
      versionRegistrada: manipulacion.registrada.version,
      versionVigente: manipulacion.versionVigente,
      otrasEntradas: manipulacion.historial?.length ?? null,
    },
    "El historial de un PDF asentado del inventario inicial no es el de una sola subida: posible manipulación del almacén",
  );
}

/** Alerta de que el contenido de un PDF no es el registrado (log `error`): qué PDF y por qué, sin el contenido. */
export function alertarContenidoAlterado(
  log: LogDeLaVerificacion | undefined,
  inventarioId: string,
  { version, ...pdf }: PdfAlterado,
): void {
  log?.error(
    { inventarioId, ...pdf, versionRegistrada: version },
    "El contenido de un PDF asentado del inventario inicial no es el registrado: posible alteración del almacén o de la fila",
  );
}

/** Alerta de que un PDF no se pudo leer por un error que la respuesta da sin la clave (log `error`): acá va completa. */
export function alertarLecturaFallida(
  log: LogDeLaVerificacion | undefined,
  inventarioId: string,
  { version, ...pdf }: Omit<PdfSinVerificar, "motivo">,
  codigo: string,
): void {
  log?.error(
    { inventarioId, ...pdf, versionRegistrada: version, codigo },
    "No se pudo leer un PDF asentado del inventario inicial: la verificación no termina",
  );
}

/** Alerta de que el historial de un PDF no se pudo mirar (log `error`): lo arregla quien administra el almacén. */
export function alertarSinVerificar(
  log: LogDeLaVerificacion | undefined,
  inventarioId: string,
  { version, ...pdf }: PdfSinVerificar,
): void {
  log?.error(
    { inventarioId, ...pdf, versionRegistrada: version },
    "No se pudo verificar el historial de un PDF asentado del inventario inicial: a la credencial del almacén le falta s3:ListBucketVersions",
  );
}

/**
 * Entradas del historial que entran como mucho en el registro `verificar`, sumando todos los PDF. `auditar` rechaza un
 * `despues` de más de 128 KiB (`LIMITES_DE_AUDITORIA`) y cada entrada ocupa unos 110 bytes: sin este tope, quien
 * reescribiera las 31 claves de un inventario haría fallar la verificación en vez de quedar registrado en ella.
 */
export const TOPE_DE_ENTRADAS_AUDITADAS = 600;

/**
 * Las entradas de un PDF que van a la auditoría, de la más nueva a la más vieja. Si no entran todas, quedan las más nuevas
 * y, en el último lugar, la primera marca de borrado: dice cuándo se borró el PDF por primera vez.
 */
function entradasParaAuditar(historial: readonly OtraEntrada[], tope: number): OtraEntrada[] {
  const ordenadas = [...historial].sort((a, b) => b.modificado.getTime() - a.modificado.getTime());
  const elegidas = ordenadas.slice(0, tope);
  const primeraMarca = ordenadas.filter((e) => e.marcaDeBorrado).at(-1);
  if (primeraMarca && !elegidas.includes(primeraMarca)) elegidas[elegidas.length - 1] = primeraMarca;
  return elegidas;
}

/** Los historiales para la auditoría de la verificación; `otrasEntradas` dice cuántas hay aunque no entren todas. */
export function historialesParaAuditar(manipulaciones: readonly ManipulacionDeUnPdf[]) {
  const porPdf = Math.floor(TOPE_DE_ENTRADAS_AUDITADAS / Math.max(1, manipulaciones.length));
  return manipulaciones.map(({ problema: _, historial, ...m }) => ({
    ...m,
    ...(historial === null
      ? {}
      : {
          otrasEntradas: historial.length,
          historial: entradasParaAuditar(historial, porPdf),
        }),
  }));
}
