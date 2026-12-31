// Conciliación de las intenciones `pendiente` de los PDF del acta del inventario inicial y de sus comunicaciones con el
// almacén (T1-217, T1-299; REQ-BIE-006; contrato 5.4.2 y 34.3; ADR 0002 y 0017). Una intención queda `pendiente` si la
// carga se cortó después de registrarla: la subida falló o la transacción del acta o la comunicación no se confirmó (por
// ejemplo, dos cargas del acta a la vez: la segunda da 409 con su PDF ya en el almacén). La tarea programada
// `bienes.conciliar-pdfs-del-acta` (`src/worker.ts`) corre este caso de uso, con el patrón de la de las fotos (T1-206).
//
// Por cada pendiente registrada antes de la antigüedad mínima, y cada `fallida` más nueva que el tope para reexaminarla
// (una subida puede terminar en el servidor después de que la carga se dio por caída, T1-299), mira su clave en el
// almacén (`consultar`, T1-205; y `versionesDe`, T1-298, si no hay objeto vigente o no tiene el metadato de `subir`).
// La huella que decide es SIEMPRE el SHA-256 recalculado del contenido de la versión exacta, nunca el metadato `sha256`
// de HEAD, que escribe quien sube (revisión de la PR #309); el metadato va aparte en la auditoría:
//   - una marca de borrado encima de una versión retenida (COMPLIANCE no deja borrarla, sí taparla): indicio de
//     manipulación del almacén. `borrada-con-retencion`, final, con el `VersionId` retenido y su huella recalculada en
//     la auditoría, y una alerta (log `error` con la clave y la versión, sin el contenido);
//   - el archivo está y su huella recalculada no es la de la intención: `huella-distinta`, final, con las dos huellas, y
//     una alerta. `asentada` y `huerfana` exigen que coincidan;
//   - el archivo está con la huella de la intención y ninguna fila del acta o de una comunicación lo nombra: `huerfana`,
//     con la versión y las huellas encontradas en la auditoría. El archivo queda en el almacén (ADR 0002);
//   - el archivo está con la huella de la intención y una fila lo nombra (la transacción se confirmó y la marca no):
//     `asentada`;
//   - el archivo no está (ninguna versión, o solo marcas de borrado): una pendiente pasa a `fallida`; una fallida sigue
//     como estaba, sin auditoría, sin log y sin contarse en el resultado;
//   - un error del almacén: queda como estaba para la próxima corrida, con un log sin contenido.
// Un objeto sin el metadato de la huella (`archivo-sin-huella`: no lo subió `subir`) se resuelve por su contenido.
//
// T1-354 (revisión de la PR #385), con la misma huella recalculada:
//   - la clave tiene otras versiones o marcas además de la vigente (`versionesDe`): el PDF se escribió más de una vez,
//     y `subir` escribe una sola. Con una marca de borrado en el historial (alguien lo borró y lo volvió a subir, aun
//     con los mismos bytes) es `borrada-con-retencion`; sin marca, `huella-distinta`. Final y con alerta;
//   - una fila nombra la clave con otra versión (o es otro documento que el de la intención): `huella-distinta`;
//   - el tamaño de HEAD pasa el tamaño máximo de archivo y el de la intención: `huella-distinta` sin bajar el contenido
//     (no es el PDF que se aceptó). Se compara con el mayor de los dos porque el tope configurado se puede haber bajado
//     después de aceptar el PDF, o ser menor que el de la API (T1-533). Si es otro pero cabe, se baja para dejar su huella recalculada en la auditoría
//     (como pide la de T1-299). Y la lectura se corta al pasar el tamaño esperado (el de la intención, o el de HEAD si
//     es otro): un objeto enorme sin ContentLength, o debajo de una marca, no agota el plazo. De uno sin el metadato,
//     `consultar` no da el tamaño: vale el que declara la respuesta al leerlo, y si pasa el registrado es
//     `huella-distinta` aunque la lectura no termine (T1-565). Con metadato, si lo que se lee no es del tamaño de HEAD es
//     un error, y no otro archivo;
//   - la lectura que vence el plazo suma una lectura vencida (`lecturas_vencidas`, 0015); desde
//     `LECTURAS_VENCIDAS_PARA_ALERTAR` corridas seguidas, alerta. Un corte por la señal (el worker se apaga) no cuenta;
//   - más de 100 versiones y marcas en la clave (`versionesDe` de `@crm/archivos` no la lista truncada): alerta, y la
//     intención queda como estaba.
//
// El contenido se lee por la URL firmada de la versión exacta (`urlFirmada`) y se hashea en streaming: `leer` de
// `@crm/archivos` rechaza un objeto cuyo contenido no coincide con su metadato (o sin metadato) sin devolver la huella
// recalculada, que es justo lo que hace falta acá (Notas de T1-299).
//
// Antes de escribir, la corrida comprueba el almacén (T1-400), con lo mismo que la de las fotos
// (`comprobacionDelAlmacen.ts`): cada marca queda en la auditoría encadenada y a los 30 días es final.
//   1. El PDF `asentada` más reciente (`pdfsDeControl.ts`) tiene que estar en el almacén de este proceso, con la versión
//      que registró su documento y en COMPLIANCE. Sin ninguno no se marca `fallida` ninguna, con un aviso en el log; las
//      que están se resuelven igual, porque su contenido dice por sí solo qué son.
//   2. Se elige el lote y se consultan todas las pendientes sin escribir (`mirarElLote`), con los topes de las fotos: por
//      línea, el máximo por línea y el lote entero. Superado alguno, la corrida lanza `FallaSistemicaDelAlmacen` al
//      terminar. Las `fallida` que se vuelven a mirar no cuentan: si siguen sin estar no se marcan de nuevo, y contarlas
//      frenaría su línea 30 días.
//   3. Por cada pendiente del lote, el `asentada` más cercano pasa el mismo control que el más reciente.
// Si falla el más reciente (1), la corrida no marca ni asienta ninguna y lanza `AlmacenSinComprobar`. Si falla uno cercano
// (3), solo traba a sus pendientes: se asientan si están bien, pero no reciben ninguna otra marca (tampoco `huerfana`), y
// una posible manipulación se alerta igual en cada corrida. Las demás se concilian y la corrida lanza al terminar
// `ControlesCercanosSinComprobar` (revisión de la PR #441). Las `fallida` que se vuelven a mirar no tienen control.
//
// Cada intención va en su propia transacción, que la vuelve a elegir por id y la bloquea en la misma consulta (`for
// update skip locked`): no pisa una carga en curso (que la bloquea al asentarla) ni otra corrida. La marca, la auditoría
// y el evento van en esa misma transacción. Un error de la base en una intención no corta la corrida: su transacción se
// deshace, va al log y las demás siguen; si no es transitorio, la corrida lanza `ConciliacionConErrores` al terminar.
// Un PDF huérfano no es parte del acta: la verificación del inventario no lo mira.
import { createHash } from "node:crypto";
import type { AlmacenS3, ArchivoConsultado, VersionDeClave } from "@crm/archivos";
import { auditar } from "@crm/auditoria";
import { sql } from "@crm/db";
import { publicar } from "@crm/eventos";
import { ErrorDeDominio, type Reloj, relojDelSistema } from "@crm/nucleo";
import { type DatosPdfDelActaConciliado, EVENTOS_DE_BIENES } from "../contratos.ts";
import type { EstadoDeIntencionDePdf, TablasDeBienes, TipoDePdfDelActa } from "../db/esquema.ts";
import type { HallazgoDePdf } from "../dominio/cierreDePdf.ts";
import {
  type ComprobacionDeLaCorrida,
  ControlesCercanosSinComprobar,
  comprobarElAlmacen,
  comprobarLosControles,
  FallaSistemicaDelAlmacen,
  type LoteMirado,
  mirarElLote,
  SIN_CONTROLES,
  superoAlgunTope,
} from "./comprobacionDelAlmacen.ts";
import type { Db, Trx } from "./comun.ts";
import {
  type AlmacenDeLaConciliacionDeFotos,
  ConciliacionConErrores,
  type ErroresDeLaCorrida,
  type LogDeLaConciliacion,
  registrarError,
} from "./conciliacionDeFotos.ts";
import { ClaveCambiada, detalleDelError, LecturaRechazada, TamanoInconsistente } from "./errorDelAlmacen.ts";
import { TAMANO_MAXIMO_PREDETERMINADO } from "./fotos.ts";
import { recursoDeIntencionDePdf } from "./intencionesDePdfDelActa.ts";
import { PDFS_DEL_ACTA, TEXTOS_DE_LOS_PDF } from "./pdfsDeControl.ts";

