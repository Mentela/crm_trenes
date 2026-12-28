// Los controles de las conciliaciones de fotos y de PDF del acta antes de escribir (T1-393, T1-400; REQ-BIE-005 y
// REQ-BIE-006; contrato 5.4.2, 6.1.5 y 6.3.5; ADR 0002): una marca es final, así que una corrida con el almacén
// equivocado (otro bucket que la API, o sin retención COMPLIANCE) daría por perdidos hasta un lote por hora de archivos
// que sí se subieron. Lo de acá habla de fotos; de los PDF, `pdfsDeControl.ts` trae de dónde salen y los textos.
//   1. `comprobarElAlmacen`: la foto `guardada` más reciente tiene que estar en el almacén de este proceso.
//   2. `mirarElLote`: se consultan todas las pendientes de la corrida, sin escribir nada; si en una línea la mayoría
//      falta o no está retenida (`esFallaSistemica`), no se toca ninguna de esa línea; si pasa en el lote entero, no se
//      marca ninguna de esas en ninguna línea.
//   3. `comprobarLosControles`: también la `guardada` más cercana a cada pendiente: si el proceso pasó por error a otro
//      bucket y ya guardó algo ahí, la más reciente está y lo del anterior parece perdido. Si falla, traba solo a esas
//      pendientes: se pueden asentar, pero no reciben ninguna marca negativa (revisión de la PR #441).
// Los errores de este archivo los guarda pg-boss (`pgboss.job.output`): llevan el motivo, el id de la foto y cuentas,
// nunca el error crudo del almacén (su mensaje va al log).
import type { ArchivoConsultado } from "@crm/archivos";
import { sql } from "@crm/db";
import {
  HALLAZGOS_DE_FOTO_PERDIDA,
  type HallazgoDeFotoPerdida,
  MAXIMO_DE_CONTROLES_SALTEADOS,
} from "../dominio/cierreDeFotos.ts";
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
  /** Los del cierre manual, enteros, que van al log. */
  cierre: { noConfirma: string; faltaUnLado: string; salteada: string };
};

