// Los dos controles de la conciliación de fotos antes de escribir (T1-393; REQ-BIE-005; contrato 6.1.5 y 6.3.5; ADR
// 0002): `fallida` es un estado final, así que una corrida con el almacén equivocado (otro bucket que la API, sin
// retención COMPLIANCE, o con más días de retención) marcaría como perdidas hasta un lote por hora de fotos que sí se
// subieron.
//   1. `comprobarElAlmacen`: la foto `guardada` más reciente tiene que estar en el almacén de este proceso.
//   2. `mirarElLote`: se consultan todas las pendientes de la corrida, sin escribir nada; si en una línea la mayoría
//      falta o no está retenida (`esFallaSistemica`), no se toca ninguna de esa línea; si pasa en el lote entero, no se
//      marca ninguna de esas en ninguna línea.
// Los errores de este archivo los guarda pg-boss (`pgboss.job.output`): llevan el motivo, el id de la foto y cuentas,
// nunca el error crudo del almacén (su mensaje va al log).
import type { ArchivoConsultado } from "@crm/archivos";
import { esFallaSistemica, superaElMaximoPorLinea } from "../dominio/fallaSistemica.ts";
import { retencionSuficiente } from "../dominio/retencionDeLaFoto.ts";
import type { Db } from "./comun.ts";
import type {
  AlmacenDeLaConciliacionDeFotos,
  ErrorDeUnaFoto,
  LogDeLaConciliacion,
  ResultadoDeLaConciliacion,
} from "./conciliacionDeFotos.ts";

/** El código del error: el SQLSTATE de PostgreSQL, el de Node (`ECONNRESET`) o el de un `ErrorDeDominio`. */
export const codigoDelError = (error: unknown): string | null => {
  const codigo = typeof error === "object" && error !== null ? (error as { code?: unknown; codigo?: unknown }) : {};
  if (typeof codigo.code === "string") return codigo.code;
  if (typeof codigo.codigo === "string") return codigo.codigo;
  return null;
};

/** El código de un error del almacén o, si no tiene, su nombre (`AccessDenied`). */
export const codigoDelErrorDelAlmacen = (error: unknown): string | null =>
  codigoDelError(error) ?? (error instanceof Error ? error.name : null);

/** El detalle de un error del almacén para el log (el mensaje de S3 no trae datos de la fila). */
export const detalleDelError = (error: unknown) =>
  error instanceof Error ? { nombre: error.name, mensaje: error.message } : String(error);

/** Lo que se encontró de la retención de una versión, con la mínima exigida (fechas ISO, para la auditoría y el log). */
export type RetencionDelHallazgo = {
  modo: "COMPLIANCE" | "GOVERNANCE" | null;
  bloqueadoHasta: string | null;
  modificadoEn: string;
  minimaExigida: string;
};

/**
 * La retención de una versión que no alcanza la mínima del almacén de este proceso, con la tolerancia de
 * `retencionSuficiente` (T1-285); `null` si alcanza. La mínima se cuenta desde el `LastModified` de S3.
 */
export function retencionInsuficiente(
  almacen: Pick<AlmacenDeLaConciliacionDeFotos, "retencionMinimaDesde">,
  consultado: ArchivoConsultado,
): RetencionDelHallazgo | null {
  const minimaExigida = almacen.retencionMinimaDesde(consultado.modificadoEn);
  if (retencionSuficiente(consultado, minimaExigida)) return null;
  return {
    modo: consultado.modoBloqueo,
    bloqueadoHasta: consultado.bloqueadoHasta?.toISOString() ?? null,
    modificadoEn: consultado.modificadoEn.toISOString(),
    minimaExigida: minimaExigida.toISOString(),
  };
}

/** Por qué la foto `guardada` de la comprobación previa no confirma el almacén. */
export type MotivoSinComprobar = "archivo-ausente" | "otra-version" | "sin-retencion-compliance" | "error-del-almacen";

/** La foto `guardada` de la comprobación previa no está bien en el almacén de este proceso: no se marca ninguna. */
export class AlmacenSinComprobar extends Error {
  override name = "AlmacenSinComprobar";
  constructor(
    readonly motivo: MotivoSinComprobar,
    readonly fotoId: string,
    /** El código o el nombre del error del almacén, si lo hubo. */
    readonly codigo: string | null = null,
  ) {
    super(
      `La foto guardada ${fotoId} no se pudo comprobar en el almacén (${codigo ? `${motivo}: ${codigo}` : motivo}): la corrida no marcó ninguna foto`,
    );
  }
}

