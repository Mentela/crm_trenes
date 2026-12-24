// Los controles de las conciliaciones de fotos y de PDF del acta antes de escribir (T1-393, T1-400; REQ-BIE-005 y
// REQ-BIE-006; contrato 5.4.2, 6.1.5 y 6.3.5; ADR 0002): una marca es final, así que una corrida con el almacén
// equivocado (otro bucket que la API, o sin retención COMPLIANCE) daría por perdidos hasta un lote por hora de archivos
// que sí se subieron. Lo de acá habla de fotos; de los PDF, `pdfsDeControl.ts` trae de dónde salen y los textos.
//   1. `comprobarElAlmacen`: la foto `guardada` más reciente tiene que estar en el almacén de este proceso.
//   2. `mirarElLote`: se consultan todas las pendientes de la corrida, sin escribir nada; si en una línea la mayoría
//      falta o no está retenida (`esFallaSistemica`), no se toca ninguna de esa línea; si pasa en el lote entero, no se
//      marca ninguna de esas en ninguna línea.
//   3. `comprobarLosControles`: también la `guardada` más cercana a cada una que se va a dar por perdida: si el proceso
//      pasó por error a otro bucket y ya guardó algo ahí, la más reciente está y lo del anterior parece perdido.
// Los errores de este archivo los guarda pg-boss (`pgboss.job.output`): llevan el motivo, el id de la foto y cuentas,
// nunca el error crudo del almacén (su mensaje va al log).
import type { ArchivoConsultado } from "@crm/archivos";
import { sql } from "@crm/db";
import { esFallaSistemica, superaElMaximoPorLinea } from "../dominio/fallaSistemica.ts";
import { retencionSuficiente } from "../dominio/retencionDeLaFoto.ts";
import type { Db } from "./comun.ts";
import type {
  AlmacenConConsulta,
  AlmacenDeLaConciliacionDeFotos,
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

/** Cómo nombran los avisos y los errores lo que se concilia. */
export type Textos = {
  /** El campo del log y del error con el id. */
  campo: "fotoId" | "intencionId";
  laGuardada: string;
  ninguna: string;
  todas: string;
  unidad: string;
};

export const TEXTOS_DE_LAS_FOTOS: Textos = {
  campo: "fotoId",
  laGuardada: "La foto guardada",
  ninguna: "ninguna foto",
  todas: "las fotos",
  unidad: "foto(s)",
};

/** Por qué la foto `guardada` de la comprobación previa no confirma el almacén. */
export type MotivoSinComprobar = "archivo-ausente" | "otra-version" | "sin-retencion-compliance" | "error-del-almacen";

/**
 * Una foto `guardada` (o un PDF asentado) de control no está bien en el almacén de este proceso: no se marca
 * ninguna. Lleva el id en `fotoId` o en `intencionId`.
 */
export class AlmacenSinComprobar extends Error {
  override name = "AlmacenSinComprobar";
  declare readonly fotoId?: string;
  declare readonly intencionId?: string;
  constructor(
    readonly motivo: MotivoSinComprobar,
    id: string,
    /** El código o el nombre del error del almacén, si lo hubo. */
    readonly codigo: string | null = null,
    textos: Textos = TEXTOS_DE_LAS_FOTOS,
  ) {
    super(
      `${textos.laGuardada} ${id} no se pudo comprobar en el almacén (${codigo ? `${motivo}: ${codigo}` : motivo}): la corrida no marcó ${textos.ninguna}`,
    );
    Object.assign(this, { [textos.campo]: id });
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
export class FallaSistemicaDelAlmacen<Resultado = ResultadoDeLaConciliacion> extends AggregateError {
  override name = "FallaSistemicaDelAlmacen";
  readonly ausentes: number;
  readonly sinRetencion: number;
  readonly respondidas: number;
  readonly loteEntero: boolean;
  readonly lineas: CuentasDeLaLinea[];
  constructor(
    { cuentas, loteEntero, lineas }: LoteMirado,
    errores: Error[],
    readonly total: number,
    readonly resultado: Resultado,
    { unidad }: Textos = TEXTOS_DE_LAS_FOTOS,
  ) {
    const superadas = lineas
      .filter((l) => l.superaElTope || l.superaElMaximo)
      .map((l) => `${l.linea} de ${l.empresaId}`);
    const donde = [...superadas, ...(loteEntero ? ["el lote entero"] : [])].join(", ");
    super(
      errores,
      `De ${cuentas.respondidas} ${unidad}, ${cuentas.ausentes} no están en el almacén y ${cuentas.sinRetencion} no tienen la retención COMPLIANCE exigida. Superó el tope: ${donde}${total > 0 ? `. Además, ${total} ${unidad} con un error no transitorio` : ""}`,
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

/** Una foto `guardada` con archivo (o un PDF asentado), con la que se comprueba el almacén. */
export type FotoGuardada = { id: string; clave: string; version: string };

type Fragmento = ReturnType<typeof sql>;

/** De dónde salen las guardadas (`id`, `clave`, `version`, `momento`) y las pendientes (`id`, `momento`). */
export type OrigenDeLosControles = { guardadas: Fragmento; pendientes: Fragmento };

/** Las fotos, por su último intento. El índice parcial `fotos_de_observacion_guardadas` (0017) es para esto. */
const FOTOS: OrigenDeLosControles = {
  guardadas: sql`(select id, archivo_clave as clave, archivo_version as version, intentada_en as momento
                    from bienes.fotos_de_observacion where estado = 'guardada' and archivo_version is not null)`,
  pendientes: sql`(select id, intentada_en as momento from bienes.fotos_de_observacion)`,
};

/** La guardada más reciente de ese origen, de cualquier empresa. */
export async function ultimaDe(db: Db, { guardadas }: OrigenDeLosControles): Promise<FotoGuardada | null> {
  const { rows } = await sql<FotoGuardada>`
    select g.id, g.clave, g.version from ${guardadas} as g order by g.momento desc, g.id desc limit 1`.execute(db);
  return rows[0] ?? null;
}

/** La `guardada` con archivo con el último intento más reciente, de cualquier empresa. */
export const ultimaGuardada = (db: Db): Promise<FotoGuardada | null> => ultimaDe(db, FOTOS);

/** Una `guardada` con la que se comprueba el almacén, y las pendientes de las que es la más cercana. */
export type FotoDeControl = FotoGuardada & { ultimaGuardada: boolean; fotos: string[] };

/**
 * Las guardadas con las que se comprueba el almacén, de cualquier empresa y sin repetir: `ultima` y, por cada pendiente,
 * la más cercana anterior a su último intento (o del mismo instante) o, si no hay, la más cercana posterior. La última
 * sola no alcanza: si la API pasó por error a otro bucket y ya guardó ahí, está bien, y una pendiente que quedó en el
 * bucket anterior parece perdida. Una consulta SQL para todas.
 */
export async function controlesDe(
  db: Db,
  { guardadas, pendientes }: OrigenDeLosControles,
  ultima: FotoGuardada,
  ids: readonly string[],
): Promise<FotoDeControl[]> {
  const controles = new Map<string, FotoDeControl>([[ultima.id, { ...ultima, ultimaGuardada: true, fotos: [] }]]);
  if (ids.length === 0) return [...controles.values()];
  const { rows } = await sql<FotoGuardada & { foto_id: string }>`
    select p.id as foto_id, c.id, c.clave, c.version
      from ${pendientes} as p
      cross join lateral (
        select * from (
          (select g.id, g.clave, g.version, 1 as orden from ${guardadas} as g
            where g.momento <= p.momento order by g.momento desc, g.id desc limit 1)
          union all
          (select g.id, g.clave, g.version, 2 from ${guardadas} as g
            where g.momento > p.momento order by g.momento, g.id limit 1)
        ) as cercanas
        order by orden
        limit 1
      ) as c
     where p.id in (${sql.join([...ids])})
     order by p.id`.execute(db);
  for (const { foto_id, id, clave, version } of rows) {
    const control = controles.get(id) ?? { id, clave, version, ultimaGuardada: false, fotos: [] };
    control.fotos.push(foto_id);
    controles.set(id, control);
  }
  return [...controles.values()];
}

/** `controlesDe` las fotos, con la última: las del cierre manual (T1-398). Vacía si no hay ninguna `guardada`. */
export async function fotosDeControl(db: Db, ids: readonly string[]): Promise<FotoDeControl[]> {
  const ultima = await ultimaGuardada(db);
  return ultima ? controlesDe(db, FOTOS, ultima, ids) : [];
}

/** Con qué se comprueba el almacén de una corrida. */
export type ComprobacionDeLaCorrida = {
  db: Db;
  almacen: AlmacenConConsulta;
  log?: LogDeLaConciliacion;
  senal?: AbortSignal;
  /** Por omisión, las fotos. */
  origen?: OrigenDeLosControles;
  textos?: Textos;
};

const avisoDeLaCorrida = ({ laGuardada, ninguna }: Textos) =>
  `${laGuardada} de control no se pudo comprobar en el almacén: la corrida no marca ${ninguna}. Revisá que las ARCHIVOS_* del worker sean las de la API`;

/**
 * Comprueba que el almacén de este proceso es el de las fotos: la `guardada` con el último intento más reciente tiene
 * que pasar `comprobarLaGuardada`. Va en toda corrida, aunque no haya pendientes: una configuración equivocada se ve
 * antes de que haya una foto que marcar. Una sola foto y no varias: si le falta el archivo, es una evidencia perdida y
 * alguien tiene que mirarla.
 *
 * Devuelve la comprobada, o `null` si no hay ninguna `guardada` con archivo (las de antes de T1-135 eran solo
 * metadatos). Si la foto no confirma el almacén, o el almacén da error, lo deja en el log y lanza `AlmacenSinComprobar`.
 */
export async function comprobarElAlmacen(corrida: ComprobacionDeLaCorrida): Promise<FotoGuardada | null> {
  const { db, almacen, log, origen = FOTOS, textos = TEXTOS_DE_LAS_FOTOS } = corrida;
  const guardada = await ultimaDe(db, origen);
  if (!guardada) return null;
  await comprobarLaGuardada({ almacen, guardada, aviso: avisoDeLaCorrida(textos), textos, ...(log ? { log } : {}) });
  return guardada;
}

/**
 * Comprueba la guardada más cercana a cada una que la corrida va a dar por perdida (`controlesDe`): las sospechosas que
 * no frenó ningún tope. No vuelve a consultar `ultima`, que ya pasó (T1-400). Lanza `AlmacenSinComprobar` con la primera
 * que falle. `false` si la corrida se abortó antes de terminar.
 */
export async function comprobarLosControles(
  corrida: ComprobacionDeLaCorrida,
  ultima: FotoGuardada,
  { sospechosas, protegidas }: LoteMirado,
): Promise<boolean> {
  const { db, almacen, log, senal, origen = FOTOS, textos = TEXTOS_DE_LAS_FOTOS } = corrida;
  const perdidas = [...sospechosas].filter((id) => !protegidas.has(id));
  for (const guardada of await controlesDe(db, origen, ultima, perdidas)) {
    if (guardada.ultimaGuardada) continue;
    if (senal?.aborted) return false;
    await comprobarLaGuardada({ almacen, guardada, aviso: avisoDeLaCorrida(textos), textos, ...(log ? { log } : {}) });
  }
  return !senal?.aborted;
}

/**
 * Exige que una `guardada` esté en su clave, con la versión registrada y en modo COMPLIANCE. No le exige el plazo
 * configurado (T1-400): si se sube `ARCHIVOS_RETENCION_DIAS`, las de antes no lo cumplen y siguen probando que el almacén
 * es el correcto. Si no, o si el almacén da error, deja `aviso` en el log con el motivo y lanza `AlmacenSinComprobar`.
 * La usan las dos conciliaciones y el cierre manual (T1-398).
 */
export async function comprobarLaGuardada({
  almacen,
  guardada,
  aviso,
  log,
  textos = TEXTOS_DE_LAS_FOTOS,
}: {
  almacen: AlmacenConConsulta;
  guardada: FotoGuardada;
  aviso: string;
  log?: LogDeLaConciliacion;
  textos?: Textos;
}): Promise<void> {
  const { id, clave } = guardada;
  const falla = (motivo: MotivoSinComprobar, detalle: object, codigo: string | null = null) => {
    alLogDeError(log, { motivo, [textos.campo]: id, clave, ...detalle }, aviso);
    return new AlmacenSinComprobar(motivo, id, codigo, textos);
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
  const { modoBloqueo: modo, bloqueadoHasta } = consultado;
  if (modo !== "COMPLIANCE") {
    const retencion = { modo, bloqueadoHasta: bloqueadoHasta?.toISOString() ?? null };
    throw falla("sin-retencion-compliance", { retencion });
  }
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
  { todas, ninguna }: Textos = TEXTOS_DE_LAS_FOTOS,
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
        ? `La mayoría de ${todas} ${donde} no está en el almacén o no tiene retención COMPLIANCE: no se marca ${ninguna} de esa línea`
        : `De ${todas} ${donde}, más del máximo por corrida no está en el almacén o no tiene retención COMPLIANCE: no se da por perdida ${ninguna} de la línea, y lo que está bien se concilia`,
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
      `La mayoría de ${todas} de la corrida no está en el almacén o no tiene retención COMPLIANCE: no se da por perdida ${ninguna}, en ninguna línea`,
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
