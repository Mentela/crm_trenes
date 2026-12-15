// Verificación de la cadena de auditoría (técnico 9.2.5: auditable por la CNRT en integridad y trazabilidad).
// Recalcula cada huella desde el génesis y detecta lo que los triggers no frenan cuando alguien los saltea:
// un registro alterado, borrado, repetido o intercalado sin rehacer el resto de la cadena, un final recortado
// sin mover la cabeza, o un `registrado_en` que retrocede respecto del registro anterior.
//
// Límite: la huella es SHA-256 sin clave y `auditoria.cabeza` vive en la misma base. Quien tenga permisos de
// dueño de las tablas (hoy, el mismo rol que la aplicación) puede apagar los triggers, rehacer la cadena desde
// el registro que cambió y mover la cabeza: contra la base sola, eso verifica. Lo que lo delata es la cabeza
// anclada fuera de la base (`anclarCabeza()`, publicada donde nadie de la base la pueda reescribir) y pasada a
// `verificarCadena()` en `anclajes`: un registro anclado tiene que seguir teniendo la huella que se publicó.
//
// Qué se ancla (ADR 0020, opción C; Ley 25.326, art. 4 y 5; técnico 9.1.4 y 9.2.5): un registro de ancla con una
// sal aleatoria que `anclarCabeza()` agrega a la cadena, que es la cabeza. Publicar la huella de un registro depurado
// (SHA-256 sin sal sobre un contenido que el historial entrega casi entero) dejaría confirmar un motivo previsible
// probando valores, y saltearlo (T1-213) dejaba ver cuántos depurados había al final. Ver «Qué se ancla» en SPEC.md.
import { randomBytes } from "node:crypto";
import { type Kysely, sql, type Transaction } from "@crm/db";
import { auditar } from "./auditar.ts";
import {
  type Anclaje,
  type Cursor,
  contraAnclajes,
  type Fila,
  indexarAnclajes,
  leerLote,
  loteDe,
  problemaDe,
} from "./cadena.ts";
import { GENESIS } from "./huella.ts";

export type { Anclaje } from "./cadena.ts";

export type ResultadoDeVerificacion = {
  integra: boolean;
  /** Registros verificados como íntegros antes del primer error. */
  registros: number;
  /** Huella del último registro íntegro (la que se publica para que la CNRT la contraste). */
  cabeza: string;
  primerError: { secuencia: number; motivo: string } | null;
};

export type OpcionesDeVerificacion = {
  /** Registros por lote al recorrer la cadena: un entero seguro ≥ 1 (1000 si no se pasa); otro valor lanza. */
  lote?: number;
  /**
   * Cabezas publicadas fuera de la base (almacenamiento con bloqueo de objetos, partes a la CNRT). Cada una
   * tiene que seguir en la cadena con la misma huella; si no, la cadena se reescribió desde la base.
   */
  anclajes?: readonly Anclaje[];
};

/** Hasta dónde se verificó la cadena: el registro esperado siguiente, el último íntegro y el cursor para seguir. */
type Avance = {
  esperada: number;
  anterior: string;
  anteriorEn: Date | null;
  cursor: Cursor | null;
};

const avanceInicial = (): Avance => ({ esperada: 1, anterior: GENESIS, anteriorEn: null, cursor: null });

const falloDe = (avance: Avance, secuencia: number, motivo: string): ResultadoDeVerificacion => ({
  integra: false,
  registros: avance.esperada - 1,
  cabeza: avance.anterior,
  primerError: { secuencia, motivo },
});

/**
 * Sigue la cadena desde `avance` (desde el génesis o desde donde quedó un recorrido anterior, por el cursor de la
 * clave primaria) hasta el último registro que ve `trx`, y deja `avance` en el último íntegro. Devuelve el fallo o
 * `null`. No lee `auditoria.cabeza`: así lo puede usar `crm_app`, que no tiene permisos sobre ella (ADR 0011).
 */
async function avanzar<E>(
  trx: Transaction<E>,
  lote: number,
  anclajes: Map<number, string[]>,
  avance: Avance,
): Promise<ResultadoDeVerificacion | null> {
  if (avance.esperada === 1) {
    const genesis = contraAnclajes(anclajes, 0, GENESIS);
    if (genesis) return falloDe(avance, 0, genesis);
  }
  for (;;) {
    const rows: Fila[] = await leerLote(trx, avance.cursor, lote);
    for (const fila of rows) {
      const motivo =
        problemaDe(fila, avance.esperada, { huella: avance.anterior, registradoEn: avance.anteriorEn }) ??
        contraAnclajes(anclajes, avance.esperada, fila.huella);
      if (motivo) return falloDe(avance, Math.min(Number(fila.secuencia), avance.esperada), motivo);
      avance.anterior = fila.huella;
      avance.anteriorEn = fila.registrado_en;
      avance.esperada++;
      avance.cursor = { secuencia: fila.secuencia, marca: fila.marca };
    }
    if (rows.length < lote) return null;
  }
}