/** Lo que el almacén respondió por las fotos de una línea de una empresa (o del lote entero) al mirar el lote. */
export type CuentasDelTope = {
  ausentes: number;
  sinRetencion: number;
  /** Por cuántas fotos respondió el almacén (las que dieron error no cuentan). */
  respondidas: number;
  sinRespuesta: number;
};
export type CuentasDeLaLinea = CuentasDelTope & {
  empresaId: string;
  linea: string;
  /** Las ausentes o sin retención son la mayoría, desde el mínimo: la corrida no toca ninguna foto de la línea. */
  superaElTope: boolean;
  /** Son más de las que se cierran por corrida: no se marca ninguna de esas, y las sanas se concilian. */
  superaElMaximo: boolean;
};

/** Lo que se vio al mirar el lote, antes de escribir. */
export type LoteMirado = {
  /** Los ids de las ausentes o sin retención: las únicas que la corrida puede marcar por esos motivos. */
  sospechosas: ReadonlySet<string>;
  /** Las fotos de las líneas que superaron su tope: la corrida no las toca. */
  frenadas: ReadonlySet<string>;
  /** Las sospechosas que no se marcan por ningún motivo: su línea superó el máximo, o el lote entero, el tope. */
  protegidas: ReadonlySet<string>;
  /** Si el lote entero supera el tope: en ninguna línea se marca una ausente o sin retención. */
  loteEntero: boolean;
  cuentas: CuentasDelTope;
  lineas: CuentasDeLaLinea[];
};

export const superoAlgunTope = ({ loteEntero, lineas }: LoteMirado): boolean =>
  loteEntero || lineas.some((l) => l.superaElTope || l.superaElMaximo);

/**
 * Una línea, o el lote entero, superó el tope (`esFallaSistemica`). Se lanza al terminar la corrida, con las cuentas por
 * línea, cómo quedó cada foto (`resultado`) y, en `errors` y `total`, los mismos errores no transitorios de otras fotos
 * que llevaría `ConciliacionConErrores` (resumidos: pg-boss guarda este error).
 */
export class FallaSistemicaDelAlmacen extends AggregateError {
  override name = "FallaSistemicaDelAlmacen";
  readonly ausentes: number;
  readonly sinRetencion: number;
  readonly respondidas: number;
  readonly loteEntero: boolean;
  readonly lineas: CuentasDeLaLinea[];
  constructor(
    { cuentas, loteEntero, lineas }: LoteMirado,
    errores: ErrorDeUnaFoto[],
    readonly total: number,
    readonly resultado: ResultadoDeLaConciliacion,
  ) {
    const superadas = lineas
      .filter((l) => l.superaElTope || l.superaElMaximo)
      .map((l) => `${l.linea} de ${l.empresaId}`);
    const donde = [...superadas, ...(loteEntero ? ["el lote entero"] : [])].join(", ");
    super(
      errores,
      `De ${cuentas.respondidas} foto(s), ${cuentas.ausentes} no están en el almacén y ${cuentas.sinRetencion} no tienen la retención COMPLIANCE exigida. Superó el tope: ${donde}${total > 0 ? `. Además, ${total} foto(s) con un error no transitorio` : ""}`,
    );
    this.ausentes = cuentas.ausentes;
    this.sinRetencion = cuentas.sinRetencion;
    this.respondidas = cuentas.respondidas;
    this.loteEntero = loteEntero;
    this.lineas = lineas;
  }
}

/** Al log de error (o a `warn`, si el log no lo tiene). */
export function alLogDeError(log: LogDeLaConciliacion | undefined, objeto: object, mensaje: string) {
  if (log?.error) log.error(objeto, mensaje);
  else log?.warn(objeto, mensaje);
}

/** Una foto `guardada` con archivo, con la que se comprueba el almacén. */
export type FotoGuardada = { id: string; clave: string; version: string };

/** La `guardada` con archivo con el último intento más reciente, de cualquier empresa. */
export async function ultimaGuardada(db: Db): Promise<FotoGuardada | null> {
  const fila = await db
    .selectFrom("bienes.fotos_de_observacion")
    .select(["id", "archivo_clave", "archivo_version"])
    .where("estado", "=", "guardada")
    .where("archivo_version", "is not", null)
    .orderBy("intentada_en", "desc")
    .orderBy("id", "desc")
    .limit(1)
    .executeTakeFirst();
  return fila ? { id: fila.id, clave: String(fila.archivo_clave), version: String(fila.archivo_version) } : null;
}

