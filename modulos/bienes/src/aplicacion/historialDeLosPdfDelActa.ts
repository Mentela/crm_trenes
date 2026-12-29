// El historial de la clave de cada PDF que nombra el inventario inicial o la constatación de un reclamo: el del acta
// (`archivo_version`) y la constancia de cada comunicación (`constancia_version`) (T1-356 y T1-372; REQ-BIE-006 y
// REQ-BIE-007; contrato 5.4.2, 9.6.7 y 34.3; ADR 0002 y 0017).
//
// `subir` escribe una sola vez por clave, en COMPLIANCE: una clave sana tiene una versión, la que registró la fila, y
// ninguna marca de borrado. Quien borra el PDF y lo vuelve a subir, aun con los mismos bytes, no toca la versión
// registrada (`almacen.leer` la sigue leyendo bien): deja la marca y la versión nueva encima. La conciliación (T1-354) lo
// ve en las intenciones que no terminaron; una `asentada` no la vuelve a mirar, así que lo mira la verificación.
import { type AlmacenS3, esErrorDeVersionesExcedidas, MAXIMO_DE_VERSIONES_POR_CLAVE } from "@crm/archivos";
import { ErrorDeDominio } from "@crm/nucleo";
import { type OtraEntrada, otrasEntradas } from "./conciliacionDePdfsDelActa.ts";
import { ErrorDelAlmacen } from "./errorDelAlmacen.ts";
import {
  type ArchivoGuardadoDelActa,
  type ContenidoSinVer,
  esFaltaDePermiso,
  esVersionAusente,
  type MotivoDelContenido,
} from "./evidencias.ts";
import { rechazoDe } from "./rechazoDelAlmacen.ts";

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

/** Qué documento es un PDF: el acta del inventario, la de la constatación de un reclamo, o una constancia de envío. */
export type DocumentoConPdf = "pdf-del-acta" | "acta-de-constatacion" | "constancia-de-envio";

/** La manipulación de un PDF: de qué documento es. */
export type ManipulacionDeUnPdf = Manipulacion & {
  comprobado: DocumentoConPdf;
  documentoId: string;
};

/** El almacén no mostró el historial de la clave: no se sabe si es sana, y así se informa (sin nombrar la clave). */
export type HistorialSinVer = {
  motivo: "sin-permiso" | "historial-no-disponible" | "historial-rechazado";
  problema: string;
};

/**
 * Un PDF que no se pudo verificar, entero o su historial, para la alerta y la auditoría. `no-leido`: se cargó mientras se
 * verificaba y se agotaron las vueltas (`conLosPdfLeidos`).
 */
export type PdfSinVerificar = {
  comprobado: DocumentoConPdf;
  documentoId: string;
  clave: string;
  version: string;
  motivo: HistorialSinVer["motivo"] | ContenidoSinVer["motivo"] | "no-leido";
};

/** Un PDF cuyo contenido no es el registrado, para la alerta y la auditoría. */
export type PdfAlterado = Omit<PdfSinVerificar, "motivo"> & { motivo: MotivoDelContenido };

/**
 * Un PDF que miró una verificación que terminó, con su clave y su versión y lo que no coincidió contra el almacén
 * (`motivos`, vacío si está sano). Va solo en la auditoría: la respuesta no nombra la clave ni la versión.
 */
export type PdfVerificado = Omit<PdfSinVerificar, "motivo"> & {
  motivos: (MotivoDelContenido | MotivoDeManipulacion | PdfSinVerificar["motivo"])[];
};

/** El log de la verificación (el de la solicitud): `error` para las alertas. */
export type LogDeLaVerificacion = { error(objeto: object, mensaje?: string): void };