export const TEXTOS_DE_LAS_FOTOS: Textos = {
  campo: "fotoId",
  laGuardada: "La foto guardada",
  ninguna: "ninguna foto",
  todas: "las fotos",
  unidad: "foto(s)",
  cierre: {
    noConfirma:
      "Una foto guardada no se pudo comprobar en el almacén: no se cierra a mano ninguna. Revisá que las ARCHIVOS_* de la API sean las de siempre",
    faltaUnLado: "No hay una foto guardada que esté bien de ese lado de la pedida, dentro del tope",
    salteada: "Una foto guardada se perdió y se salteó al comprobar el almacén: hay que investigarla",
  },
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

/** Una guardada de control, distinta de la más reciente, que no pasó, y las pendientes de las que es la más cercana. */
export type ControlFallido = { id: string; motivo: MotivoSinComprobar; codigo: string | null; pendientes: string[] };

/** Lo que dejó `comprobarLosControles`. */
export type ControlesDeLaCorrida = {
  fallidos: ControlFallido[];
  /** Las pendientes con su control fallido: se pueden asentar, pero no reciben ninguna marca negativa. */
  trabadas: ReadonlySet<string>;
};

/** Sin ninguna guardada no hay controles, y tampoco se marca `fallida` ninguna. */
export const SIN_CONTROLES: ControlesDeLaCorrida = { fallidos: [], trabadas: new Set() };

/**
 * Falló el control más cercano a alguna pendiente, pero no el más reciente: la corrida trabó solo a esas y concilió las
 * demás. Se lanza al terminar, con el primer control que falló en `motivo`, `codigo` y el id, todos en `controles`, cómo
 * quedó cada una (`resultado`) y los errores no transitorios resumidos (`errors` y `total`).
 */
export class ControlesCercanosSinComprobar<Resultado = ResultadoDeLaConciliacion> extends AlmacenSinComprobar {
  constructor(
    primero: ControlFallido,
    readonly controles: ControlFallido[],
    readonly errors: Error[],
    readonly total: number,
    readonly resultado: Resultado,
    textos: Textos = TEXTOS_DE_LAS_FOTOS,
  ) {
    super(primero.motivo, primero.id, primero.codigo, textos);
    const { laGuardada, unidad } = textos;
    const trabadas = controles.reduce((suma, c) => suma + c.pendientes.length, 0);
    const conCodigo = primero.codigo ? `${primero.motivo}: ${primero.codigo}` : primero.motivo;
    this.message = `${laGuardada} ${primero.id} no se pudo comprobar en el almacén (${conCodigo}). Controles cercanos fallidos: ${controles.length}, con ${trabadas} pendiente(s) que no se dan por perdidas; las demás se conciliaron${total > 0 ? `. Además, ${total} ${unidad} con un error no transitorio` : ""}`;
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

/** `controlesDe` ese origen, con la última: los del cierre manual (T1-398). Vacía si no hay ninguna `guardada`. */
export async function fotosDeControl(
  db: Db,
  ids: readonly string[],
  origen: OrigenDeLosControles = FOTOS,
): Promise<FotoDeControl[]> {
  const ultima = await ultimaDe(db, origen);
  return ultima ? controlesDe(db, origen, ultima, ids) : [];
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

/** Por qué una guardada no confirma el almacén, con lo que va al log. */
type FallaDelControl = { motivo: MotivoSinComprobar; codigo: string | null; detalle: object };

/**
 * Mira si una `guardada` está en su clave, con la versión registrada y en modo COMPLIANCE; `null` si está bien. No le
 * exige el plazo configurado (T1-400): si se sube `ARCHIVOS_RETENCION_DIAS`, las de antes no lo cumplen y siguen
 * probando que el almacén es el correcto.
 */
async function revisarLaGuardada(almacen: AlmacenConConsulta, guardada: FotoGuardada): Promise<FallaDelControl | null> {
  let consultado: ArchivoConsultado | null;
  try {
    consultado = await almacen.consultar(guardada.clave);
  } catch (error) {
    const codigo = codigoDelErrorDelAlmacen(error);
    return { motivo: "error-del-almacen", codigo, detalle: { codigo, error: detalleDelError(error) } };
  }
  if (consultado === null) return { motivo: "archivo-ausente", codigo: null, detalle: {} };
  if (consultado.version !== guardada.version) {
    const detalle = { registrada: guardada.version, encontrada: consultado.version };
    return { motivo: "otra-version", codigo: null, detalle };
  }
  const { modoBloqueo: modo, bloqueadoHasta } = consultado;
  if (modo === "COMPLIANCE") return null;
  const retencion = { modo, bloqueadoHasta: bloqueadoHasta?.toISOString() ?? null };
  return { motivo: "sin-retencion-compliance", codigo: null, detalle: { retencion } };
}

/**
 * Comprueba que el almacén de este proceso es el de las fotos: la `guardada` con el último intento más reciente tiene
 * que pasar `revisarLaGuardada`. Va en toda corrida, aunque no haya pendientes: una configuración equivocada se ve
 * antes de que haya una foto que marcar. Una sola foto y no varias: si le falta el archivo, es una evidencia perdida y
 * alguien tiene que mirarla.
 *
 * Devuelve la comprobada, o `null` si no hay ninguna `guardada` con archivo (las de antes de T1-135 eran solo
 * metadatos). Si la foto no confirma el almacén, o el almacén da error, lo deja en el log y lanza `AlmacenSinComprobar`:
 * la corrida no marca ni asienta ninguna.
 */
export async function comprobarElAlmacen(corrida: ComprobacionDeLaCorrida): Promise<FotoGuardada | null> {
  const { db, almacen, log, origen = FOTOS, textos = TEXTOS_DE_LAS_FOTOS } = corrida;
  const guardada = await ultimaDe(db, origen);
  if (!guardada) return null;
  const falla = await revisarLaGuardada(almacen, guardada);
  if (!falla) return guardada;
  const { motivo, codigo, detalle } = falla;
  const { id, clave } = guardada;
  const perdida = motivo === "archivo-ausente";
  alLogDeError(
    log,
    {
      control: "mas-reciente",
      motivo,
      [textos.campo]: id,
      clave,
      ...detalle,
      ...(perdida ? { evidenciaPerdida: true } : {}),
    },
    `${textos.laGuardada} más reciente ${
      perdida
        ? "ya no está en el almacén de este proceso: es una pérdida de evidencia, salvo que el almacén sea otro"
        : "no se pudo comprobar en el almacén"
    }. La corrida no marca ni asienta ${textos.ninguna}. Revisá que las ARCHIVOS_* del worker sean las de la API`,
  );
  throw new AlmacenSinComprobar(motivo, id, codigo, textos);
}

/**
 * Comprueba la guardada más cercana a cada una de esas pendientes (`controlesDe`), también a las que están en el almacén:
 * si su contenido es otro, tampoco se marcan sin un control. No vuelve a consultar `ultima`, que ya pasó (T1-400). Una
 * que falla no corta la corrida (revisión de la PR #441; contrato 6.3.5: una foto sana de otra línea puede encontrar
 * cerrado su informe): traba a sus pendientes y va al log de error con ellas. Si además ya no está en el almacén, eso
 * solo es una pérdida de evidencia y va en su propio renglón. `null` si la corrida se abortó antes de terminar.
 */
export async function comprobarLosControles(
  corrida: ComprobacionDeLaCorrida,
  ultima: FotoGuardada,
  ids: readonly string[],
): Promise<ControlesDeLaCorrida | null> {
  const { db, almacen, log, senal, origen = FOTOS, textos = TEXTOS_DE_LAS_FOTOS } = corrida;
  const { campo, laGuardada } = textos;
  const fallidos: ControlFallido[] = [];
  for (const guardada of await controlesDe(db, origen, ultima, ids)) {
    if (guardada.ultimaGuardada) continue;
    if (senal?.aborted) return null;
    const falla = await revisarLaGuardada(almacen, guardada);
    if (!falla) continue;
    const { id, clave, fotos: pendientes } = guardada;
    const { motivo, codigo, detalle } = falla;
    if (motivo === "archivo-ausente") {
      alLogDeError(
        log,
        { motivo, [campo]: id, clave, evidenciaPerdida: true },
        `${laGuardada} ya no está en el almacén de este proceso: es una pérdida de evidencia, salvo que haya quedado en otro almacén`,
      );
    }
    alLogDeError(
      log,
      { control: "cercano", motivo, [campo]: id, clave, ...detalle, pendientes },
      `${laGuardada} que sirve de control a esas pendientes no se pudo comprobar en el almacén: no se dan por perdidas ni se marcan, solo se asientan si están bien; las demás se concilian`,
    );
    fallidos.push({ id, motivo, codigo, pendientes });
  }
  if (senal?.aborted) return null;
  return { fallidos, trabadas: new Set(fallidos.flatMap((c) => c.pendientes)) };
}

/** Una guardada perdida que se salteó en el cierre manual, con lo que se vio y las pedidas por las que se la miró. */
export type ControlSalteado = FotoGuardada & { hallazgo: HallazgoDeFotoPerdida; fotos: string[] } & Record<
    string,
    unknown
  >;

/** Con qué guardadas se comprobó el almacén en un cierre manual y cuáles se saltearon, para el pedido y la auditoría. */
export type ControlesDelCierre = { controles: FotoDeControl[]; salteados: ControlSalteado[] };

const esPerdida = (motivo: MotivoSinComprobar): motivo is HallazgoDeFotoPerdida =>
  (HALLAZGOS_DE_FOTO_PERDIDA as readonly string[]).includes(motivo);

const LADOS = ["anterior", "posterior"] as const;
type Lado = (typeof LADOS)[number];

/** Las guardadas más cercanas a cada pendiente de cada lado, de la más cercana a la más lejana y hasta el tope. */
async function vecinasDe(db: Db, { guardadas, pendientes }: OrigenDeLosControles, ids: readonly string[]) {
  const { rows } = await sql<FotoGuardada & { foto_id: string; lado: Lado }>`
    select p.id as foto_id, c.lado, c.id, c.clave, c.version
      from ${pendientes} as p
      cross join lateral (
        (select 'anterior' as lado, g.id, g.clave, g.version,
                row_number() over (order by g.momento desc, g.id desc) as orden
           from ${guardadas} as g where g.momento <= p.momento
          order by g.momento desc, g.id desc limit ${MAXIMO_DE_CONTROLES_SALTEADOS + 1})
        union all
        (select 'posterior', g.id, g.clave, g.version, row_number() over (order by g.momento, g.id)
           from ${guardadas} as g where g.momento > p.momento
          order by g.momento, g.id limit ${MAXIMO_DE_CONTROLES_SALTEADOS + 1})
      ) as c
     where p.id in (${sql.join([...ids])})
     order by p.id, c.lado, c.orden`.execute(db);
  return (fotoId: string, lado: Lado): FotoGuardada[] =>
    rows
      .filter((f) => f.foto_id === fotoId && f.lado === lado)
      .map(({ id, clave, version }) => ({ id, clave, version }));
}

/**
 * Comprueba el almacén para el cierre manual (T1-398). Con las `fotosDeControl` sanas alcanza. Si la más cercana a una
 * pedida se perdió (no está, o no tiene la retención COMPLIANCE), se usa la siguiente que esté bien de cada lado, y hacen
 * falta las dos, una anterior y una posterior (T1-423): el almacén era este antes y después de su último intento. Si no,
 * esa foto no se podía cerrar nunca.
 *
 * Lanza `AlmacenSinComprobar`, con el motivo en el log, si falta un lado, si hay más de `MAXIMO_DE_CONTROLES_SALTEADOS`
 * perdidas seguidas o si la más reciente no está bien: esa no se saltea, porque con el almacén equivocado es la que
 * falta. Tampoco se saltea una por la que el almacén dio error o que tiene otra versión: no se sabe si se perdió. `null` si
 * no hay ninguna guardada.
 *
 * Con `origen` y `textos`, los de los PDF del acta (T1-534). `encontradas`: las pedidas que el almacén tiene en su clave
 * con el contenido que se registró; se pregunta por cada una solo si le falta un lado, porque hay que leerla. Esa prueba vale más que la de una vecina, así que por ellas no hacen falta los dos
 * lados: alcanza con la más reciente. Lo que se saltea se dice igual.
 */
export async function comprobarParaElCierre(
  {
    db,
    almacen,
    log,
    origen = FOTOS,
    textos = TEXTOS_DE_LAS_FOTOS,
  }: Pick<ComprobacionDeLaCorrida, "db" | "almacen" | "log" | "origen" | "textos">,
  ids: readonly string[],
  encontradas: (id: string) => boolean | Promise<boolean> = () => false,
): Promise<ControlesDelCierre | null> {
  const cercanas = await fotosDeControl(db, ids, origen);
  if (cercanas.length === 0) return null;
  const vistas = new Map<string, FallaDelControl | null>();
  const revisar = async (guardada: FotoGuardada) => {
    const vista = vistas.get(guardada.id);
    if (vista !== undefined) return vista;
    const falla = await revisarLaGuardada(almacen, guardada);
    vistas.set(guardada.id, falla);
    return falla;
  };
  const noConfirma = ({ id, clave }: FotoGuardada, { motivo, codigo, detalle }: FallaDelControl) => {
    alLogDeError(log, { motivo, [textos.campo]: id, clave, ...detalle }, textos.cierre.noConfirma);
    return new AlmacenSinComprobar(motivo, id, codigo, textos);
  };

  const controles = new Map<string, FotoDeControl>();
  const sinControl: { fotoId: string; cercana: FotoGuardada; falla: FallaDelControl }[] = [];
  for (const cercana of cercanas) {
    const falla = await revisar(cercana);
    if (!falla) controles.set(cercana.id, cercana);
    else if (cercana.ultimaGuardada || !esPerdida(falla.motivo)) throw noConfirma(cercana, falla);
    else sinControl.push(...cercana.fotos.map((fotoId) => ({ fotoId, cercana, falla })));
  }
  const salteados = new Map<string, ControlSalteado>();
  if (sinControl.length === 0) return { controles: [...controles.values()], salteados: [] };

  const vecinas = await vecinasDe(
    db,
    origen,
    sinControl.map((s) => s.fotoId),
  );
  for (const { fotoId, cercana, falla: laDeLaCercana } of sinControl) {
    for (const lado of LADOS) {
      let sana: FotoGuardada | null = null;
      const delLado = vecinas(fotoId, lado);
      for (const guardada of delLado) {
        const falla = await revisar(guardada);
        if (!falla) {
          sana = guardada;
          break;
        }
        const { motivo, detalle } = falla;
        if (!esPerdida(motivo)) throw noConfirma(guardada, falla);
        const salteado = salteados.get(guardada.id) ?? { ...guardada, hallazgo: motivo, ...detalle, fotos: [] };
        salteado.fotos.push(fotoId);
        salteados.set(guardada.id, salteado);
      }
      if (!sana) {
        // Con más perdidas seguidas que el tope de este lado (se cuenta cada lado por separado), lo que falla es el
        // almacén: tampoco alcanza con haberla encontrado.
        if (delLado.length <= MAXIMO_DE_CONTROLES_SALTEADOS && (await encontradas(fotoId))) continue;
        const objeto = { [textos.campo]: fotoId, lado, salteadas: [...salteados.keys()] };
        alLogDeError(log, objeto, textos.cierre.faltaUnLado);
        throw noConfirma(cercana, laDeLaCercana);
      }
      const control = controles.get(sana.id) ?? { ...sana, ultimaGuardada: false, fotos: [] };
      control.fotos.push(fotoId);
      controles.set(sana.id, control);
    }
  }
  for (const { id, clave, hallazgo, fotos } of salteados.values()) {
    alLogDeError(
      log,
      { motivo: hallazgo, [textos.campo]: id, clave, evidenciaPerdida: true, pendientes: fotos },
      textos.cierre.salteada,
    );
  }
  return { controles: [...controles.values()], salteados: [...salteados.values()] };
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
  | { tipo: "esta"; version: string; tipoDeContenido: string }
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
    return retencion
      ? { tipo: "sin-retencion-compliance", version, retencion }
      : { tipo: "esta", version, tipoDeContenido: consultado.tipo };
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