/** Quién escribe la conciliación en la auditoría. */
export const ACTOR_DE_LA_CONCILIACION_DE_PDFS_DEL_ACTA = "sistema:bienes.conciliar-pdfs-del-acta";

const HORA_MS = 60 * 60 * 1000;

/**
 * Antigüedad mínima de una intención para conciliarla: 1 h. Una carga del acta o de una comunicación sube un solo PDF,
 * acotado por el `bodyLimit` de su ruta (el tamaño máximo de archivo, 50 MiB por omisión, en base64), con los tiempos
 * del cliente S3 de `@crm/archivos` (30 s por pedido, 3 intentos), y después espera el candado del acta: bastante
 * menos de una hora. Una intención más nueva puede tener la carga en curso; marcarla haría fallar esa carga (409).
 */
export const ANTIGUEDAD_MINIMA_DE_UNA_INTENCION_MS = HORA_MS;

/**
 * Hasta qué antigüedad (desde que se registró) se vuelve a mirar una intención `fallida`: 30 días (T1-299). Una subida
 * tardía legítima (un `PutObject` que el servidor terminó después de que el cliente se dio por vencido) aparece en
 * minutos u horas; 30 días cubren además un corte largo del almacén o de su replicación, y un objeto escrito en la
 * clave en ese lapso por fuera de `subir` (que también se quiere ver: queda `huerfana` o `huella-distinta`). Cuesta una
 * o dos consultas al almacén por fallida por hora, y las fallidas son raras. Pasado el tope, `fallida` es final.
 */
export const TOPE_PARA_REEXAMINAR_UNA_FALLIDA_MS = 30 * 24 * HORA_MS;

/**
 * Plazo para leer el contenido de una versión y recalcular su huella: 2 min. Se lee a lo sumo el mayor entre el
 * tope configurado (50 MiB por omisión) y el tamaño registrado en la intención, que puede pasarlo si el tope se bajó
 * (T1-533). 50 MiB se leen en segundos en la red del worker. También es lo que dura la URL firmada con que se lee.
 * Pasado el plazo, es un error del almacén: la intención queda como estaba y suma una lectura vencida (T1-354; desde
 * `LECTURAS_VENCIDAS_PARA_ALERTAR`, alerta).
 */
export const PLAZO_DE_LA_LECTURA_DE_UN_PDF_MS = 2 * 60 * 1000;

/**
 * Desde cuántas corridas seguidas con la lectura vencida se alerta (T1-354): 3, tres horas con la tarea horaria. Una o
 * dos pueden ser un corte del almacén o de la red; tres seguidas sobre la misma intención (cuyo tamaño ya se acotó) ya
 * no se explican así y alguien tiene que mirarlo. La intención sigue como estaba: una lectura posterior la resuelve.
 */
export const LECTURAS_VENCIDAS_PARA_ALERTAR = 3;

/** Cuántas intenciones mira una corrida como mucho: el resto queda para la próxima (la tarea corre cada hora). */
export const LOTE_DE_LA_CONCILIACION_DE_PDFS = 500;

/**
 * El almacén de la conciliación de PDF: con `consultar`, `versionesDe` (T1-298), para ver una marca de borrado, y
 * `retencionMinimaDesde`, para el tope de falla sistémica (T1-400).
 */
export type AlmacenDeLaConciliacionDePdfs = AlmacenDeLaConciliacionDeFotos & Pick<AlmacenS3, "versionesDe">;

/** El log de la corrida (pino): `error` para las alertas (si falta, van con `warn`). */
export type LogDeLaConciliacionDePdfs = LogDeLaConciliacion & { error?(objeto: object, mensaje?: string): void };

