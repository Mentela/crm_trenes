// Conciliación de las fotos `pendiente` de las observaciones con el almacén (T1-206; REQ-BIE-005; contrato 6.1.5 y
// 6.3.5; ADR 0002). Una foto queda `pendiente` si la subida se cortó entre la intención (paso 1 de la carga de T1-135)
// y su versión (paso 3): nadie la cierra, no sale en la observación pero ocupa su huella y su lugar en el tope. La
// tarea programada `bienes.conciliar-fotos` (`src/worker.ts`) corre este caso de uso.
//
// Por cada pendiente cuyo último intento (`intentada_en`, T1-204) es más viejo que la antigüedad mínima, mira su clave
// en el almacén:
//   - el archivo está, su huella RECALCULADA (`leer`, no solo el metadato de `consultar`) es la de la intención, la
//     versión está retenida en COMPLIANCE hasta la mínima del almacén y su tipo es el de la intención (T1-285), y la
//     observación pasa los controles de `exigirObservable`: `guardada` con la versión, auditada y publicada;
//   - el archivo está pero la observación ya no se puede asentar (informe cerrado, bien en un informe cerrado, bien no
//     transferido o de otra empresa): `fallida`, con la versión encontrada en la auditoría (contrato 6.3.5). El archivo
//     queda en el almacén por la retención COMPLIANCE (ADR 0002);
//   - el archivo está con otra huella (metadato distinto o contenido que no coincide), sin huella (`archivo-sin-huella`,
//     no lo subió `subir`), sin retención COMPLIANCE suficiente (`sin-retencion-compliance`: escrito directo en S3, se
//     podría borrar) o con otro tipo (`otro-tipo`: se serviría con un tipo que la carga no validó), o no está (incluida
//     una marca de borrado): `fallida`. El archivo queda en el almacén como esté;
//   - cualquier otro error del almacén al conciliar una foto (no en la comprobación previa de T1-393, más abajo): sigue `pendiente` para la próxima corrida, y la corrida termina sin error. Es
//     una excepción explícita a la regla de los errores no transitorios de más abajo (revisión de la PR #402): un
//     almacén caído o mal configurado afecta a todas las fotos y la corrida siguiente lo vuelve a probar sin que nadie
//     tenga que reintentar el trabajo. Para que no pase inadvertido, el que no es de red ni de timeout
//     (`esErrorTransitorioDelAlmacen`: credenciales, AccessDenied, bucket inexistente, un objeto incompleto) va a
//     `error`, con el id de la foto, el código y el mensaje de S3 (no trae datos de la fila); el de red, de timeout, un
//     5xx o un 429 va a `warn`.
//
// `fallida` es final, así que antes de escribir la corrida comprueba el almacén (T1-393, `comprobacionDelAlmacen.ts`):
//   1. la foto `guardada` más reciente tiene que estar en el almacén de este proceso, con su versión y retenida. Si no
//      (otro bucket, sin COMPLIANCE, el almacén caído), no se marca ninguna y la corrida lanza `AlmacenSinComprobar`.
//      No se le exige el plazo de retención configurado: solo que esté en COMPLIANCE (T1-400).
//      Sin ninguna `guardada` no hay con qué comprobar: avisa en el log cuántas pendientes hay y no marca `fallida`
//      ninguna. Las que están en el almacén y pasan todos los controles sí quedan `guardada`: su huella recalculada y su
//      retención prueban por sí solas que ese archivo es el de la foto, y la corrida siguiente ya tiene con qué comprobar;
//   2. elige el lote y consulta todas sus claves sin escribir nada. En la línea de una empresa donde la mayoría falta o
//      no tiene retención COMPLIANCE (`esFallaSistemica`) no se toca ninguna foto; las demás líneas se concilian, para
//      que sus fotos sanas no esperen hasta encontrar cerrado su informe (contrato 6.3.5). Si es la mayoría del lote
//      entero, ninguna ausente o sin retención se marca, en ninguna línea, y las sanas se asientan igual. Si se superó
//      algún tope, la corrida lanza al terminar `FallaSistemicaDelAlmacen`, que lleva también los errores de las fotos.
//   3. por cada pendiente del lote, la `guardada` más cercana a su último intento tiene que pasar el mismo control que la
//      más reciente (T1-400): si la API o el worker pasaron por error a otro bucket y ya se guardó algo ahí, la más
//      reciente está bien y lo que quedó en el anterior parece perdido. Si una falla, solo quedan trabadas sus
//      pendientes: la que está bien se asienta (su propio archivo prueba que ese es su bucket) y la que no, sigue
//      `pendiente` sin ninguna marca. Las demás se concilian, para que una evidencia perdida no frene a todas las líneas
//      (contrato 6.3.5; revisión de la PR #441), y la corrida lanza al terminar `ControlesCercanosSinComprobar`. Las
//      trabadas que faltan cuentan para los topes de 2, y si se superó alguno se lanza ese error.
// Recién después concilia cada foto del lote, y vuelve a mirar el almacén con la fila bloqueada: lo que decide es eso y
// no lo que se vio al mirar el lote, que ya puede ser viejo. Una que falta ahí y no faltaba al mirar el lote (o que dio
// error) no pasó por el tope: queda `pendiente`.
//
// Cada foto va en su propia transacción, que la vuelve a elegir por id y la bloquea en la misma consulta (`for update
// skip locked`, con las mismas condiciones del lote): no pisa un reintento en curso de T1-204 ni otra corrida, y una
// pendiente cuyo reintento acaba de empezar no tiene la antigüedad. La fila queda bloqueada mientras se consulta el
// almacén; la escritura, la auditoría y el evento van en esa misma transacción (outbox, ADR 0003).
//
// Ocupado → se reintenta una vez: el bien `FOR SHARE`, el candado esperado con `lock_timeout` y después la fila (T1-300).
// La primera vez el candado del informe de la línea se pide sin esperar (`candadoDelInformeSinEsperar`), porque la
// fila de la foto ya está tomada. Si otra transacción lo tiene (otra corrida o una carga de fotos de la misma línea), la
// foto queda `ocupada`: si se diera por vista, la otra corrida podía saltearla por `skip locked` mientras esta todavía
// la tenía bloqueada, y ninguna de las dos la conciliaba hasta la hora siguiente (el intermitente de REQ-BIE-005). El
// reintento, en una transacción nueva, sigue el orden canónico de `observacionParaFotos` y del reintento de fotos de
// T1-204 (`agregarFotos`): fila del bien `FOR SHARE` (`bienDeLaObservacion`, como `observacionAutorizada` →
// `bienAutorizado` con `bloquear`), candado de la línea esperando (`candadoDelInforme`, como `exigirObservable`) y
// después la fila de la foto por id (`for update skip locked`, como `pendientesConHuella` pero sin esperarla), así no se
// traba con ellos. Si consigue la foto la asienta (el candado es reentrante en la sesión); si no, la otra corrida la
// cerró o la tiene, y queda en `pendientes`. La espera tiene tope (`ESPERA_DEL_CANDADO_DE_LA_LINEA_MS`; si vence, 55P03
// y la foto queda en `pendientes` sin error) y el reintento es uno solo (`REINTENTOS_DE_UNA_FOTO_OCUPADA`).
//
// La E/S al almacén (`buscarEnElAlmacen`: `consultar` y `leer`) nunca se hace con el candado de la línea tomado: va
// antes de pedirlo, porque la búsqueda no depende de él, y el reintento reusa la versión que encontró la primera vez
// (las versiones de S3 no cambian y quedan retenidas en COMPLIANCE). Un almacén que no responde retiene la fila de la
// foto, pero no frena el cierre del informe ni las cargas de fotos de esa línea.
//
// Un error inesperado en una foto (no del almacén ni del dominio) no corta la corrida: la foto sigue `pendiente` (su
// transacción se deshace entera, con la auditoría y el evento: ADR 0003), va al log sin el contenido y la corrida sigue
// con las demás (si no, la corrida siguiente la volvía a tomar primero y la conciliación quedaba trabada en ella). Pero
// no se lo traga (revisión de la PR #402): si es transitorio, `warn` y la foto queda para la próxima corrida, como un
// candado vencido del reintento; si no, `error` con el id de la foto y el código, y al terminar la corrida se lanza
// `ConciliacionConErrores` (un `AggregateError` con un resumen de esos errores y el resultado), para que pg-boss marque
// el trabajo fallido en vez de dejarlo en verde cada hora con una falla sistémica (REQ-BIE-005; contrato 6.3.5: una foto que nadie
// concilia ocupa su lugar sin asentarse). Transitorios (`esErrorTransitorio`), los que se resuelven solos reintentando
// la misma transacción: 55P03 (`lock_timeout`), 40001 (serialización), 40P01 (bloqueo mutuo), la clase 08 (conexión)
// y los cortes de red del driver `pg` (`ECONNRESET`, `ECONNREFUSED`, «Connection terminated»). Todo lo demás no lo es:
// 42501 (permiso), 42P01 (tabla inexistente), la clase 23 (integridad), la XX (interna) y cualquier error de código.
// El agregado no lleva los errores crudos: pg-boss guarda el error del trabajo en `pgboss.job.output` (`serialize-error`
// copia todas las propiedades, y el `detail` de un error de `pg` de la clase 23 trae los valores de la fila). Lleva, por
// foto, un `Error` nuevo con el id de la foto, el código y el nombre, y a lo sumo `TOPE_DE_ERRORES_EN_EL_AGREGADO`.
import type { Almacen, AlmacenS3, ArchivoConsultado } from "@crm/archivos";
import { auditar } from "@crm/auditoria";
import { sql } from "@crm/db";
import { publicar } from "@crm/eventos";
import { ErrorDeDominio, type Reloj, relojDelSistema } from "@crm/nucleo";
import { EVENTOS_DE_BIENES } from "../contratos.ts";
import type { TablasDeBienes } from "../db/esquema.ts";
import {
  alLogDeError,
  ControlesCercanosSinComprobar,
  codigoDelError,
  comprobarElAlmacen,
  comprobarLosControles,
  FallaSistemicaDelAlmacen,
  type LoteMirado,
  mirarElLote,
  type RetencionDelHallazgo,
  retencionInsuficiente,
  SIN_CONTROLES,
  superoAlgunTope,
  TEXTOS_DE_LAS_FOTOS,
  type Textos,
} from "./comprobacionDelAlmacen.ts";
import type { BienDeReferencia, Db, Trx } from "./comun.ts";
import { codigoDelErrorDelAlmacen, detalleDelError } from "./errorDelAlmacen.ts";
import {
  candadoDelInforme,
  candadoDelInformeSinEsperar,
  exigirObservableConCandado,
  observacionesPorId,
  publicada,
  recursoDeObservacion,
  sinRegistro,
} from "./observaciones.ts";
import { esCandadoVencido } from "./reclamos.ts";
import { auditarSinTextos } from "./textosDeLaAuditoria.ts";