/** El fallo si la cadena verificada termina antes que un anclaje publicado, o si no termina en `cabeza`. */
function contraElFinal(
  avance: Avance,
  anclajes: Map<number, string[]>,
  cabeza: { secuencia: string; huella: string } | undefined,
): ResultadoDeVerificacion | null {
  const registros = avance.esperada - 1;
  // Sin spread: años de anclajes diarios no tienen que pasar como argumentos de una llamada.
  const ultimaAnclada = [...anclajes.keys()].reduce((maxima, s) => Math.max(maxima, s), 0);
  if (ultimaAnclada > registros) {
    return falloDe(
      avance,
      avance.esperada,
      `la cadena termina en el registro ${registros} pero hay un anclaje publicado del registro ${ultimaAnclada}`,
    );
  }
  if (Number(cabeza?.secuencia) !== registros || cabeza?.huella !== avance.anterior) {
    return falloDe(
      avance,
      avance.esperada,
      `la cadena termina en el registro ${registros} pero la cabeza dice ${cabeza?.secuencia}`,
    );
  }
  return null;
}

async function recorrer<E>(
  trx: Transaction<E>,
  lote: number,
  anclajes: Map<number, string[]>,
): Promise<ResultadoDeVerificacion> {
  const avance = avanceInicial();
  const fallo = await avanzar(trx, lote, anclajes, avance);
  if (fallo) return fallo;
  const { rows: cabezas } = await sql<{ secuencia: string; huella: string }>`
    select secuencia, huella from auditoria.cabeza`.execute(trx);
  return (
    contraElFinal(avance, anclajes, cabezas[0]) ?? {
      integra: true,
      registros: avance.esperada - 1,
      cabeza: avance.anterior,
      primerError: null,
    }
  );
}

/** Recorre la cadena en una foto consistente: la transacción de `db` si ya lo es, o una REPEATABLE READ propia. */
function recorrerEnFoto<E>(db: Kysely<E>, opciones: OpcionesDeVerificacion): Promise<ResultadoDeVerificacion> {
  const lote = loteDe(opciones.lote);
  const anclajes = indexarAnclajes(opciones.anclajes ?? []);
  if (db.isTransaction) return recorrer(db as Transaction<E>, lote, anclajes);
  return db
    .transaction()
    .setIsolationLevel("repeatable read")
    .execute((trx) => recorrer(trx, lote, anclajes));
}

/**
 * Recorre toda la cadena en lotes, sobre una foto consistente de la base (REPEATABLE READ), y devuelve el
 * primer error que encuentra. Si `db` ya es una transacción, verifica con lo que esa transacción ve.
 * Sin `anclajes` solo contrasta con `auditoria.cabeza`, que está en la misma base (ver el límite arriba).
 */
export async function verificarCadena<E>(
  db: Kysely<E>,
  opciones: OpcionesDeVerificacion = {},
): Promise<ResultadoDeVerificacion> {
  // `async`: un lote o un anclaje mal formado sale como rechazo de la promesa, no como excepción síncrona.
  return await recorrerEnFoto(db, opciones);
}

/** El actor del registro de ancla (ADR 0020, punto 1): ningún módulo audita con él. */
export const ACTOR_DEL_ANCLA = "sistema:auditoria.ancla";

/**
 * El hueco entre el último anclaje publicado y el que se agrega, cuando pasó más de un período (ADR 0021, punto 4 y
 * «Límites»): lo calcula y lo pasa el worker (T1-290), que además alerta. `ultimoAnclajeEn` es el `LastModified` del
 * último anclaje publicado; `periodos`, cuántos períodos de anclaje pasaron desde él.
 */
export type HuecoEntreAnclajes = { ultimoAnclajeEn: Date; periodos: number };

export type OpcionesDeAnclaje = OpcionesDeVerificacion & {
  /** Se guarda en el contenido del registro de ancla junto con la sal; nunca en lo publicado ni en el historial. */
  hueco?: HuecoEntreAnclajes;
};