export type DependenciasDeLaConciliacionDePdfs = {
  db: Db;
  almacen: AlmacenDeLaConciliacionDePdfs;
  reloj?: Reloj;
  log?: LogDeLaConciliacionDePdfs;
  /** Cuántas intenciones como mucho (por omisión, `LOTE_DE_LA_CONCILIACION_DE_PDFS`). */
  lote?: number;
  /** Si se aborta (el trabajo venció o el worker se apaga), no toma más intenciones y corta la lectura en curso. */
  senal?: AbortSignal;
  /** Plazo de la lectura de cada versión, en ms (por omisión, `PLAZO_DE_LA_LECTURA_DE_UN_PDF_MS`). */
  plazoDeLectura?: number;
  /**
   * El tope de `ARCHIVOS_TAMANO_MAXIMO_MB` (por omisión, `TAMANO_MAXIMO_PREDETERMINADO`). Con uno menor que el tamaño
   * registrado en la intención, vale el registrado (T1-533).
   */
  tamanoMaximoDeArchivo?: number;
};

/**
 * Los ids de las intenciones que la corrida dejó en cada estado. Una fallida reexaminada que sigue ausente no figura.
 * `borradasConRetencion` y `huellasDistintas` (T1-299) solo están si la corrida dejó alguna: una corrida sin alertas
 * tiene la forma de T1-217.
 */
export type ResultadoDeLaConciliacionDePdfs = {
  asentadas: string[];
  huerfanas: string[];
  fallidas: string[];
  pendientes: string[];
  borradasConRetencion?: string[];
  huellasDistintas?: string[];
};

/**
 * Los estados de una intención con los de T1-299 (`0014-conciliacion-de-pdfs-borrados-huella-distinta-y-fallidas.sql`).
 * `EstadoDeIntencionDePdf` de `db/esquema.ts` todavía no los nombra (Notas de T1-299): la marca va con SQL.
 */
export type EstadoDeLaConciliacionDePdf = EstadoDeIntencionDePdf | "borrada-con-retencion" | "huella-distinta";

type Marca = Exclude<EstadoDeLaConciliacionDePdf, "pendiente">;

/** Lo que la corrida sabe antes de escribir (T1-400). */
type Corrida = DependenciasDeLaConciliacionDePdfs & {
  ahora: Date;
  /** Si hay un PDF asentado que confirmó el almacén: sin eso, no se marca `fallida` ninguna. */
  almacenComprobado: boolean;
  /** Lo que se vio al mirar el lote: solo se marcan `fallida` las que ya faltaban. */
  mirado: LoteMirado;
  /** Las pendientes con su control más cercano fallido: solo se pueden marcar `asentada`. */
  trabadas: ReadonlySet<string>;
};

type Examinada = {
  id: string;
  inventarioId: string;
  empresaId: string;
  linea: string;
  tipo: TipoDePdfDelActa;
  /** El acta (`aii_…`) o la comunicación (`chi_…`) que la va a nombrar. */
  documentoId: string;
  clave: string;
  huella: string;
  /** Bytes del PDF que se registró. */
  tamano: number;
  estado: "pendiente" | "fallida";
  lecturasVencidas: number;
};

/** Lo que hace falta de una intención para buscarla en el almacén y decidir cómo queda. */
export type IntencionBuscada = Pick<Examinada, "clave" | "huella" | "tamano" | "documentoId">;

/** Una entrada del historial de la clave que no es la versión vigente (T1-354). */
export type OtraEntrada = { version: string; marcaDeBorrado: boolean; modificado: Date };

/** Por qué no se terminó de leer un archivo: venció el plazo o se cortó la conexión. */
export type LecturaIncompleta = "plazo-vencido" | "cortada";

/**
 * Lo que dice el almacén de la clave. `huella` es siempre la recalculada del contenido entero de `version`, o `null` si
 * no se leyó entero: nunca la de un pedazo.
 */
export type Hallazgo =
  | {
      tipo: "esta";
      version: string;
      huella: string;
      /** Bytes leídos. Solo de uno sin metadato: del otro, el tamaño lo dio `consultar`. */
      tamano?: number;
      huellaDelMetadato: string | null;
      historial: OtraEntrada[];
    }
  | {
      tipo: "tamano-distinto";
      version: string;
      /** El del archivo; `null` si no se sabe: el almacén no lo dijo y se dejó de leer al pasar `topeDeLectura`. */
      tamano: number | null;
      /** Está solo si se leyó entero: uno más largo que el registrado, sin metadato y que cabe en el máximo (T1-565). */
      huella: string | null;
      /** Si no se leyó entero por su tamaño, los bytes que se aceptaba leer: el archivo tiene más. */
      topeDeLectura?: number;
      /** Si no se terminó de leer, por qué: el tamaño que declaró ya prueba que no es el registrado (T1-565). */
      lecturaIncompleta?: LecturaIncompleta;
      huellaDelMetadato: string | null;
    }
  | { tipo: "borrada"; version: string; huella: string | null; marcaDeBorrado: string }
  | { tipo: "ausente" }
  | { tipo: "error"; error: unknown; motivo: "lectura-vencida" | "demasiadas-versiones" | "almacen" };

/** El plazo de la lectura venció (no la señal de la corrida): cuenta para `LECTURAS_VENCIDAS_PARA_ALERTAR`. */
class LecturaVencida extends Error {
  override name = "LecturaVencida";
}

/**
 * `versionesDe` de `@crm/archivos` lanza un `Error` sin código al pasar `MAXIMO_DE_VERSIONES_POR_CLAVE` (100) entradas
 * (decisión de T1-315/T1-316, `plan/decisiones.md`): se reconoce por su texto. Si plataforma cambia la redacción, el
 * test de T1-354 con más de 100 versiones contra el MinIO real deja de pasar (Notas de T1-354: falta un código).
 */
const DEMASIADAS_VERSIONES = /tiene más de \d+ versiones y marcas de borrado/;

/**
 * El contenido entero, con su huella y sus bytes; si pasa el tope, su tamaño si el almacén lo dijo; o, si no se terminó de
 * leer y el largo que declaró ya pasa el esperado, ese largo.
 */
type Lectura =
  | { huella: string; tamano: number }
  | { huella: null; tamano: number | null; topeDeLectura: number }
  | { huella: null; tamano: number; lecturaIncompleta: LecturaIncompleta };

