// Conciliación de las cargas de evidencia sin evidencia con el almacén (T1-334; REQ-SUC-010; técnico 8.3.4; ADR 0015 y
// 0017). `registrarEvidencia` confirma la intención de carga (`cargas_de_evidencia`, 0022, T1-129) antes de subir el
// archivo al almacén COMPLIANCE: si la base falla después de subir, el archivo queda en el almacén y ninguna evidencia lo
// nombra; si la subida no llega, la intención queda sin archivo. La tarea programada
// `sucesos.conciliar-cargas-de-evidencia` (`src/worker.ts`) corre este caso de uso, con el patrón de la conciliación
// de los PDF del acta de bienes (T1-217).
//
// Por cada carga sin evidencia y sin marca, iniciada antes de la antigüedad mínima, consulta su clave en el almacén
// (`consultar`) y deja la marca en `conciliaciones_de_cargas_de_evidencia` (0025; la carga es inalterable):
//   - el archivo está y ninguna evidencia lo nombra: `huerfana`, con la versión y la huella encontradas (motivo
//     `otra-huella` si no es la de la intención; `archivo-sin-huella`, sin versión ni huella, si el objeto no trae el
//     metadato de `subir`). El archivo queda en el almacén: nunca se borra ni se pisa (ADR 0015 y 0017);
//   - el archivo no está (incluida una marca de borrado): `fallida`;
//   - la evidencia apareció mientras se consultaba el almacén (su transacción se confirmó): `asentada`;
//   - un error del almacén: sigue pendiente para la próxima corrida, con un log sin contenido.
//
// Una excepción al conciliar una carga (al tomarla, al marcarla o al auditarla; T1-346) vuelve atrás solo la
// transacción de esa carga: queda sin marca, va al log con su id y la corrida sigue con la siguiente. Para que las
// cargas que quedan pendientes o con error no ocupen el lote en todas las corridas, la conciliación recorre las
// candidatas por (iniciada_en, id) con un cursor que guarda entre corridas (`cursor_de_la_conciliacion_de_cargas`,
// 0026): al terminar la corrida queda en la última carga que miró, o vuelve al principio cuando la corrida llega al final
// sin llenar el lote. Se mueve una sola vez por corrida, y una falla al moverlo va al log sin cortarla (T1-352).
//
// Cada carga va en su propia transacción, que la bloquea (`for update skip locked`): no pisa otra corrida ni la
// transacción de la evidencia, que bloquea la carga antes de insertar y rechaza la evidencia de una carga ya marcada
// (409 `carga-conciliada`; si la marca es `fallida` porque el PUT seguía en curso, antes la corrige a `huerfana` con
// motivo `subida-tardia`). La marca y su auditoría van en esa misma transacción; la clave primaria de la marca es la
// carga, así que dos corridas nunca la marcan dos veces.
import type { Almacen, AlmacenS3 } from "@crm/archivos";
import { auditar } from "@crm/auditoria";
import { sql } from "@crm/db";
import { ErrorDeDominio, type Reloj, relojDelSistema } from "@crm/nucleo";
import type { EstadoDeConciliacionDeCarga, MotivoDeConciliacionDeCarga, TablasDeSucesos } from "../db/esquema.ts";
import type { Db, Trx } from "./comun.ts";

/** Quién escribe la conciliación en la auditoría. */
export const ACTOR_DE_LA_CONCILIACION_DE_CARGAS = "sistema:sucesos.conciliar-cargas-de-evidencia";

/**
 * Antigüedad mínima de una carga para conciliarla: 1 h. Una carga sube un solo archivo, acotado por el `bodyLimit` de
 * su ruta (el tamaño máximo de archivo, 50 MiB por omisión, en base64), con los tiempos del cliente S3 de
 * `@crm/archivos` (30 s por pedido, 3 intentos): bastante menos de una hora. Una más nueva puede estar subiendo.
 */
export const ANTIGUEDAD_MINIMA_DE_UNA_CARGA_MS = 60 * 60 * 1000;

/** Cuántas cargas concilia una corrida como mucho: el resto queda para la próxima (la tarea corre cada hora). */
export const LOTE_DE_LA_CONCILIACION_DE_CARGAS = 500;

/** El almacén con `consultar`, que en el puerto de `@crm/archivos` es opcional. */
export type AlmacenConConsulta = Almacen & Pick<AlmacenS3, "consultar">;

/** El log de la corrida (el `log` del contexto del worker, pino). */
export type LogDeLaConciliacion = { warn(objeto: object, mensaje?: string): void };