/** Quién escribe la conciliación en la auditoría y en los eventos. */
export const ACTOR_DE_LA_CONCILIACION_DE_FOTOS = "sistema:bienes.conciliar-fotos";

/**
 * Antigüedad mínima del último intento de una pendiente para conciliarla: 1 h. Una carga (T1-135) sube a lo sumo el
 * `bodyLimit` de la ruta (el tamaño máximo de archivo, 50 MiB por omisión, por foto y hasta 10 fotos por pedido) con
 * los tiempos del cliente S3 de `@crm/archivos` (30 s por pedido, 3 intentos): bastante menos de una hora. Una pendiente
 * más nueva puede tener la subida en curso; marcarla `fallida` haría que el paso 3 de esa carga no la encuentre.
 */
export const ANTIGUEDAD_MINIMA_DE_UNA_PENDIENTE_MS = 60 * 60 * 1000;

/** Cuántas fotos concilia una corrida como mucho: el resto queda para la próxima (la tarea corre cada hora). */
export const LOTE_DE_LA_CONCILIACION = 500;

/**
 * Cuántas veces reintenta una corrida una foto que encontró ocupado el candado de su línea: una. La otra corrida tiene
 * el candado en una transacción de una sola foto y lo suelta enseguida; con un reintento que lo espera alcanza. Si el
 * candado lo tiene algo largo (un cierre del informe), reintentar más solo alarga la corrida: la foto queda pendiente
 * para la próxima (la tarea corre cada hora).
 */