/**
 * Hasta cuántos bytes leer. `siLoDeclara` vale si la respuesta dice su largo (`Content-Length`): uno que lo pasa no se
 * baja. Si no lo dice, puede no terminar nunca, y se corta en `siNo` (T1-354), que es el largo esperado: uno que declara
 * más es otro archivo aunque no se termine de leer (T1-565).
 */
type TopeDeLectura = { siLoDeclara: number; siNo: number };

/** Lo que descomprime el `fetch` de Node 24. Con cualquier otra cosa en la lista, entrega lo que viaja tal cual. */
const LAS_QUE_DESCOMPRIME_FETCH = new Set(["gzip", "x-gzip", "deflate", "br", "zstd"]);

/** Si el contenido que entrega `fetch` no es lo que viaja: entonces ni el largo que declara ni el de HEAD son el suyo. */
const vieneComprimida = ({ headers }: Response): boolean =>
  (headers.get("content-encoding") ?? "")
    .split(",")
    .every((codificacion) => LAS_QUE_DESCOMPRIME_FETCH.has(codificacion.trim().toLowerCase()));

/** El largo que declara la respuesta, o `null`. El de una comprimida no es el del contenido: no vale. */
function largoDeclarado(respuesta: Response): number | null {
  if (vieneComprimida(respuesta)) return null;
  const largo = respuesta.headers.get("content-length");
  return largo !== null && /^\d+$/.test(largo) ? Number(largo) : null;
}

/**
 * El SHA-256 del contenido de una versión exacta, leído en streaming por su URL firmada (sin guardarlo en memoria).
 * Si pasa el tope no lo lee, o deja de leerlo, y suelta la descarga: sin huella, porque la de un pedazo no es la suya.
 *
 * Si la lectura no termina porque venció el plazo o se cortó, es un error, salvo que haya declarado más que lo esperado.
 * Si la canceló `senal` (el worker se apaga) es siempre un error: no puede cerrar nada.
 *
 * `deHead`: los bytes que dijo `consultar` de esa versión, si los dijo. Si no son los que declara o los que se leen, alguna
 * de las dos respuestas está mal y es un error: no prueba qué archivo es. La que no declara su largo y pasa el tope se corta
 * igual que siempre (T1-354). Solo vale una respuesta 200: un 206 es un pedazo.
 */
async function huellaDelContenido(
  almacen: AlmacenDeLaConciliacionDePdfs,
  clave: string,
  version: string,
  { siLoDeclara, siNo }: TopeDeLectura,
  deHead: number | null,
  senal: AbortSignal | undefined,
  plazoMs: number,
): Promise<Lectura> {
  const plazo = AbortSignal.timeout(plazoMs);
  const url = await almacen.urlFirmada({
    clave,
    version,
    expiraEnSegundos: Math.max(1, Math.ceil(plazoMs / 1000)),
  });
  let declarado: number | null = null;
  try {
    const respuesta = await fetch(url, { signal: senal ? AbortSignal.any([senal, plazo]) : plazo });
    if (respuesta.status !== 200 || !respuesta.body) {
      await respuesta.body?.cancel();
      throw new LecturaRechazada(respuesta);
    }
    const esperado = vieneComprimida(respuesta) ? null : deHead;
    const inconsistente = () =>
      new TamanoInconsistente(
        `La versión ${version} de ${clave} no se leyó con los ${deHead} bytes que dijo el almacén`,
      );
    const largo = largoDeclarado(respuesta);
    if (esperado !== null && largo !== null && largo !== esperado) {
      await respuesta.body.cancel();
      throw inconsistente();
    }
    declarado = largo;
    const topeDeLectura = declarado === null ? siNo : siLoDeclara;
    if (declarado !== null && declarado > topeDeLectura) {
      await respuesta.body.cancel();
      return { huella: null, tamano: declarado, topeDeLectura };
    }
    const hash = createHash("sha256");
    let leidos = 0;
    // Salir del `for await` cancela el resto del cuerpo.
    for await (const trozo of respuesta.body) {
      leidos += trozo.byteLength;
      if (leidos > topeDeLectura) return { huella: null, tamano: null, topeDeLectura };
      hash.update(trozo);
    }
    if (esperado !== null && leidos !== esperado) throw inconsistente();
    return { huella: hash.digest("hex"), tamano: leidos };
  } catch (error) {
    if (senal?.aborted) throw error;
    if (declarado !== null && declarado > siNo) {
      return { huella: null, tamano: declarado, lecturaIncompleta: plazo.aborted ? "plazo-vencido" : "cortada" };
    }
    if (plazo.aborted) {
      throw new LecturaVencida(`Venció el plazo de ${plazoMs} ms para leer la versión ${version} de ${clave}`, {
        cause: error,
      });
    }
    throw error;
  }
}

/** Por qué no hay huella de uno que no es el registrado por su tamaño, para la auditoría; nada si la hay (T1-565). */
export const porQueSinHuella = ({
  huella,
  topeDeLectura,
  lecturaIncompleta,
}: Extract<Hallazgo, { tipo: "tamano-distinto" }>) =>
  huella !== null ? {} : lecturaIncompleta ? { lecturaIncompleta } : { topeDeLectura };

/** `consultar`, con un objeto sin el metadato de `subir` como `sin-huella` (está, pero no se sabe su versión). */
async function consultar(
  almacen: AlmacenDeLaConciliacionDePdfs,
  clave: string,
): Promise<ArchivoConsultado | null | "sin-huella"> {
  try {
    return await almacen.consultar(clave);
  } catch (error) {
    if (error instanceof ErrorDeDominio && error.codigo === "archivo-sin-huella") return "sin-huella";
    throw error;
  }
}

/** Las entradas del historial de la clave que no son `vigente` (en la verificación del inventario, la registrada: T1-356). */
export const otrasEntradas = (versiones: readonly VersionDeClave[], vigente: string): OtraEntrada[] =>
  versiones
    .filter((v) => v.version !== vigente)
    .map((v) => ({ version: v.version, marcaDeBorrado: v.marcaDeBorrado, modificado: v.modificado }));