/** Un hueco mal formado es un error de uso: se lanza antes de recorrer ni escribir. */
function validarHueco(hueco: HuecoEntreAnclajes | undefined): HuecoEntreAnclajes | undefined {
  if (hueco === undefined) return undefined;
  if (
    !(hueco.ultimoAnclajeEn instanceof Date) ||
    Number.isNaN(hueco.ultimoAnclajeEn.getTime()) ||
    typeof hueco.periodos !== "number" ||
    !Number.isFinite(hueco.periodos) ||
    hueco.periodos <= 0
  ) {
    throw new Error(`hueco entre anclajes inválido: ${JSON.stringify(hueco)}`);
  }
  return { ultimoAnclajeEn: hueco.ultimoAnclajeEn, periodos: hueco.periodos };
}

/**
 * El `{ secuencia, huella }` del registro de ancla más antiguo de la cadena (ADR 0020, opción C), o `null` si no hay
 * ninguno. Lo usa el worker con la lista de anclajes vacía (ADR 0021, punto 4, «Con la lista vacía»): sin registro de
 * ancla, ancla; con uno, verifica la cadena y vuelve a publicar este. Acepta la transacción en la que el worker
 * verificó la cadena, para leerlo en la misma foto: lo publicado es lo verificado.
 */
export async function primerRegistroDeAncla<E>(db: Kysely<E>): Promise<Anclaje | null> {
  const { rows } = await sql<{ secuencia: string; huella: string }>`
    select secuencia, huella from auditoria.registro
     where actor = ${ACTOR_DEL_ANCLA} and accion = 'anclar'
     order by secuencia
     limit 1`.execute(db);
  const fila = rows[0];
  return fila ? { secuencia: Number(fila.secuencia), huella: fila.huella } : null;
}

/** Intentos de la transacción corta del ancla (tomar la cabeza y agregar) ante un error de serialización o un interbloqueo. */
const INTENTOS_DEL_ANCLA = 3;

/** 40001: serialization_failure; 40P01: deadlock_detected. */
const esReintentable = (error: unknown) =>
  typeof error === "object" &&
  error !== null &&
  ["40001", "40P01"].includes(String((error as { code?: unknown }).code));

/** Espera antes de reintentar, con jitter: dos anclas que chocaron no vuelven a chocar en el mismo instante. */
const esperarAntesDeReintentar = (intento: number) =>
  new Promise<void>((listo) => setTimeout(listo, 20 * 2 ** intento + Math.floor(Math.random() * 50)));

function rechazar(resultado: ResultadoDeVerificacion): never {
  const { secuencia, motivo } = resultado.primerError ?? { secuencia: 0, motivo: "sin detalle" };
  throw new Error(`la cadena de auditoría no verifica y no se ancla: registro ${secuencia}, ${motivo}`);
}

/**
 * Paso 1, largo y sin bloquear a nadie: verifica la cadena hasta donde la ve una foto REPEATABLE READ de solo
 * lectura. No toma la cabeza ni la lee (crm_app no puede, ADR 0011): las escrituras auditadas siguen mientras dura.
 */
async function verificarHastaLaFoto<E>(db: Kysely<E>, lote: number, anclajes: Map<number, string[]>): Promise<Avance> {
  return await db
    .transaction()
    .setIsolationLevel("repeatable read")
    .setAccessMode("read only")
    .execute(async (trx) => {
      const avance = avanceInicial();
      const fallo = await avanzar(trx, lote, anclajes, avance);
      if (fallo) rechazar(fallo);
      return avance;
    });
}

/**
 * Paso 2, corto: en READ COMMITTED toma la cabeza con `tomar_cabeza()` (SECURITY DEFINER, lo que ya usa `auditar()`),
 * que frena a las demás escrituras auditadas; verifica solo la cola que se confirmó después de la foto, enlazada por
 * `huella_anterior` con el último registro verificado, y que la cadena termine en esa cabeza; y agrega el registro de
 * ancla. Con la cabeza tomada nadie la mueve: no hay error de serialización por las escrituras de los demás.
 */