export const REINTENTOS_DE_UNA_FOTO_OCUPADA = 1;

/**
 * Cuánto espera el reintento el candado de la línea (`lock_timeout` local): 3 s. Lo que lo tiene en una corrida o una
 * carga es una transacción corta, sin E/S al almacén (la búsqueda va antes del candado). Mientras se espera, el cierre
 * del informe y las cargas de fotos de esa línea esperan detrás, así que no puede ser largo; si vence, la foto queda
 * pendiente para la próxima corrida.
 */
export const ESPERA_DEL_CANDADO_DE_LA_LINEA_MS = 3_000;

/** El almacén con `consultar`, que en el puerto de `@crm/archivos` es opcional. */
export type AlmacenConConsulta = Almacen & Pick<AlmacenS3, "consultar">;

/**
 * El almacén de la conciliación de fotos: con `consultar` y la retención mínima con que `subir` escribe (T1-285), que
 * es la que se exige a la versión encontrada.
 */
export type AlmacenDeLaConciliacionDeFotos = AlmacenConConsulta & Pick<AlmacenS3, "retencionMinimaDesde">;

export const conConsulta = (almacen: Almacen): almacen is AlmacenConConsulta => typeof almacen.consultar === "function";

/** Con `consultar` y `retencionMinimaDesde`, que la conciliación de fotos exige a la versión encontrada (T1-285). */
export const conRetencionMinima = (almacen: Almacen): almacen is AlmacenDeLaConciliacionDeFotos =>
  conConsulta(almacen) &&
  typeof (almacen as Partial<AlmacenDeLaConciliacionDeFotos>).retencionMinimaDesde === "function";

/** El log de la corrida (el `log` del contexto del worker, pino). Sin `error`, los errores van a `warn`. */
export type LogDeLaConciliacion = {
  warn(objeto: object, mensaje?: string): void;
  error?(objeto: object, mensaje?: string): void;
};

export type DependenciasDeLaConciliacion = {
  db: Db;
  almacen: AlmacenDeLaConciliacionDeFotos;
  reloj?: Reloj;
  log?: LogDeLaConciliacion;
  /** Cuántas fotos como mucho (por omisión, `LOTE_DE_LA_CONCILIACION`). */
  lote?: number;
  /** Si se aborta (el trabajo venció o el worker se apaga), no toma más fotos. */
  senal?: AbortSignal;
};

/** Los ids de las fotos que la corrida dejó en cada estado. */
export type ResultadoDeLaConciliacion = { guardadas: string[]; fallidas: string[]; pendientes: string[] };

/** Cuántos errores lleva como mucho `ConciliacionConErrores` en `errors` (el total va en `total`). */
export const TOPE_DE_ERRORES_EN_EL_AGREGADO = 20;

/**
 * El resumen de un error no transitorio de una foto o de un PDF, con su id: sin el mensaje ni las demás propiedades del
 * error original.
 */
export type ErrorDeUnaFoto = Error & { fotoId?: string; intencionId?: string; code: string | null };

/** Los errores no transitorios de una corrida: el resumen de los primeros y cuántos fueron. */
export type ErroresDeLaCorrida = { primeros: ErrorDeUnaFoto[]; total: number };

/**
 * La corrida terminó, pero alguna foto falló con un error que no es transitorio (ver la cabecera): `errors`, el resumen
 * de los primeros `TOPE_DE_ERRORES_EN_EL_AGREGADO` (id de la foto, código y nombre, nunca el error crudo: pg-boss lo
 * guarda); `total`, cuántas fotos fallaron; `resultado`, cómo quedó cada foto (las que fallaron, en `pendientes`). La
 * lanza al final, no en la foto.
 */
export class ConciliacionConErrores<Resultado = ResultadoDeLaConciliacion> extends AggregateError {
  override name = "ConciliacionConErrores";
  constructor(
    errores: ErrorDeUnaFoto[],
    readonly total: number,
    readonly resultado: Resultado,
    { todas, unidad }: Textos = TEXTOS_DE_LAS_FOTOS,
  ) {
    super(errores, `La conciliación de ${todas} terminó con ${total} ${unidad} con un error no transitorio`);
  }
}