/** Mira la clave en el almacén. La usan la conciliación y el cierre manual (T1-534), los dos con su tope configurado. */
export async function buscarEnElAlmacen(
  almacen: AlmacenDeLaConciliacionDePdfs,
  intencion: IntencionBuscada,
  senal: AbortSignal | undefined,
  plazoMs: number,
  tamanoMaximo: number,
): Promise<Hallazgo> {
  const { clave } = intencion;
  const maximo = Math.max(tamanoMaximo, intencion.tamano);
  const leer = (version: string, siLoDeclara = intencion.tamano, siNo = siLoDeclara, deHead: number | null = null) =>
    huellaDelContenido(almacen, clave, version, { siLoDeclara, siNo }, deHead, senal, plazoMs);
  const listar = () => almacen.versionesDe(clave, senal ? { signal: senal } : {});
  try {
    const consultado = await consultar(almacen, clave);
    if (consultado !== null && consultado !== "sin-huella") {
      const { version } = consultado;
      const huellaDelMetadato = consultado.huella;
      // Antes de bajar nada (T1-354): más grande que el tope y que el PDF que se registró, no se baja. Uno del tamaño
      // registrado se decide siempre por su huella (T1-533; contrato 5.4.2): se aceptó con el tope de su momento, que
      // puede ser mayor que el de hoy. `consultar` da 0 si HEAD no trajo ContentLength: entonces se lee con el tope de
      // la intención (que nunca es 0: `tamano > 0`, 0012).
      if (consultado.tamano > maximo) {
        const { tamano } = consultado;
        return { tipo: "tamano-distinto", version, huella: null, tamano, topeDeLectura: maximo, huellaDelMetadato };
      }
      const tope = Math.max(intencion.tamano, consultado.tamano);
      const leida = await leer(version, tope, tope, consultado.tamano || null);
      if (leida.huella === null) return { tipo: "tamano-distinto", version, ...leida, huellaDelMetadato };
      const { huella } = leida;
      // Con otra huella no hace falta el historial: ya es `huella-distinta`.
      const historial = huella === intencion.huella ? otrasEntradas(await listar(), version) : [];
      return { tipo: "esta", version, huella, huellaDelMetadato, historial };
    }
    // Sin objeto vigente (o sin su versión): las versiones y marcas de la clave dicen qué hay.
    const versiones = await listar();
    const encima = versiones.find((v) => v.ultima);
    if (consultado === "sin-huella") {
      if (!encima || encima.marcaDeBorrado) throw new ClaveCambiada(`La clave ${clave} cambió mientras se conciliaba`);
      const { version } = encima;
      // Sin metadato no se sabe su tamaño antes de pedirlo: se lee hasta el máximo, como arriba, para que la auditoría
      // diga qué archivo es (T1-565).
      const leida = await leer(version, maximo, intencion.tamano);
      // Más largo que el registrado sigue siendo `tamano-distinto`, con su huella si se leyó entero.
      if (leida.huella === null || leida.tamano > intencion.tamano) {
        return { tipo: "tamano-distinto", version, ...leida, huellaDelMetadato: null };
      }
      const historial = otrasEntradas(versiones, version);
      return { tipo: "esta", version, ...leida, huellaDelMetadato: null, historial };
    }
    if (versiones.length === 0) return { tipo: "ausente" };
    // Con versiones, alguna está encima; si no es una marca, el objeto apareció entre las dos consultas.
    if (!encima?.marcaDeBorrado) throw new ClaveCambiada(`La clave ${clave} cambió mientras se conciliaba`);
    // La versión retenida más reciente debajo de la marca (`subir` escribe una sola vez por clave: normalmente, la única).
    const retenida = versiones
      .filter((v) => !v.marcaDeBorrado)
      .sort((a, b) => b.modificado.getTime() - a.modificado.getTime())[0];
    if (!retenida) return { tipo: "ausente" };
    const { huella } = await leer(retenida.version);
    return { tipo: "borrada", version: retenida.version, huella, marcaDeBorrado: encima.version };
  } catch (error) {
    const motivo =
      error instanceof LecturaVencida
        ? "lectura-vencida"
        : error instanceof Error && DEMASIADAS_VERSIONES.test(error.message)
          ? "demasiadas-versiones"
          : "almacen";
    return { tipo: "error", error, motivo };
  }
}

/** El acta o la comunicación que nombra la clave (según el tipo de la intención), con la versión que registró, o `null`. */
export async function documentoQueLaNombra(
  trx: Db | Trx,
  intencion: Pick<Examinada, "tipo" | "clave">,
): Promise<{ id: string; version: string } | null> {
  const fila =
    intencion.tipo === "acta"
      ? await trx
          .selectFrom("bienes.actas_de_inventario_inicial")
          .select(["id", "archivo_version as version"])
          .where("archivo_clave", "=", intencion.clave)
          .executeTakeFirst()
      : await trx
          .selectFrom("bienes.comunicaciones_de_la_huella")
          .select(["id", "constancia_version as version"])
          .where("constancia_clave", "=", intencion.clave)
          .executeTakeFirst();
  return fila ?? null;
}

const ACCIONES: Record<Marca, string> = {
  asentada: "asentar-pdf",
  huerfana: "marcar-pdf-huerfano",
  fallida: "marcar-pdf-fallido",
  "borrada-con-retencion": "marcar-pdf-borrado-con-retencion",
  "huella-distinta": "marcar-pdf-con-huella-distinta",
};

/**
 * La marca, su auditoría con lo que se encontró y su evento (outbox, ADR 0003). Con SQL porque el tipo de la columna en
 * `db/esquema.ts` todavía no nombra los estados de T1-299; la base acota el cambio (trigger `intencion_de_pdf_se_concilia`, 0014).
 * Devuelve cómo quedó: una trabada solo puede quedar `asentada`; con cualquier otra marca no escribe nada y sigue
 * `pendiente` (T1-400).
 */