/**
 * Comprueba que el almacén de este proceso es el de las fotos: la `guardada` con el último intento más reciente tiene
 * que estar en su clave, con la versión registrada y retenida en COMPLIANCE hasta la mínima de este almacén. Va en toda
 * corrida, aunque no haya pendientes: una configuración equivocada se ve antes de que haya una foto que marcar. Una
 * sola foto y no varias: si le falta el archivo, es una evidencia perdida y alguien tiene que mirarla.
 *
 * `false` si no hay ninguna `guardada` con archivo (las de antes de T1-135 eran solo metadatos). Si la foto no confirma
 * el almacén, o el almacén da error, lo deja en el log y lanza `AlmacenSinComprobar`.
 */
export async function comprobarElAlmacen({
  db,
  almacen,
  log,
}: {
  db: Db;
  almacen: AlmacenDeLaConciliacionDeFotos;
  log?: LogDeLaConciliacion;
}): Promise<boolean> {
  const guardada = await ultimaGuardada(db);
  if (!guardada) return false;
  await comprobarLaGuardada({
    almacen,
    guardada,
    aviso:
      "La foto guardada más reciente no se pudo comprobar en el almacén: la corrida no marca ninguna foto. Revisá que las ARCHIVOS_* del worker sean las de la API",
    ...(log ? { log } : {}),
  });
  return true;
}

/**
 * Exige que una `guardada` esté en su clave, con la versión registrada y la retención mínima de este almacén. Si no, o si
 * el almacén da error, deja `aviso` en el log con el motivo y lanza `AlmacenSinComprobar`. La usan la conciliación y el
 * cierre manual (T1-398).
 */
export async function comprobarLaGuardada({
  almacen,
  guardada,
  aviso,
  log,
}: {
  almacen: AlmacenDeLaConciliacionDeFotos;
  guardada: FotoGuardada;
  aviso: string;
  log?: LogDeLaConciliacion;
}): Promise<void> {
  const { clave } = guardada;
  const falla = (motivo: MotivoSinComprobar, detalle: object, codigo: string | null = null) => {
    alLogDeError(log, { motivo, fotoId: guardada.id, clave, ...detalle }, aviso);
    return new AlmacenSinComprobar(motivo, guardada.id, codigo);
  };
  let consultado: ArchivoConsultado | null;
  try {
    consultado = await almacen.consultar(clave);
  } catch (error) {
    const codigo = codigoDelErrorDelAlmacen(error);
    throw falla("error-del-almacen", { codigo, error: detalleDelError(error) }, codigo);
  }
  if (consultado === null) throw falla("archivo-ausente", {});
  if (consultado.version !== guardada.version) {
    throw falla("otra-version", { registrada: guardada.version, encontrada: consultado.version });
  }
  const retencion = retencionInsuficiente(almacen, consultado);
  if (retencion) throw falla("sin-retencion-compliance", { retencion });
}

/**
 * Consulta las claves del lote sin escribir nada y sin ninguna fila ni candado tomados, y aplica el tope
 * (`esFallaSistemica`) dos veces: a cada línea de cada empresa, para que las perdidas de una no frenen a las demás
 * (contrato 6.3.5: una foto sana que espera puede encontrar cerrado el informe de su línea), y al lote entero, que
 * detecta un almacén equivocado aunque las perdidas estén repartidas. Además, de cada línea se cierran a lo sumo
 * `MAXIMO_DE_PERDIDAS_POR_LINEA`: con más, aunque no sean la mayoría, no se marca ninguna. Lo superado va al log de error; el error lo lanza
 * la corrida al terminar. `null` si se abortó a mitad de camino (con el lote a medias no se sabe si la falla es
 * sistémica).
 *
 * Solo `consultar`: la huella recalculada (`leer`, que baja el archivo) no hace falta para esto y se mira al conciliar
 * cada foto. Un error al consultar una solo suma en `sinRespuesta`: si su línea no se frena, al conciliarla vuelve a
 * salir y ahí va al log.
 */