/** Los cortes de red del driver `pg`, que no traen SQLSTATE. */
const CORTES_DE_RED = new Set(["ECONNRESET", "ECONNREFUSED"]);

/** SQLSTATE que se resuelven solos reintentando (ver la cabecera). */
const SQLSTATE_TRANSITORIOS = new Set(["55P03", "40001", "40P01"]);

/** Si el error de una foto se resuelve solo en la próxima corrida (ver la cabecera). */
export function esErrorTransitorio(error: unknown): boolean {
  const codigo = codigoDelError(error);
  if (codigo !== null && (SQLSTATE_TRANSITORIOS.has(codigo) || codigo.startsWith("08") || CORTES_DE_RED.has(codigo))) {
    return true;
  }
  return error instanceof Error && error.message.includes("Connection terminated");
}

/** Nombres con que el cliente S3 dice que venció el tiempo o que lo frenaron (se resuelven solos). */
const DEMORAS_DEL_ALMACEN = new Set(["TimeoutError", "RequestTimeout", "RequestTimeoutException", "SlowDown"]);

/** Cortes de red que el cliente S3 deja pasar, además de los de `esErrorTransitorio`. */
const CORTES_DE_RED_DEL_ALMACEN = new Set(["ETIMEDOUT", "EPIPE", "EAI_AGAIN"]);

/**
 * Si un error del almacén (`consultar` o `leer`) es de red o de timeout: un corte de red, un timeout, un 5xx o un 429
 * de S3. Lo demás (credenciales, AccessDenied, bucket inexistente, un objeto incompleto) no se arregla solo y va a
 * `error` (ver la cabecera).
 */
export function esErrorTransitorioDelAlmacen(error: unknown): boolean {
  if (esErrorTransitorio(error)) return true;
  if (!(error instanceof Error)) return false;
  const codigo = codigoDelError(error);
  if (codigo !== null && CORTES_DE_RED_DEL_ALMACEN.has(codigo)) return true;
  if (DEMORAS_DEL_ALMACEN.has(error.name)) return true;
  const estado = (error as { $metadata?: { httpStatusCode?: unknown } }).$metadata?.httpStatusCode;
  return typeof estado === "number" && (estado >= 500 || estado === 429);
}

type Pendiente = {
  id: string;
  observacionId: string;
  empresaId: string;
  huella: string;
  clave: string;
  /** El tipo que validó la carga (`fotos_de_observacion.tipo`, migración 0008). */
  tipo: string;
  /** La línea del bien y su empresa al elegir el lote: el grupo del tope de falla sistémica (T1-393). */
  linea: string;
  empresaDelBien: string;
};

/** Lo que la corrida sabe antes de escribir (T1-393). */
type Corrida = DependenciasDeLaConciliacion & {
  /** Se concilian las pendientes con el último intento anterior a esta hora. */
  limite: Date;
  /** Si hay una foto `guardada` que confirmó el almacén: sin eso, no se marca `fallida` ninguna. */
  almacenComprobado: boolean;
  /** Lo que se vio al mirar el lote: solo se marcan por ausentes o sin retención las que ya estaban así. */
  mirado: LoteMirado;
  /** Las que tienen su control más cercano fallido: se asientan si están bien, pero no se marcan `fallida` (T1-400). */
  trabadas: ReadonlySet<string>;
};

/** Lo que dice el almacén de la clave de una pendiente. */
type Hallazgo =
  | { tipo: "esta"; version: string }
  | { tipo: "otra-huella"; version: string; metadato: string; recalculada: string | null }
  | { tipo: "sin-retencion-compliance"; version: string; retencion: RetencionDelHallazgo }
  | { tipo: "otro-tipo"; version: string; encontrado: string }
  | { tipo: "sin-huella" }
  | { tipo: "ausente" }
  | { tipo: "error"; error: unknown };

const conCodigo = (error: unknown, codigo: string) => error instanceof ErrorDeDominio && error.codigo === codigo;

/**
 * Mira la clave en el almacén. Con una huella en el metadato igual a la de la intención, lee la versión para que
 * `leer` recalcule el SHA-256 del contenido: el metadato solo no alcanza (una escritura directa en S3 puede ponerlo).
 * Antes de dar la versión por buena exige la retención y el tipo (T1-285): una escritura directa con el contenido
 * correcto pero sin COMPLIANCE se podría borrar (ADR 0002; técnico 17.2.2), y con otro `ContentType` se serviría con un
 * tipo que la carga nunca validó.
 */