async function marcar(
  trx: Trx,
  { ahora, trabadas }: Corrida,
  intencion: Examinada,
  estado: Marca,
  detalle: Record<string, unknown>,
): Promise<EstadoDeLaConciliacionDePdf> {
  if (estado !== "asentada" && trabadas.has(intencion.id)) return "pendiente";
  await sql`update bienes.intenciones_de_pdf_del_acta set estado = ${estado}
             where id = ${intencion.id} and estado = ${intencion.estado}`.execute(trx);
  await auditar<TablasDeBienes>(trx, {
    actor: ACTOR_DE_LA_CONCILIACION_DE_PDFS_DEL_ACTA,
    accion: ACCIONES[estado],
    recurso: recursoDeIntencionDePdf(intencion.id),
    despues: {
      intencion: { id: intencion.id, tipo: intencion.tipo, clave: intencion.clave, huella: intencion.huella },
      estadoAnterior: intencion.estado,
      estado,
      ...detalle,
    },
  });
  await publicar(trx, {
    ...EVENTOS_DE_BIENES.pdfDelActaConciliado,
    datos: {
      intencionId: intencion.id,
      inventarioId: intencion.inventarioId,
      empresaId: intencion.empresaId,
      linea: intencion.linea,
      tipo: intencion.tipo,
      documentoId: intencion.documentoId,
      estadoAnterior: intencion.estado,
      estado,
      huella: intencion.huella,
      en: ahora.toISOString(),
      autor: ACTOR_DE_LA_CONCILIACION_DE_PDFS_DEL_ACTA,
    } satisfies DatosPdfDelActaConciliado,
  });
  return estado;
}

/** Una alerta de manipulación del almacén: nivel `error` (o `warn` si el log no lo tiene), nunca con el contenido. */
export function alertar(log: LogDeLaConciliacionDePdfs | undefined, objeto: object, mensaje: string): void {
  if (log?.error) log.error(objeto, mensaje);
  else log?.warn(objeto, mensaje);
}

/**
 * El lote de la corrida: las pendientes viejas primero, después las fallidas más nuevas que el tope. Deja afuera las que
 * tiene una carga u otra corrida; las suelta al terminar la consulta y cada una se vuelve a elegir al conciliarla.
 */
async function elegirLote(db: Db, limite: Date, topeDeLasFallidas: Date, lote: number): Promise<Examinada[]> {
  const filas = await db
    .selectFrom("bienes.intenciones_de_pdf_del_acta")
    .select(["id", "inventario_id", "empresa_id", "linea", "tipo", "documento_id", "archivo_clave", "huella"])
    .select(["tamano", "estado", "lecturas_vencidas"])
    .where((eb) =>
      eb.or([
        eb.and([eb("estado", "=", "pendiente"), eb("registrada_en", "<", limite)]),
        eb.and([eb("estado", "=", "fallida"), eb("registrada_en", ">=", topeDeLasFallidas)]),
      ]),
    )
    .orderBy(sql`estado = 'fallida'`)
    .orderBy("registrada_en")
    .orderBy("id")
    .limit(lote)
    .forUpdate()
    .skipLocked()
    .execute();
  return filas.map((fila) => ({
    id: fila.id,
    inventarioId: fila.inventario_id,
    empresaId: fila.empresa_id,
    linea: fila.linea,
    tipo: fila.tipo,
    documentoId: fila.documento_id,
    clave: fila.archivo_clave,
    huella: fila.huella,
    tamano: Number(fila.tamano),
    estado: fila.estado === "fallida" ? "fallida" : "pendiente",
    lecturasVencidas: Number(fila.lecturas_vencidas),
  }));
}

/** Elige y bloquea en la misma consulta esa intención si sigue en su estado; `false` si otra la cerró o la tiene. */
async function tomarIntencion(trx: Trx, { id, estado }: Examinada): Promise<boolean> {
  const fila = await trx
    .selectFrom("bienes.intenciones_de_pdf_del_acta")
    .select("id")
    .where("id", "=", id)
    .where("estado", "=", estado)
    .forUpdate()
    .skipLocked()
    .executeTakeFirst();
  return fila !== undefined;
}

/** Lo que se decide de una intención cuyo archivo está, o estuvo, en el almacén. */
export type Decision = {
  estado: Exclude<Marca, "fallida">;
  hallazgo: Exclude<HallazgoDePdf, "archivo-ausente"> | "asentado";
  version: string;
  /** La recalculada, o `null` si el contenido no se leyó entero. */
  huella: string | null;
  /** Lo que va en la auditoría. */
  detalle: Record<string, unknown>;
  alerta: { objeto: object; mensaje: string } | null;
};

/**
 * En qué estado queda una intención según lo que se encontró, qué va en la auditoría y qué se alerta. No escribe nada. Es
 * el mismo criterio para la conciliación y para el cierre manual (T1-534).
 */