export type DependenciasDeLaConciliacionDeCargas = {
  db: Db;
  almacen: AlmacenConConsulta;
  reloj?: Reloj;
  log?: LogDeLaConciliacion;
  /** Cuántas cargas como mucho (por omisión, `LOTE_DE_LA_CONCILIACION_DE_CARGAS`). */
  lote?: number;
  /** Si se aborta (el trabajo venció o el worker se apaga), no toma más cargas. */
  senal?: AbortSignal;
};

/** Los ids de las cargas que la corrida dejó en cada estado. */
export type ResultadoDeLaConciliacionDeCargas = {
  asentadas: string[];
  huerfanas: string[];
  fallidas: string[];
  pendientes: string[];
  /** Las que lanzaron al conciliarse: su transacción volvió atrás y siguen sin marca (T1-346). */
  conError: string[];
};

export const recursoDeLaCarga = (id: string) => `sucesos.carga-de-evidencia/${id}`;

type Pendiente = { id: string; sucesoId: string; clave: string; huella: string; conservarHasta: string };

/** Lo que dice el almacén de la clave de una carga. */
type Hallazgo =
  | { tipo: "esta"; version: string | null; huella: string | null }
  | { tipo: "ausente" }
  | { tipo: "error"; error: unknown };

async function buscarEnElAlmacen(almacen: AlmacenConConsulta, clave: string): Promise<Hallazgo> {
  try {
    const consultado = await almacen.consultar(clave);
    if (consultado === null) return { tipo: "ausente" };
    return { tipo: "esta", version: consultado.version, huella: consultado.huella };
  } catch (error) {
    // Hay un objeto en la clave, sin la huella de `subir`: está en el almacén.
    if (error instanceof ErrorDeDominio && error.codigo === "archivo-sin-huella") {
      return { tipo: "esta", version: null, huella: null };
    }
    return { tipo: "error", error };
  }
}

/** Dónde quedó el cursor: la hora (en texto, con sus microsegundos) y el id de su carga. `null`: el principio. */
type Cursor = { iniciadaEn: string; id: string };

/**
 * Lee el cursor antes de listar, en una consulta aparte (T1-346). Se toma la hora de la fila de su carga, en la base y
 * como texto, para no perder los microsegundos de `iniciada_en` (un `Date` de JavaScript llega hasta el milisegundo).
 * Un id que no está en `cargas_de_evidencia` cuenta como el principio (0026).
 */
async function leerElCursor(db: Db): Promise<Cursor | null> {
  const { rows } = await sql<{ iniciada: string; id: string }>`
    select k.iniciada_en::text as iniciada, k.id
      from sucesos.cursor_de_la_conciliacion_de_cargas x
      join sucesos.cargas_de_evidencia k on k.id = x.carga_id`.execute(db);
  const fila = rows[0];
  return fila ? { iniciadaEn: fila.iniciada, id: fila.id } : null;
}

/**
 * Las cargas candidatas, por hora: sin evidencia con su id y sin marca, estrictamente después del cursor (T1-346). No
 * bloquea: cada una se toma en su transacción. La cota del cursor va como parámetros escalares, `(iniciada_en, id) >
 * ($1, $2)`: así es condición del índice `cargas_de_evidencia_por_hora` (0022) y el recorrido arranca en el cursor, en
 * vez de leer desde la primera carga y descartar por filtro las anteriores (las cargas no se borran: crecen con todo el
 * histórico).
 */
async function candidatas(db: Db, limite: Date, lote: number, cursor: Cursor | null): Promise<string[]> {
  let consulta = db.selectFrom("sucesos.cargas_de_evidencia as c").select("c.id").where("c.iniciada_en", "<", limite);
  if (cursor) {
    consulta = consulta.where(sql<boolean>`(c.iniciada_en, c.id) > (${cursor.iniciadaEn}::timestamptz, ${cursor.id})`);
  }
  const filas = await consulta
    .where((eb) =>
      eb.not(
        eb.or([
          eb.exists(eb.selectFrom("sucesos.evidencias_del_suceso as e").select("e.id").whereRef("e.id", "=", "c.id")),
          eb.exists(
            eb
              .selectFrom("sucesos.conciliaciones_de_cargas_de_evidencia as m")
              .select("m.carga_id")
              .whereRef("m.carga_id", "=", "c.id"),
          ),
        ]),
      ),
    )
    .orderBy("c.iniciada_en")
    .orderBy("c.id")
    .limit(lote)
    .execute();
  return filas.map((f) => f.id);
}

/**
 * Toma la carga con `for update skip locked` si sigue sin evidencia y sin marca. `null` si otra transacción la tiene
 * (otra corrida, o la evidencia que se está registrando) o si ya se resolvió.
 */