async function buscarEnElAlmacen(almacen: AlmacenDeLaConciliacionDeFotos, foto: Pendiente): Promise<Hallazgo> {
  let consultado: ArchivoConsultado | null;
  try {
    consultado = await almacen.consultar(foto.clave);
  } catch (error) {
    // Ese objeto no lo subió `subir` y no se va a arreglar solo: no es un error del almacén.
    if (conCodigo(error, "archivo-sin-huella")) return { tipo: "sin-huella" };
    return { tipo: "error", error };
  }
  if (consultado === null) return { tipo: "ausente" };
  const { version } = consultado;
  if (consultado.huella !== foto.huella) {
    return { tipo: "otra-huella", version, metadato: consultado.huella, recalculada: null };
  }
  try {
    const leido = await almacen.leer({ clave: foto.clave, version });
    if (leido.huella !== foto.huella) {
      return { tipo: "otra-huella", version, metadato: consultado.huella, recalculada: leido.huella };
    }
  } catch (error) {
    // El contenido no coincide con el metadato: `leer` no devuelve la huella recalculada.
    if (conCodigo(error, "huella-no-coincide")) {
      return { tipo: "otra-huella", version, metadato: consultado.huella, recalculada: null };
    }
    return { tipo: "error", error };
  }
  // La mínima se cuenta desde el `LastModified` de S3 (`modificadoEn`), no desde `registrada_en`: es el reloj con que S3
  // hace cumplir el bloqueo y quien escribe directo no lo elige (T1-285).
  // Ojo: la retención es la del almacén de ESTE proceso (`ARCHIVOS_RETENCION_DIAS` del worker), no la que usó la API al
  // subir. Si el worker tiene más días que la API, o se suben los días con fotos pendientes en vuelo, una foto subida
  // legítimamente por `subir` queda `fallida` (estado final) con `sin-retencion-compliance`; el archivo sigue retenido
  // en el bucket, no se pierde, pero la foto no se asienta. Por eso `ARCHIVOS_RETENCION_DIAS` tiene que ser igual en la
  // API y en el worker, y no se sube mientras haya fotos `pendiente` (bajarlo no tiene este efecto). Revisión de la
  // PR #346.
  const retencion = retencionInsuficiente(almacen, consultado);
  if (retencion) return { tipo: "sin-retencion-compliance", version, retencion };
  if (consultado.tipo !== foto.tipo) return { tipo: "otro-tipo", version, encontrado: consultado.tipo };
  return { tipo: "esta", version };
}

/** El bien de la observación con su versión vigente, `FOR SHARE` (no cambia de ubicación ni de clase mientras tanto). */
async function bienDeLaObservacion(trx: Trx, observacionId: string, empresa: string): Promise<BienDeReferencia> {
  const fila = await trx
    .selectFrom("bienes.observaciones as o")
    .innerJoin("bienes.bienes as b", "b.id", "o.bien_id")
    .innerJoin("bienes.versiones_bien as v", (j) =>
      j.onRef("v.bien_id", "=", "b.id").on(sql<boolean>`v.vigente_hasta is null`),
    )
    .select(["b.id", "b.empresa_id", "b.linea", "b.ramal", "v.clase", "v.tipo"])
    .where("o.id", "=", observacionId)
    .where("o.empresa_id", "=", empresa)
    .forShare("b")
    .executeTakeFirstOrThrow();
  return {
    id: fila.id,
    empresaId: fila.empresa_id,
    linea: fila.linea,
    ramal: fila.ramal,
    clase: fila.clase,
    tipo: fila.tipo,
  };
}

/**
 * Los controles de `exigirObservable` para el sistema (sin usuario ni alcance): la empresa de la observación es la del
 * bien (revisión de la PR #220) y, con el candado de la línea, el bien sigue transferido, no entró a un informe cerrado
 * y el informe inicial de su línea sigue abierto (contrato 6.3.5). Devuelve el motivo por el que no se asienta, `null`
 * si se asienta, o `ocupado` si otra transacción tiene el candado de la línea.
 *
 * `estaCerrado` lee el informe de la línea: el cierre manual (T1-536), que no asienta nada, lo hace sin el candado.
 */
export async function motivoParaNoAsentar(
  trx: Trx,
  foto: { observacionId: string; empresaId: string },
  estaCerrado: (trx: Trx, empresa: string, linea: string) => Promise<boolean | null> = candadoDelInformeSinEsperar,
): Promise<string | null | "ocupado"> {
  const bien = await bienDeLaObservacion(trx, foto.observacionId, foto.empresaId);
  if (bien.empresaId !== foto.empresaId) return "bien-de-otra-empresa";
  const cerrado = await estaCerrado(trx, bien.empresaId, bien.linea);
  if (cerrado === null) return "ocupado";
  try {
    await exigirObservableConCandado(trx, bien, cerrado);
    return null;
  } catch (error) {
    if (error instanceof ErrorDeDominio) return error.codigo;
    throw error;
  }
}

const intencion = (foto: Pendiente) => ({ id: foto.id, clave: foto.clave, huella: foto.huella });

/** Paso 3 de la carga, hecho por el sistema: como `completarCarga` de `observaciones.ts`. */
async function guardar(trx: Trx, foto: Pendiente, version: string): Promise<void> {
  const [anterior] = await observacionesPorId(trx, [foto.observacionId]);
  await trx
    .updateTable("bienes.fotos_de_observacion")
    .set({ estado: "guardada", archivo_version: version })
    .where("id", "=", foto.id)
    .where("estado", "=", "pendiente")
    .execute();
  const [observacion] = await observacionesPorId(trx, [foto.observacionId]);
  if (!anterior || !observacion) throw new Error(`La observación ${foto.observacionId} no existe`);
  await auditarSinTextos(trx, {
    de: "observacion",
    actor: ACTOR_DE_LA_CONCILIACION_DE_FOTOS,
    accion: "guardar-fotos",
    recurso: recursoDeObservacion(foto.observacionId),
    empresaId: observacion.empresaId,
    antes: anterior,
    despues: { ...observacion, versiones: [{ id: foto.id, version }] },
  });
  await publicar(trx, {
    ...EVENTOS_DE_BIENES.observacionAmpliada,
    datos: {
      ...publicada(observacion, ACTOR_DE_LA_CONCILIACION_DE_FOTOS),
      fotos: observacion.fotos.filter((f) => f.id === foto.id).map(sinRegistro),
    },
  });
}