export async function decidir(
  hallazgo: Extract<Hallazgo, { tipo: "esta" | "tamano-distinto" | "borrada" }>,
  intencion: IntencionBuscada,
  documentoQueLaNombra: () => Promise<{ id: string; version: string } | null>,
): Promise<Decision> {
  const { version } = hallazgo;
  if (hallazgo.tipo === "tamano-distinto") {
    // T1-354: no es el PDF de la intención. No se bajó (pasa el tope y el registrado), se dejó de bajar al pasar el
    // esperado o, sin metadato, es más largo, se haya terminado de leer o no (T1-565).
    const { tamano, huella, huellaDelMetadato } = hallazgo;
    return {
      estado: "huella-distinta",
      hallazgo: "tamano-distinto",
      version,
      huella,
      detalle: {
        motivo: "tamano-distinto",
        tamanoDeLaIntencion: intencion.tamano,
        encontrado: { version, tamano, huella, huellaDelMetadato, ...porQueSinHuella(hallazgo) },
      },
      alerta: {
        objeto: { version, tamanoDeLaIntencion: intencion.tamano, tamanoEncontrado: tamano },
        mensaje: "El PDF del acta en el almacén no tiene el tamaño de su intención: posible manipulación del almacén",
      },
    };
  }
  const { huella } = hallazgo;
  if (hallazgo.tipo === "borrada") {
    const retenida = { version, huella };
    return {
      estado: "borrada-con-retencion",
      hallazgo: "marca-de-borrado",
      version,
      huella,
      detalle: { retenida, marcaDeBorrado: hallazgo.marcaDeBorrado },
      alerta: {
        objeto: { versionRetenida: version, ...retenida },
        mensaje:
          "El PDF del acta tiene una marca de borrado encima de su versión retenida: posible manipulación del almacén",
      },
    };
  }
  const { tamano, huellaDelMetadato } = hallazgo;
  const encontrado = { version, huella, huellaDelMetadato, ...(tamano === undefined ? {} : { tamano }) };
  if (huella !== intencion.huella) {
    return {
      estado: "huella-distinta",
      hallazgo: "otra-huella",
      version,
      huella,
      detalle: { encontrado },
      alerta: {
        objeto: { version, huellaDeLaIntencion: intencion.huella, huellaRecalculada: huella },
        mensaje: "El PDF del acta en el almacén no tiene la huella de su intención: posible manipulación del almacén",
      },
    };
  }
  const { historial } = hallazgo;
  if (historial.length > 0) {
    // T1-354: la clave se escribió más de una vez (`subir` escribe una sola). Con una marca de borrado en el medio,
    // alguien borró el PDF y lo volvió a subir, aunque sean los mismos bytes.
    const conMarca = historial.some((v) => v.marcaDeBorrado);
    const motivo = conMarca ? "re-subida-despues-de-un-borrado" : "otras-versiones-en-la-clave";
    return {
      estado: conMarca ? "borrada-con-retencion" : "huella-distinta",
      hallazgo: motivo,
      version,
      huella,
      detalle: { motivo, encontrado, historial },
      alerta: {
        objeto: {
          version,
          motivo,
          historial: historial.map((v) => ({ version: v.version, marcaDeBorrado: v.marcaDeBorrado })),
        },
        mensaje: "El PDF del acta se escribió más de una vez en su clave del almacén: posible manipulación del almacén",
      },
    };
  }
  const documento = await documentoQueLaNombra();
  if (documento && (documento.id !== intencion.documentoId || documento.version !== version)) {
    // T1-354: la fila que nombra la clave registró otra versión (u otro documento): lo vigente no es lo registrado.
    const registrado = { documentoId: documento.id, version: documento.version };
    const motivo = "no-es-la-version-registrada";
    return {
      estado: "huella-distinta",
      hallazgo: motivo,
      version,
      huella,
      detalle: { motivo, registrado, encontrado },
      alerta: {
        objeto: { version, registrado },
        mensaje:
          "El PDF del acta en el almacén no es la versión que registró el acta o la comunicación: posible manipulación del almacén",
      },
    };
  }
  if (documento) {
    const detalle = { documentoId: documento.id, encontrado };
    return { estado: "asentada", hallazgo: "asentado", version, huella, detalle, alerta: null };
  }
  // ADR 0002: el archivo queda en el almacén; la marca y la auditoría lo dejan a la vista.
  const motivo = hallazgo.huellaDelMetadato === null ? "archivo-sin-huella" : "sin-fila-que-lo-nombre";
  return { estado: "huerfana", hallazgo: motivo, version, huella, detalle: { motivo, encontrado }, alerta: null };
}

/** Concilia una intención con la fila ya bloqueada. Devuelve cómo quedó, o `null` si una fallida siguió igual. */
async function conciliarUna(
  trx: Trx,
  deps: Corrida,
  intencion: Examinada,
): Promise<EstadoDeLaConciliacionDePdf | null> {
  const plazoMs = deps.plazoDeLectura ?? PLAZO_DE_LA_LECTURA_DE_UN_PDF_MS;
  const tamanoMaximo = deps.tamanoMaximoDeArchivo ?? TAMANO_MAXIMO_PREDETERMINADO;
  const hallazgo = await buscarEnElAlmacen(deps.almacen, intencion, deps.senal, plazoMs, tamanoMaximo);
  const sinCambios = intencion.estado === "pendiente" ? "pendiente" : null;
  // Su línea superó el máximo, o el lote entero el tope: no se marca por ningún motivo. El error ya fue al log (T1-400).
  if (hallazgo.tipo !== "error" && deps.mirado.protegidas.has(intencion.id)) return sinCambios;
  switch (hallazgo.tipo) {
    case "error": {
      // Red, credenciales, bucket, plazo: queda como estaba para la próxima corrida. En el log, nunca el contenido ni lo que
      // contestó el almacén (T1-557).
      const { error, motivo } = hallazgo;
      const objeto = {
        intencionId: intencion.id,
        clave: intencion.clave,
        estado: intencion.estado,
        motivo,
        error: detalleDelError(error),
      };
      if (motivo === "demasiadas-versiones") {
        // T1-354: `subir` escribe una sola vez por clave; más de 100 entradas son reescrituras o marcas a propósito.
        alertar(
          deps.log,
          objeto,
          "La clave del PDF del acta tiene más versiones y marcas de borrado de las que se listan: posible manipulación del almacén",
        );
        return sinCambios;
      }
      if (motivo === "lectura-vencida") {
        // T1-354: se cuenta en la misma transacción (el trigger de la 0015 solo deja sumar de a una).
        const { rows } = await sql<{ lecturas_vencidas: number }>`
          update bienes.intenciones_de_pdf_del_acta set lecturas_vencidas = lecturas_vencidas + 1
           where id = ${intencion.id} and estado = ${intencion.estado}
          returning lecturas_vencidas`.execute(trx);
        const lecturasVencidas = Number(rows[0]?.lecturas_vencidas ?? intencion.lecturasVencidas + 1);
        if (lecturasVencidas >= LECTURAS_VENCIDAS_PARA_ALERTAR) {
          alertar(
            deps.log,
            { ...objeto, lecturasVencidas, plazoMs },
            `No se pudo leer el PDF del acta en plazo en ${lecturasVencidas} corridas seguidas: sigue ${intencion.estado}`,
          );
          return sinCambios;
        }
        deps.log?.warn(
          { ...objeto, lecturasVencidas, plazoMs },
          `No se pudo conciliar el PDF del acta con el almacén: sigue ${intencion.estado}`,
        );
        return sinCambios;
      }
      deps.log?.warn(objeto, `No se pudo conciliar el PDF del acta con el almacén: sigue ${intencion.estado}`);
      return sinCambios;
    }
    case "ausente":
      // Una fallida que sigue sin estar no deja rastro: ni auditoría ni log (revisión de la PR #309).
      if (intencion.estado === "fallida") return null;
      // T1-400: sin un PDF asentado que confirme el almacén no se da por perdida ninguna (el aviso ya fue al log).
      if (!deps.almacenComprobado) return sinCambios;
      if (!deps.mirado.sospechosas.has(intencion.id)) {
        deps.log?.warn(
          { intencionId: intencion.id, motivo: "archivo-ausente" },
          "El PDF del acta cambió en el almacén durante la corrida: sigue pendiente para la próxima",
        );
        return sinCambios;
      }
      return marcar(trx, deps, intencion, "fallida", { motivo: "archivo-ausente" });
    default: {
      const { estado, detalle, alerta } = await decidir(hallazgo, intencion, () =>
        documentoQueLaNombra(trx, intencion),
      );
      const quedo = await marcar(trx, deps, intencion, estado, detalle);
      if (alerta)
        alertar(deps.log, { intencionId: intencion.id, clave: intencion.clave, ...alerta.objeto }, alerta.mensaje);
      return quedo;
    }
  }
}