/** La clave no es del almacén común: viene de una fila reescrita y ya lo informa `contenidoContraElAlmacen`. */
const CLAVES_INVALIDAS = new Set(["clave-invalida", "clave-de-otro-almacen"]);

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
 * sana: una sola entrada, esa versión. Sin `s3:ListBucketVersions` da `sin-permiso`: ni sana ni manipulada. Tampoco si
 * una versión listada ya no está al pedir su retención (`historial-no-disponible`; T1-372; un 404 del propio listado
 * corta: es todo el almacén), o si el almacén no acepta la clave (`historial-rechazado`; lo que no coincide lo dice `contenidoContraElAlmacen`). Un 400 con otro código corta: la
 * clave es válida, así que lo que falla es la configuración. Otro error que no dice nada de la clave (el almacén caído) sale como `ErrorDelAlmacen`, como en `contenidoContraElAlmacen`.
 */
export async function contraElHistorial(
  almacen: Pick<AlmacenS3, "versionesDe">,
  { clave, version }: ArchivoGuardadoDelActa,
): Promise<Manipulacion | HistorialSinVer | null> {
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
    if (esVersionAusente(error)) {
      return {
        motivo: "historial-no-disponible",
        problema: "no se pudo verificar su historial, el almacén no encontró una de sus versiones",
      };
    }
    if (rechazoDe(error) === "clave-rechazada") {
      return {
        motivo: "historial-rechazado",
        problema: "no se pudo verificar su historial, el almacén no acepta la clave que guarda la fila",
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

/** Lo que se verifica, como lo nombran el log y la auditoría. */
export type RegistroVerificado = { inventarioId: string } | { reclamoId: string };

/** Las alertas de una verificación (log `error`): qué PDF y por qué, sin el contenido ni datos de personas. */
export type AlertasDeLaVerificacion = {
  /** El historial no es el de una sola subida. */
  manipulacion(manipulacion: ManipulacionDeUnPdf): void;
  /** El contenido no es el registrado. */
  contenidoAlterado(alterado: PdfAlterado): void;
  /** El almacén no deja verlo: lo arregla quien lo administra. */
  sinVerificar(pendiente: PdfSinVerificar, codigo?: string | null): void;
  /** No se pudo leer por un error que la respuesta da sin la clave. */
  lecturaFallida(pdf: Omit<PdfSinVerificar, "motivo">, codigo: string): void;
};

const SIN_VERIFICAR: Readonly<Record<PdfSinVerificar["motivo"], [que: string, porQue: string]>> = {
  "sin-permiso": ["No se pudo verificar el historial de", "a la credencial del almacén le falta s3:ListBucketVersions"],
  "sin-permiso-de-lectura": ["No se pudo leer", "el almacén no da permiso para ese archivo"],
  "historial-no-disponible": [
    "No se pudo verificar el historial de",
    "el almacén no encontró una de las versiones que listó",
  ],
  "historial-rechazado": ["No se pudo verificar el historial de", "el almacén no acepta la clave que guarda la fila"],
  "archivo-en-frio": ["No se pudo leer", "está en almacenamiento en frío: hay que restaurarlo para poder leerlo"],
  "pedido-rechazado": ["No se pudo leer", "el almacén rechaza el pedido de ese archivo, y no dice qué no acepta"],
  "no-leido": ["No se llegó a leer", "se cargaron otros mientras se verificaba, en cada una de las vueltas"],
};

/**
 * Las alertas de la verificación de `registro`. Las del inventario llevan la clave y las versiones, como desde T1-356. Las
 * del reclamo, no: su log nunca las llevó (Ley 25.326, art. 9), y quedan completas en la auditoría.
 */
export function alertasDe(log: LogDeLaVerificacion | undefined, registro: RegistroVerificado): AlertasDeLaVerificacion {
  const enElInventario = "inventarioId" in registro;
  const unPdf = `un PDF asentado ${enElInventario ? "del inventario inicial" : "de la constatación de un reclamo"}`;
  const enElAlmacen = (clave: string, versiones: object) => (enElInventario ? { clave, ...versiones } : {});
  return {
    manipulacion({ comprobado, documentoId, clave, motivo, registrada, versionVigente, historial }) {
      log?.error(
        {
          ...registro,
          comprobado,
          documentoId,
          motivo,
          ...enElAlmacen(clave, { versionRegistrada: registrada.version, versionVigente }),
          otrasEntradas: historial?.length ?? null,
        },
        `El historial de ${unPdf} no es el de una sola subida: posible manipulación del almacén`,
      );
    },
    contenidoAlterado({ clave, version, ...pdf }) {
      log?.error(
        { ...registro, ...pdf, ...enElAlmacen(clave, { versionRegistrada: version }) },
        `El contenido de ${unPdf} no es el registrado: posible alteración del almacén o de la fila`,
      );
    },
    sinVerificar({ clave, version, ...pdf }, codigo) {
      const [que, porQue] = SIN_VERIFICAR[pdf.motivo];
      log?.error(
        { ...registro, ...pdf, ...enElAlmacen(clave, { versionRegistrada: version }), ...(codigo ? { codigo } : {}) },
        `${que} ${unPdf}: ${porQue}`,
      );
    },
    lecturaFallida({ clave, version, ...pdf }, codigo) {
      log?.error(
        { ...registro, ...pdf, ...enElAlmacen(clave, { versionRegistrada: version }), codigo },
        `No se pudo leer ${unPdf}: la verificación no termina`,
      );
    },
  };
}

/** Bytes que ocupa como mucho, en el JSON de la auditoría, un texto que sale de la fila. Las claves del módulo entran. */
export const TOPE_DE_UN_TEXTO_AUDITADO = 300;

const YA_RECORTADO = /… \(recortado: tiene (\d{1,9}) caracteres\)$/;

const bytesEnJson = (texto: string) => Buffer.byteLength(JSON.stringify(texto)) - 2;

/**
 * Un texto de la fila (una clave, una versión, el id de un documento) como va a la auditoría, al log o al detalle: quien
 * reescribe la base puede poner una clave de más de los 128 KiB que admite un registro (`LIMITES_DE_AUDITORIA`), y sin
 * recortarla la alteración quedaría sin auditar (T1-372). Corta entre caracteres enteros y dice cuántos había; si ya
 * estaba recortado, los del original.
 */
export function recortarTexto(texto: string, tope: number = TOPE_DE_UN_TEXTO_AUDITADO): string {
  const [marca = "", caracteres = texto.length] = YA_RECORTADO.exec(texto) ?? [];
  const original = texto.slice(0, texto.length - marca.length);
  if (bytesEnJson(original) <= tope) return texto;
  let corto = "";
  let bytes = 0;
  for (const caracter of original) {
    bytes += bytesEnJson(caracter);
    if (bytes > tope) break;
    corto += caracter;
  }
  return `${corto}… (recortado: tiene ${caracteres} caracteres)`;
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
export function entradasParaAuditar(historial: readonly OtraEntrada[], tope: number): OtraEntrada[] {
  if (tope === 0) return [];
  const ordenadas = [...historial].sort((a, b) => b.modificado.getTime() - a.modificado.getTime());
  const elegidas = ordenadas.slice(0, tope);
  const primeraMarca = ordenadas.filter((e) => e.marcaDeBorrado).at(-1);
  if (primeraMarca && !elegidas.includes(primeraMarca)) elegidas[elegidas.length - 1] = primeraMarca;
  return elegidas;
}

/** Al menos una por PDF: con más PDF que entradas, queda la primera marca de borrado de cada uno. */
export const topePorPdf = (manipulados: number) =>
  Math.max(1, Math.floor(TOPE_DE_ENTRADAS_AUDITADAS / Math.max(1, manipulados)));

/** Los historiales para la auditoría de la verificación; `otrasEntradas` dice cuántas hay aunque no entren todas. */
export function historialesParaAuditar(
  manipulaciones: readonly ManipulacionDeUnPdf[],
  porPdf = topePorPdf(manipulaciones.length),
) {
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