/** La marca `fallida` (sin versión, la huella queda libre) y su auditoría, con lo que se encontró. */
async function marcarFallida(trx: Trx, foto: Pendiente, detalle: Record<string, unknown>): Promise<void> {
  await trx
    .updateTable("bienes.fotos_de_observacion")
    .set({ estado: "fallida" })
    .where("id", "=", foto.id)
    .where("estado", "=", "pendiente")
    .execute();
  await auditar<TablasDeBienes>(trx, {
    actor: ACTOR_DE_LA_CONCILIACION_DE_FOTOS,
    accion: "marcar-foto-fallida",
    recurso: recursoDeObservacion(foto.observacionId),
    despues: { foto: intencion(foto), ...detalle },
  });
}

/**
 * `fallida` con su auditoría, o `pendiente` si el almacén no se pudo comprobar con ninguna foto guardada (T1-393: el
 * aviso con la cantidad ya fue al log al empezar la corrida). Tampoco se marca una `protegida` (su línea superó el máximo
 * o el lote entero, el tope), por ningún motivo: una sin retención puede tener además otra huella. El error ya fue al log.
 * Ni una `trabada`: si está pero no se pudo asentar, lo que se encontró va al log, porque la auditoría no lo lleva.
 */
async function darPorFallida(
  trx: Trx,
  corrida: Corrida,
  foto: Pendiente,
  detalle: Record<string, unknown>,
): Promise<"fallida" | "pendiente"> {
  if (!corrida.almacenComprobado || corrida.mirado.protegidas.has(foto.id)) return "pendiente";
  if (corrida.trabadas.has(foto.id)) {
    if (detalle.motivo !== "archivo-ausente") {
      alLogDeError(
        corrida.log,
        { trabada: true, fotoId: foto.id, clave: foto.clave, ...detalle },
        "La foto no se puede asentar, y no se marca fallida porque no se pudo comprobar la guardada más cercana: sigue pendiente",
      );
    }
    return "pendiente";
  }
  await marcarFallida(trx, foto, detalle);
  return "fallida";
}

/**
 * `fallida` por un motivo que cuenta para el tope de falla sistémica (ausente o sin retención): solo si ya estaba así
 * al mirar el lote. Si no, el almacén cambió durante la corrida y el tope no la contó: sigue `pendiente` (T1-393).
 */
async function darPorPerdida(
  trx: Trx,
  corrida: Corrida,
  foto: Pendiente,
  detalle: { motivo: "archivo-ausente" | "sin-retencion-compliance" } & Record<string, unknown>,
): Promise<"fallida" | "pendiente"> {
  if (corrida.mirado.sospechosas.has(foto.id)) return darPorFallida(trx, corrida, foto, detalle);
  corrida.log?.warn(
    { fotoId: foto.id, motivo: detalle.motivo },
    "La foto cambió en el almacén durante la corrida: sigue pendiente para la próxima",
  );
  return "pendiente";
}

/** Las pendientes viejas desde su último intento (T1-204), no desde el registro: una recién reintentada no lo es. */
const pendientesViejas = (db: Db | Trx, limite: Date) =>
  db.selectFrom("bienes.fotos_de_observacion").where("estado", "=", "pendiente").where("intentada_en", "<", limite);

/**
 * El lote de la corrida, de la más vieja a la más nueva. Con `skip locked` deja afuera las que tiene un reintento en
 * curso u otra corrida; las suelta al terminar la consulta (no hay transacción abierta) y cada una se vuelve a elegir y
 * bloquear al conciliarla.
 */
async function elegirLote(db: Db, limite: Date, lote: number): Promise<Pendiente[]> {
  const filas = await db
    .selectFrom("bienes.fotos_de_observacion as f")
    .innerJoin("bienes.observaciones as o", "o.id", "f.observacion_id")
    .innerJoin("bienes.bienes as b", "b.id", "o.bien_id")
    .select(["f.id", "f.observacion_id", "f.empresa_id", "f.huella", "f.archivo_clave", "f.tipo"])
    .select(["b.linea", "b.empresa_id as empresa_del_bien"])
    .where("f.estado", "=", "pendiente")
    .where("f.intentada_en", "<", limite)
    .orderBy("f.intentada_en")
    .orderBy("f.id")
    .limit(lote)
    .forUpdate("f")
    .skipLocked()
    .execute();
  return filas.map((fila) => ({
    id: fila.id,
    observacionId: fila.observacion_id,
    empresaId: fila.empresa_id,
    huella: fila.huella,
    // Una pendiente siempre tiene clave (`pendiente_sin_version`, migración 0008).
    clave: String(fila.archivo_clave),
    // Y tipo: clave, tipo y tamaño van juntos (`archivo_completo`, migración 0008).
    tipo: String(fila.tipo),
    linea: fila.linea,
    empresaDelBien: fila.empresa_del_bien,
  }));
}

/** Elige y bloquea en la misma consulta esa pendiente; `false` si otra la cerró o la tiene, o si la están reintentando. */
async function tomarPendiente(trx: Trx, foto: Pendiente, limite: Date): Promise<boolean> {
  const fila = await pendientesViejas(trx, limite)
    .select("id")
    .where("id", "=", foto.id)
    .forUpdate()
    .skipLocked()
    .executeTakeFirst();
  return fila !== undefined;
}