async function agregarRegistroDeAncla<E>(
  db: Kysely<E>,
  lote: number,
  anclajes: Map<number, string[]>,
  verificado: Avance,
  hueco: HuecoEntreAnclajes | undefined,
): Promise<Anclaje> {
  // ADR 0020, punto 1 (enmienda del 2026-12-15): READ COMMITTED explícito, no el `default_transaction_isolation` de la
  // base o del rol. Con la cabeza tomada por `tomar_cabeza()` las escrituras concurrentes no la mueven; en REPEATABLE
  // READ o SERIALIZABLE, el `tomar_cabeza()` que esperó a otra escritura fallaría por serialización en cada intento.
  return await db
    .transaction()
    .setIsolationLevel("read committed")
    .execute(async (trx) => {
      const { rows: cabezas } = await sql<{ secuencia: string; huella: string }>`
      select secuencia, huella from auditoria.tomar_cabeza()`.execute(trx);
      const avance = { ...verificado };
      const fallo = (await avanzar(trx, lote, anclajes, avance)) ?? contraElFinal(avance, anclajes, cabezas[0]);
      if (fallo) rechazar(fallo);
      // ADR 0020, punto 1.2: el registro de ancla lleva la sal y nada más; la sal no va a ningún log ni evento.
      // ADR 0021, punto 4: si el worker pasa el hueco entre anclajes, va junto a la sal, nunca en lo publicado.
      const sal = randomBytes(32).toString("hex");
      const { secuencia, huella } = await auditar(trx, {
        actor: ACTOR_DEL_ANCLA,
        accion: "anclar",
        recurso: `auditoria.ancla/${avance.esperada - 1}`,
        antes: null,
        despues: hueco
          ? { sal, hueco: { ultimoAnclajeEn: hueco.ultimoAnclajeEn.toISOString(), periodos: hueco.periodos } }
          : { sal },
      });
      return { secuencia, huella };
    });
}

/**
 * Ancla la cadena fuera de la base (ADR 0020, opción C; Ley 25.326, art. 4 y 5; técnico 9.1.4 y 9.2.5):
 *
 * 1. verifica la cadena (contra los anclajes anteriores, si se pasan) en dos pasos: el recorrido largo en una foto
 *    REPEATABLE READ de solo lectura, sin frenar a las escrituras auditadas; después, en una transacción corta READ
 *    COMMITTED que toma la cabeza con `tomar_cabeza()`, la cola confirmada mientras tanto y el final contra la
 *    cabeza. En esa misma transacción agrega el **registro de ancla** (`ACTOR_DEL_ANCLA`, `anclar`,
 *    `auditoria.ancla/<secuencia verificada>`, `despues` `{ sal }` con 32 bytes aleatorios). Si la cadena no
 *    verifica, no escribe ni publica y lanza: anclar una cadena rota la legitimaría. Corre con `crm_app` (no lee
 *    `auditoria.cabeza`, ADR 0011). Un error de serialización o un interbloqueo reintenta la transacción corta, con
 *    espera y jitter;
 * 2. **después de confirmar**, publica con `publicar` exactamente `{ secuencia, huella }` de ese registro, que es la
 *    cabeza: el ancla no dice cuántos registros depurados hay al final, y su huella no se recalcula sin la sal.
 *    Publicar antes dejaría, si la transacción fallara, el ancla de un registro que no existe. Si `publicar` falla,
 *    lanza: el registro de ancla queda en la cadena sin anclar y lo cubre el ancla siguiente.
 *
 * `publicar` la tiene que dejar fuera del alcance de la base (el almacén de anclas, ADR 0021). Como confirma su propia
 * transacción, `db` no puede ser una transacción del llamador. No tiene reloj: cuándo se ancla (con periodicidad
 * fija, ADR 0020, punto 4) lo decide quien la programa (`apps/worker`), nunca un pedido de una autoridad.
 */
export async function anclarCabeza<E>(
  db: Kysely<E>,
  publicar: (anclaje: Anclaje) => Promise<void>,
  opciones: OpcionesDeAnclaje = {},
): Promise<Anclaje> {
  if (db.isTransaction) {
    throw new Error("anclarCabeza() confirma en una transacción propia antes de publicar: no recibe una transacción");
  }
  const hueco = validarHueco(opciones.hueco);
  const lote = loteDe(opciones.lote);
  const anclajes = indexarAnclajes(opciones.anclajes ?? []);
  const verificado = await verificarHastaLaFoto(db, lote, anclajes);
  for (let intento = 1; ; intento++) {
    let anclaje: Anclaje;
    try {
      anclaje = await agregarRegistroDeAncla(db, lote, anclajes, verificado, hueco);
    } catch (error) {
      if (intento < INTENTOS_DEL_ANCLA && esReintentable(error)) {
        await esperarAntesDeReintentar(intento);
        continue;
      }
      throw error;
    }
    await publicar({ secuencia: anclaje.secuencia, huella: anclaje.huella });
    return anclaje;
  }
}