/**
 * Sin ningún PDF asentado con el que comprobar el almacén, avisa cuántas pendientes hay en el lote: la corrida puede
 * terminar en verde y, sin este aviso, las que faltan quedarían paradas sin que nadie lo vea (T1-400).
 */
function avisarSinComprobar(log: LogDeLaConciliacionDePdfs | undefined, pendientes: number): void {
  if (pendientes === 0) return;
  log?.warn(
    { pendientes },
    "No hay ningún PDF asentado con el que comprobar el almacén: la corrida no marca fallida ninguna de las pendientes",
  );
}

/**
 * Concilia las intenciones `pendiente` de los PDF del acta registradas antes de la antigüedad mínima y vuelve a mirar
 * las `fallida` más nuevas que el tope (REQ-BIE-006; ADR 0002): comprueba el almacén y mira el lote (T1-400, ver la
 * cabecera) y después, una por transacción. Idempotente: una corrida que se corta deja cada intención como estaba o ya
 * conciliada.
 */
export async function conciliarPdfsDelActa(
  deps: DependenciasDeLaConciliacionDePdfs,
): Promise<ResultadoDeLaConciliacionDePdfs> {
  const ahora = (deps.reloj ?? relojDelSistema).ahora();
  const limite = new Date(ahora.getTime() - ANTIGUEDAD_MINIMA_DE_UNA_INTENCION_MS);
  const topeDeLasFallidas = new Date(ahora.getTime() - TOPE_PARA_REEXAMINAR_UNA_FALLIDA_MS);
  const resultado: ResultadoDeLaConciliacionDePdfs = { asentadas: [], huerfanas: [], fallidas: [], pendientes: [] };
  const anotar = (estado: EstadoDeLaConciliacionDePdf, id: string) => {
    switch (estado) {
      case "asentada":
        return resultado.asentadas.push(id);
      case "huerfana":
        return resultado.huerfanas.push(id);
      case "fallida":
        return resultado.fallidas.push(id);
      case "pendiente":
        return resultado.pendientes.push(id);
      case "borrada-con-retencion":
        resultado.borradasConRetencion ??= [];
        return resultado.borradasConRetencion.push(id);
      case "huella-distinta":
        resultado.huellasDistintas ??= [];
        return resultado.huellasDistintas.push(id);
    }
  };
  const comprobacion: ComprobacionDeLaCorrida = { ...deps, origen: PDFS_DEL_ACTA, textos: TEXTOS_DE_LOS_PDF };
  const ultimo = await comprobarElAlmacen(comprobacion);
  const lote = await elegirLote(deps.db, limite, topeDeLasFallidas, deps.lote ?? LOTE_DE_LA_CONCILIACION_DE_PDFS);
  const pendientes = lote.filter((i) => i.estado === "pendiente");
  if (!ultimo) avisarSinComprobar(deps.log, pendientes.length);
  const mirado = await mirarElLote(
    deps,
    pendientes.map((i) => ({ ...i, empresaDelBien: i.empresaId })),
    TEXTOS_DE_LOS_PDF,
  );
  if (mirado === null) return resultado;
  const idsPendientes = pendientes.map((i) => i.id);
  const controles = ultimo ? await comprobarLosControles(comprobacion, ultimo, idsPendientes) : SIN_CONTROLES;
  if (controles === null) return resultado;
  const { fallidos, trabadas } = controles;
  const corrida: Corrida = { ...deps, ahora, almacenComprobado: ultimo !== null, mirado, trabadas };
  /** Las fallidas de una línea que superó su tope tampoco se tocan. */
  const lineaFrenada = (i: Examinada) =>
    mirado.lineas.some((l) => l.superaElTope && l.linea === i.linea && l.empresaId === i.empresaId);
  const errores: ErroresDeLaCorrida = { primeros: [], total: 0 };
  for (const intencion of lote) {
    if (deps.senal?.aborted) break;
    if (lineaFrenada(intencion)) {
      if (intencion.estado === "pendiente") anotar("pendiente", intencion.id);
      continue;
    }
    /** Si la transacción llegó a tomar la intención; sin eso, el error es de la base y no hay con qué seguir. */
    let tomada = false;
    let estado: EstadoDeLaConciliacionDePdf | null;
    try {
      estado = await deps.db.transaction().execute(async (trx) => {
        tomada = await tomarIntencion(trx, intencion);
        return tomada ? conciliarUna(trx, corrida, intencion) : null;
      });
    } catch (error) {
      if (!tomada) throw error;
      registrarError(deps.log, intencion.id, error, errores, TEXTOS_DE_LOS_PDF);
      estado = intencion.estado === "pendiente" ? "pendiente" : null;
    }
    if (estado) anotar(estado, intencion.id);
  }
  if (superoAlgunTope(mirado)) {
    throw new FallaSistemicaDelAlmacen(mirado, errores.primeros, errores.total, resultado, TEXTOS_DE_LOS_PDF);
  }
  if (fallidos[0]) {
    const { primeros, total } = errores;
    throw new ControlesCercanosSinComprobar(fallidos[0], fallidos, primeros, total, resultado, TEXTOS_DE_LOS_PDF);
  }
  if (errores.total > 0) {
    throw new ConciliacionConErrores(errores.primeros, errores.total, resultado, TEXTOS_DE_LOS_PDF);
  }
  return resultado;
}