async function tomar(trx: Trx, id: string): Promise<Pendiente | null> {
  const { rows } = await sql<{ id: string; suceso_id: string; clave: string; huella: string; conservar: string }>`
    select c.id, c.suceso_id, c.clave, c.huella, c.conservar_hasta::text as conservar
      from sucesos.cargas_de_evidencia c
     where c.id = ${id}
       and not exists (select 1 from sucesos.evidencias_del_suceso e where e.id = c.id)
       and not exists (select 1 from sucesos.conciliaciones_de_cargas_de_evidencia m where m.carga_id = c.id)
       for update of c skip locked`.execute(trx);
  const fila = rows[0];
  return fila
    ? { id: fila.id, sucesoId: fila.suceso_id, clave: fila.clave, huella: fila.huella, conservarHasta: fila.conservar }
    : null;
}

/** Mueve el cursor a la carga `id`, o lo vuelve al principio con `null`. Va fuera de la transacción de la carga. */
async function moverElCursor(db: Db, id: string | null): Promise<void> {
  await db
    .insertInto("sucesos.cursor_de_la_conciliacion_de_cargas")
    .values({ unica: true, carga_id: id })
    .onConflict((oc) => oc.column("unica").doUpdateSet({ carga_id: id }))
    .execute();
}

const ACCIONES: Record<EstadoDeConciliacionDeCarga, string> = {
  asentada: "asentar-carga",
  huerfana: "marcar-carga-huerfana",
  fallida: "marcar-carga-fallida",
};

/** La marca y su auditoría, con lo que se encontró. `false` si la carga ya tenía marca (no se audita otra vez). */
async function marcar(
  trx: Trx,
  carga: Pendiente,
  estado: EstadoDeConciliacionDeCarga,
  motivo: MotivoDeConciliacionDeCarga,
  encontrado: { version: string | null; huella: string | null } | null,
  ahora: Date,
): Promise<boolean> {
  const insertada = await trx
    .insertInto("sucesos.conciliaciones_de_cargas_de_evidencia")
    .values({
      carga_id: carga.id,
      suceso_id: carga.sucesoId,
      estado,
      motivo,
      version_encontrada: encontrado?.version ?? null,
      huella_encontrada: encontrado?.huella ?? null,
      conciliada_en: ahora,
      conservar_hasta: carga.conservarHasta,
    })
    .onConflict((oc) => oc.column("carga_id").doNothing())
    .returning("carga_id")
    .executeTakeFirst();
  if (!insertada) return false;
  await auditar<TablasDeSucesos>(trx, {
    actor: ACTOR_DE_LA_CONCILIACION_DE_CARGAS,
    accion: ACCIONES[estado],
    recurso: recursoDeLaCarga(carga.id),
    despues: {
      carga: { id: carga.id, sucesoId: carga.sucesoId, clave: carga.clave, huella: carga.huella },
      estado,
      motivo,
      ...(encontrado ? { encontrado } : {}),
    },
  });
  return true;
}

const tieneEvidencia = async (trx: Trx, id: string) =>
  (await trx.selectFrom("sucesos.evidencias_del_suceso").select("id").where("id", "=", id).executeTakeFirst()) !==
  undefined;

/** El código SQLSTATE de un error de PostgreSQL, si lo trae (sin `detail`, que puede llevar valores de la fila). */
const codigoDe = (error: Error): { codigo?: string } =>
  "code" in error && typeof error.code === "string" ? { codigo: error.code } : {};

/** El error para el log: nombre, mensaje y código SQLSTATE, sin `detail` (puede llevar valores de la fila). */
const errorParaElLog = (error: unknown) =>
  error instanceof Error
    ? { nombre: error.name, mensaje: error.message, ...codigoDe(error) }
    : { nombre: typeof error };

type Desenlace = EstadoDeConciliacionDeCarga | "pendiente" | "ya-resuelta";