export async function mirarElLote(
  { almacen, log, senal }: { almacen: AlmacenDeLaConciliacionDeFotos; log?: LogDeLaConciliacion; senal?: AbortSignal },
  fotos: readonly { id: string; clave: string; empresaDelBien: string; linea: string }[],
): Promise<LoteMirado | null> {
  const sospechosas = new Set<string>();
  const porLinea = new Map<string, { cuentas: CuentasDeLaLinea; ids: string[] }>();
  const cuentas: CuentasDelTope = { ausentes: 0, sinRetencion: 0, respondidas: 0, sinRespuesta: 0 };
  for (const { id, clave, empresaDelBien: empresaId, linea } of fotos) {
    if (senal?.aborted) return null;
    const respuesta = CUENTA_DE[(await mirarLaFoto(almacen, clave)).tipo];
    const grupo = JSON.stringify([empresaId, linea]);
    const deLaLinea = porLinea.get(grupo) ?? {
      cuentas: {
        empresaId,
        linea,
        ausentes: 0,
        sinRetencion: 0,
        respondidas: 0,
        sinRespuesta: 0,
        superaElTope: false,
        superaElMaximo: false,
      },
      ids: [],
    };
    porLinea.set(grupo, deLaLinea);
    deLaLinea.ids.push(id);
    for (const suma of [cuentas, deLaLinea.cuentas]) {
      if (respuesta !== "sinRespuesta") suma.respondidas++;
      if (respuesta !== "sana") suma[respuesta]++;
    }
    if (respuesta === "ausentes" || respuesta === "sinRetencion") sospechosas.add(id);
  }
  if (senal?.aborted) return null;
  const frenadas = new Set<string>();
  const protegidas = new Set<string>();
  for (const { cuentas: deLaLinea, ids } of porLinea.values()) {
    deLaLinea.superaElTope = superaElTope(deLaLinea);
    deLaLinea.superaElMaximo = superaElMaximoPorLinea(deLaLinea.ausentes + deLaLinea.sinRetencion);
    if (!deLaLinea.superaElTope && !deLaLinea.superaElMaximo) continue;
    for (const id of ids) {
      if (deLaLinea.superaElTope) frenadas.add(id);
      if (sospechosas.has(id)) protegidas.add(id);
    }
    const donde = `de la línea ${deLaLinea.linea} de ${deLaLinea.empresaId}`;
    alLogDeError(
      log,
      deLaLinea,
      deLaLinea.superaElTope
        ? `La mayoría de las fotos ${donde} no está en el almacén o no tiene retención COMPLIANCE: no se marca ninguna de esa línea`
        : `Demasiadas fotos ${donde} no están en el almacén o no tienen retención COMPLIANCE: no se marca fallida ninguna de esas, y las sanas se concilian`,
    );
  }
  const loteEntero = superaElTope(cuentas);
  const lineas = [...porLinea.values()].map((l) => l.cuentas);
  // Si todas las sospechosas ya están protegidas por su línea, el tope del lote no cambia nada: alcanza con esos errores.
  if (loteEntero && protegidas.size < sospechosas.size) {
    for (const id of sospechosas) protegidas.add(id);
    alLogDeError(
      log,
      { ...cuentas, lineas },
      "La mayoría de las fotos de la corrida no está en el almacén o no tiene retención COMPLIANCE: ninguna de esas se marca fallida, en ninguna línea",
    );
  }
  return { sospechosas, frenadas, protegidas, loteEntero, cuentas, lineas };
}

const superaElTope = ({ ausentes, sinRetencion, respondidas }: CuentasDelTope) =>
  esFallaSistemica({ sospechosas: ausentes + sinRetencion, respondidas });

/** Lo que el almacén responde por la clave de una foto: si no está, si no cumple la retención o si está. */
export type FotoMirada =
  | { tipo: "archivo-ausente" }
  | { tipo: "sin-retencion-compliance"; version: string; retencion: RetencionDelHallazgo }
  | { tipo: "esta"; version: string }
  | { tipo: "error"; error: unknown };

/**
 * Mira una foto en el almacén con `consultar`, sin escribir nada. Lo usan el tope de la conciliación y el cierre manual
 * (T1-398), para que «no está» y «sin retención» quieran decir lo mismo en los dos.
 */
export async function mirarLaFoto(almacen: AlmacenDeLaConciliacionDeFotos, clave: string): Promise<FotoMirada> {
  try {
    const consultado = await almacen.consultar(clave);
    if (consultado === null) return { tipo: "archivo-ausente" };
    const { version } = consultado;
    const retencion = retencionInsuficiente(almacen, consultado);
    return retencion ? { tipo: "sin-retencion-compliance", version, retencion } : { tipo: "esta", version };
  } catch (error) {
    return { tipo: "error", error };
  }
}

/** Dónde cuenta una foto al mirar el lote. */
const CUENTA_DE = {
  "archivo-ausente": "ausentes",
  "sin-retencion-compliance": "sinRetencion",
  esta: "sana",
  error: "sinRespuesta",
} as const satisfies Record<FotoMirada["tipo"], string>;