/** Cómo quedó una foto en una transacción; `ocupada` lleva la versión encontrada, para asentarla en el reintento. */
type Conciliada = "guardada" | "fallida" | "pendiente" | { ocupada: string };

/** Asienta la versión encontrada si la observación lo permite (contrato 6.3.5), con la fila de la foto bloqueada. */
async function asentar(trx: Trx, corrida: Corrida, foto: Pendiente, version: string): Promise<Conciliada> {
  const motivo = await motivoParaNoAsentar(trx, foto);
  if (motivo === "ocupado") return { ocupada: version };
  if (motivo !== null) {
    // Contrato 6.3.5: cerrado el informe no se asienta nada nuevo.
    return darPorFallida(trx, corrida, foto, { motivo, version });
  }
  await guardar(trx, foto, version);
  return "guardada";
}

/** Concilia una pendiente con la fila ya bloqueada. Devuelve cómo quedó. */
async function conciliarUna(trx: Trx, corrida: Corrida, foto: Pendiente): Promise<Conciliada> {
  const hallazgo = await buscarEnElAlmacen(corrida.almacen, foto);
  switch (hallazgo.tipo) {
    case "error": {
      // Red, credenciales, bucket: queda para la próxima corrida, sin error en la corrida (excepción explícita, ver la
      // cabecera). En el log, nunca el contenido; lo que no es de red ni de timeout, a `error`.
      const { error } = hallazgo;
      const objeto = {
        fotoId: foto.id,
        clave: foto.clave,
        codigo: codigoDelErrorDelAlmacen(error),
        error: detalleDelError(error),
      };
      if (esErrorTransitorioDelAlmacen(error)) {
        corrida.log?.warn(objeto, "No se pudo conciliar la foto con el almacén: sigue pendiente");
      } else {
        const mensaje = "El almacén rechazó la consulta de la foto (no es de red ni de timeout): sigue pendiente";
        alLogDeError(corrida.log, objeto, mensaje);
      }
      return "pendiente";
    }
    case "ausente":
      // Incluye la marca de borrado: `consultar` da null aunque la versión bloqueada siga en el bucket.
      return darPorPerdida(trx, corrida, foto, { motivo: "archivo-ausente" });
    case "sin-huella":
      return darPorFallida(trx, corrida, foto, { motivo: "archivo-sin-huella" });
    case "otra-huella":
      return darPorFallida(trx, corrida, foto, {
        motivo: "otra-huella",
        version: hallazgo.version,
        huellas: { intencion: foto.huella, metadato: hallazgo.metadato, recalculada: hallazgo.recalculada },
      });
    case "sin-retencion-compliance":
      return darPorPerdida(trx, corrida, foto, {
        motivo: "sin-retencion-compliance",
        version: hallazgo.version,
        retencion: hallazgo.retencion,
      });
    case "otro-tipo":
      return darPorFallida(trx, corrida, foto, {
        motivo: "otro-tipo",
        version: hallazgo.version,
        tipos: { intencion: foto.tipo, encontrado: hallazgo.encontrado },
      });
    case "esta":
      return asentar(trx, corrida, foto, hallazgo.version);
  }
}

/**
 * El reintento de una foto `ocupada`, en una transacción nueva y en el orden canónico (ver la cabecera): el bien
 * `FOR SHARE`, el candado de la línea esperando a lo sumo `ESPERA_DEL_CANDADO_DE_LA_LINEA_MS` y la fila de la foto por
 * id. Asienta la versión que encontró la primera vez, sin volver al almacén. Si vence la espera (55P03) o la foto ya no
 * está pendiente o la tiene otra transacción, sigue `pendiente`.
 */
async function reintentarOcupada(corrida: Corrida, foto: Pendiente, version: string): Promise<Conciliada> {
  try {
    return await corrida.db.transaction().execute(async (trx) => {
      const { rows } = await sql<{ previo: string }>`select current_setting('lock_timeout') as previo`.execute(trx);
      await sql`select set_config('lock_timeout', ${`${ESPERA_DEL_CANDADO_DE_LA_LINEA_MS}ms`}, true)`.execute(trx);
      const bien = await bienDeLaObservacion(trx, foto.observacionId, foto.empresaId);
      await candadoDelInforme(trx, bien.empresaId, bien.linea);
      // Con el candado tomado, el resto de la transacción como la primera vez: vuelve el tope que tenía.
      await sql`select set_config('lock_timeout', ${rows[0]?.previo ?? "0"}, true)`.execute(trx);
      if (!(await tomarPendiente(trx, foto, corrida.limite))) return "pendiente";
      return asentar(trx, corrida, foto, version);
    });
  } catch (error) {
    if (esCandadoVencido(error)) return { ocupada: version };
    throw error;
  }
}

/** Reintenta una foto `ocupada` hasta `REINTENTOS_DE_UNA_FOTO_OCUPADA` veces; si sigue ocupada, al log. */
async function reintentar(
  corrida: Corrida,
  { foto, estado }: { foto: Pendiente; estado: Conciliada },
): Promise<Conciliada> {
  let actual = estado;
  for (let reintento = 1; typeof actual === "object" && reintento <= REINTENTOS_DE_UNA_FOTO_OCUPADA; reintento++) {
    actual = await reintentarOcupada(corrida, foto, actual.ocupada);
    if (typeof actual === "object") {
      corrida.log?.warn(
        { fotoId: foto.id, reintentos: reintento },
        "El candado del informe de la línea siguió ocupado: la foto sigue pendiente",
      );
    }
  }
  return actual;
}