/** Concilia una carga con la fila ya bloqueada. Devuelve cómo quedó. */
async function conciliarUna(
  trx: Trx,
  deps: DependenciasDeLaConciliacionDeCargas,
  carga: Pendiente,
  ahora: Date,
): Promise<Desenlace> {
  const hallazgo = await buscarEnElAlmacen(deps.almacen, carga.clave);
  if (hallazgo.tipo === "error") {
    // Red, credenciales, bucket: queda para la próxima corrida. En el log, nunca el contenido.
    const { error } = hallazgo;
    deps.log?.warn(
      {
        cargaId: carga.id,
        clave: carga.clave,
        error: error instanceof Error ? { nombre: error.name, mensaje: error.message } : String(error),
      },
      "No se pudo conciliar la carga de evidencia con el almacén: sigue pendiente",
    );
    return "pendiente";
  }
  // La evidencia pudo confirmarse mientras se consultaba el almacén (la consulta de arriba vio la base de antes).
  let estado: EstadoDeConciliacionDeCarga;
  let motivo: MotivoDeConciliacionDeCarga;
  let encontrado: { version: string | null; huella: string | null } | null = null;
  if (await tieneEvidencia(trx, carga.id)) {
    estado = "asentada";
    motivo = "evidencia-registrada";
    if (hallazgo.tipo === "esta") encontrado = { version: hallazgo.version, huella: hallazgo.huella };
  } else if (hallazgo.tipo === "ausente") {
    estado = "fallida";
    motivo = "archivo-ausente";
  } else {
    // ADR 0015 y 0017: el archivo queda en el almacén; la marca y la auditoría lo dejan a la vista.
    estado = "huerfana";
    encontrado = { version: hallazgo.version, huella: hallazgo.huella };
    motivo =
      hallazgo.huella === null
        ? "archivo-sin-huella"
        : hallazgo.huella === carga.huella
          ? "sin-evidencia"
          : "otra-huella";
  }
  return (await marcar(trx, carga, estado, motivo, encontrado, ahora)) ? estado : "ya-resuelta";
}

/**
 * Concilia las cargas de evidencia sin evidencia ni marca iniciadas antes de la antigüedad mínima (REQ-SUC-010; técnico
 * 8.3.4): una por transacción, hasta el lote, desde el cursor. Una excepción en una carga no corta la corrida (T1-346).
 * Idempotente: una corrida que se corta deja cada carga como estaba o ya marcada. Nunca borra ni pisa nada en el
 * almacén: solo lo consulta.
 */
export async function conciliarCargasDeEvidencia(
  deps: DependenciasDeLaConciliacionDeCargas,
): Promise<ResultadoDeLaConciliacionDeCargas> {
  const ahora = (deps.reloj ?? relojDelSistema).ahora();
  const limite = new Date(ahora.getTime() - ANTIGUEDAD_MINIMA_DE_UNA_CARGA_MS);
  const lote = deps.lote ?? LOTE_DE_LA_CONCILIACION_DE_CARGAS;
  const resultado: ResultadoDeLaConciliacionDeCargas = {
    asentadas: [],
    huerfanas: [],
    fallidas: [],
    pendientes: [],
    conError: [],
  };
  const destino = {
    asentada: resultado.asentadas,
    huerfana: resultado.huerfanas,
    fallida: resultado.fallidas,
    pendiente: resultado.pendientes,
  } as const;
  const ids = await candidatas(deps.db, limite, lote, await leerElCursor(deps.db));
  // La última carga mirada, sea cual sea su desenlace: las pendientes y las con error no ocupan el lote de las de atrás.
  let ultima: string | null = null;
  try {
    for (const id of ids) {
      if (deps.senal?.aborted) break;
      ultima = id;
      try {
        const desenlace = await deps.db.transaction().execute(async (trx) => {
          const carga = await tomar(trx, id);
          return carga ? conciliarUna(trx, deps, carga, ahora) : "ya-resuelta";
        });
        if (desenlace !== "ya-resuelta") destino[desenlace].push(id);
      } catch (error) {
        // La transacción de esta carga volvió atrás: sigue sin marca y se vuelve a mirar en la próxima vuelta. En el
        // log, el id de la carga y el error, sin la clave ni el contenido.
        resultado.conError.push(id);
        deps.log?.warn(
          { cargaId: id, error: errorParaElLog(error) },
          "Falló la conciliación de la carga de evidencia: sigue sin marca y la corrida sigue con la siguiente",
        );
      }
    }
  } finally {
    // El cursor se mueve una sola vez por corrida (T1-352): a la última carga mirada o, si la corrida llegó al final sin
    // llenar el lote y no la cortó la señal, al principio. Si la señal la cortó antes de mirar ninguna, queda donde
    // estaba.
    const alFinal = ids.length < lote && !deps.senal?.aborted;
    if (alFinal || ultima !== null) await moverElCursorSinCortar(deps, alFinal ? null : ultima);
  }
  return resultado;
}

/**
 * Mueve el cursor sin cortar la corrida (T1-352): si falla, la corrida igual devuelve su resultado y el cursor queda
 * donde estaba: la próxima corrida sigue desde ahí, y las cargas que esta marcó ya quedan fuera de la lista. Va al log
 * del worker sin datos de la carga.
 */
async function moverElCursorSinCortar(deps: DependenciasDeLaConciliacionDeCargas, id: string | null): Promise<void> {
  try {
    await moverElCursor(deps.db, id);
  } catch (error) {
    deps.log?.warn(
      { error: errorParaElLog(error) },
      "No se pudo mover el cursor de la conciliación de cargas de evidencia: la próxima corrida sigue desde donde estaba",
    );
  }
}