/**
 * Concilia las fotos `pendiente` cuyo último intento pasó la antigüedad mínima (REQ-BIE-005; contrato 6.3.5): comprueba
 * el almacén y mira el lote entero (T1-393, ver la cabecera) y después, una por transacción, hasta el lote. Idempotente:
 * una corrida que se corta deja cada foto como estaba o ya conciliada.
 */
export async function conciliarFotosPendientes(deps: DependenciasDeLaConciliacion): Promise<ResultadoDeLaConciliacion> {
  const ahora = (deps.reloj ?? relojDelSistema).ahora();
  const limite = new Date(ahora.getTime() - ANTIGUEDAD_MINIMA_DE_UNA_PENDIENTE_MS);
  const resultado: ResultadoDeLaConciliacion = { guardadas: [], fallidas: [], pendientes: [] };
  const ultima = await comprobarElAlmacen(deps);
  if (!ultima) await avisarSinComprobar(deps, limite);
  const lote = await elegirLote(deps.db, limite, deps.lote ?? LOTE_DE_LA_CONCILIACION);
  const mirado = await mirarElLote(deps, lote);
  if (mirado === null) return resultado;
  const controles = ultima
    ? await comprobarLosControles(
        deps,
        ultima,
        lote.map((f) => f.id),
      )
    : SIN_CONTROLES;
  if (controles === null) return resultado;
  const { fallidos, trabadas } = controles;
  const corrida: Corrida = { ...deps, limite, almacenComprobado: ultima !== null, mirado, trabadas };
  /** Los errores no transitorios (su resumen): se lanzan al terminar, después de seguir con las demás fotos. */
  const errores: ErroresDeLaCorrida = { primeros: [], total: 0 };
  for (const foto of lote) {
    if (deps.senal?.aborted) break;
    if (mirado.frenadas.has(foto.id)) {
      resultado.pendientes.push(foto.id);
      continue;
    }
    /** Si la transacción llegó a tomar la foto, para no perderla si después sale un error. */
    let tomada = false;
    let estado: Conciliada | null;
    try {
      estado = await deps.db.transaction().execute(async (trx) => {
        tomada = await tomarPendiente(trx, foto, limite);
        return tomada ? conciliarUna(trx, corrida, foto) : null;
      });
      if (estado !== null) estado = await reintentar(corrida, { foto, estado });
    } catch (error) {
      // Sin la foto tomada, el error es de la base: no hay con qué seguir.
      if (!tomada) throw error;
      registrarError(deps.log, foto.id, error, errores, TEXTOS_DE_LAS_FOTOS);
      estado = "pendiente";
    }
    // La cerró o la tiene otra corrida, o la están reintentando.
    if (estado === null) continue;
    if (estado === "guardada") resultado.guardadas.push(foto.id);
    else if (estado === "fallida") resultado.fallidas.push(foto.id);
    else resultado.pendientes.push(foto.id);
  }
  if (superoAlgunTope(mirado)) {
    throw new FallaSistemicaDelAlmacen(mirado, errores.primeros, errores.total, resultado);
  }
  if (fallidos[0]) {
    throw new ControlesCercanosSinComprobar(fallidos[0], fallidos, errores.primeros, errores.total, resultado);
  }
  if (errores.total > 0) throw new ConciliacionConErrores(errores.primeros, errores.total, resultado);
  return resultado;
}

/**
 * Sin ninguna foto guardada con la que comprobar el almacén, avisa cuántas pendientes hay (todas, no solo el lote): la
 * corrida termina en verde y, sin este aviso, quedarían paradas sin que nadie lo vea (T1-393).
 */
async function avisarSinComprobar({ db, log }: DependenciasDeLaConciliacion, limite: Date): Promise<void> {
  const { cantidad } = await pendientesViejas(db, limite)
    .select((eb) => eb.fn.countAll<string>().as("cantidad"))
    .executeTakeFirstOrThrow();
  const pendientes = Number(cantidad);
  if (pendientes === 0) return;
  log?.warn(
    { pendientes },
    "No hay ninguna foto guardada con la que comprobar el almacén: la corrida no marca fallida ninguna de las pendientes",
  );
}

/**
 * Al log el error de una foto o de un PDF, sin el contenido ni el mensaje (puede traer datos): el id, el nombre y el
 * código. Transitorio, `warn`; si no, `error` y su resumen a `errores` (nunca el error crudo: ver la cabecera), para
 * lanzarlo al terminar la corrida.
 */
export function registrarError(
  log: LogDeLaConciliacion | undefined,
  id: string,
  error: unknown,
  errores: ErroresDeLaCorrida,
  { campo, todas }: Textos,
) {
  const objeto = {
    [campo]: id,
    codigo: codigoDelError(error),
    nombre: error instanceof Error ? error.name : typeof error,
  };
  const { codigo, nombre } = objeto as { codigo: string | null; nombre: string };
  if (esErrorTransitorio(error)) {
    log?.warn(objeto, `Error transitorio al conciliar ${todas}: sigue pendiente para la próxima corrida`);
    return;
  }
  errores.total++;
  if (errores.primeros.length < TOPE_DE_ERRORES_EN_EL_AGREGADO) {
    const resumen = new Error(`${campo === "fotoId" ? "foto" : "intención"} ${id}: ${codigo ?? nombre}`);
    errores.primeros.push(Object.assign(resumen, { name: nombre, code: codigo, [campo]: id }));
  }
  alLogDeError(log, objeto, `Error inesperado al conciliar ${todas}: sigue como estaba y la corrida termina con error`);
}
