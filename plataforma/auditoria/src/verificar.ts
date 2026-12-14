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

async function recorrer<E>(
  trx: Transaction<E>,
  lote: number,
  anclajes: Map<number, string[]>,
): Promise<ResultadoDeVerificacion> {
  let anterior = GENESIS;
  let anteriorEn: Date | null = null;
  let esperada = 1;
  let cursor: Cursor | null = null;
  const fallo = (secuencia: number, motivo: string): ResultadoDeVerificacion => ({
    integra: false,
    registros: esperada - 1,
    cabeza: anterior,
    primerError: { secuencia, motivo },
  });

  const genesis = contraAnclajes(anclajes, 0, GENESIS);
  if (genesis) return fallo(0, genesis);

  for (;;) {
    const rows: Fila[] = await leerLote(trx, cursor, lote);
    for (const fila of rows) {
      const motivo =
        problemaDe(fila, esperada, { huella: anterior, registradoEn: anteriorEn }) ??
        contraAnclajes(anclajes, esperada, fila.huella);
      if (motivo) return fallo(Math.min(Number(fila.secuencia), esperada), motivo);
      anterior = fila.huella;
      anteriorEn = fila.registrado_en;
      esperada++;
    }
    const ultima: Fila | undefined = rows.at(-1);
    if (!ultima || rows.length < lote) break;
    cursor = { secuencia: ultima.secuencia, marca: ultima.marca };
  }

  // Sin spread: años de anclajes diarios no tienen que pasar como argumentos de una llamada.
  const ultimaAnclada = [...anclajes.keys()].reduce((maxima, s) => Math.max(maxima, s), 0);
  if (ultimaAnclada > esperada - 1) {
    return fallo(
      esperada,
      `la cadena termina en el registro ${esperada - 1} pero hay un anclaje publicado del registro ${ultimaAnclada}`,
    );
  }

  const { rows: cabezas } = await sql<{ secuencia: string; huella: string }>`
    select secuencia, huella from auditoria.cabeza`.execute(trx);
  const cabeza = cabezas[0];
  if (Number(cabeza?.secuencia) !== esperada - 1 || cabeza?.huella !== anterior) {
    return fallo(esperada, `la cadena termina en el registro ${esperada - 1} pero la cabeza dice ${cabeza?.secuencia}`);
  }
  return { integra: true, registros: esperada - 1, cabeza: anterior, primerError: null };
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

/** Intentos de todo el ancla (verificar y agregar) ante un error de serialización o un interbloqueo. */
const INTENTOS_DEL_ANCLA = 3;

/** 40001: serialization_failure (la cabeza se movió después de la foto); 40P01: deadlock_detected. */
const esReintentable = (error: unknown) =>
  typeof error === "object" &&
  error !== null &&
  ["40001", "40P01"].includes(String((error as { code?: unknown }).code));

/** Verifica la cadena y, si verifica, le agrega el registro de ancla; todo en una transacción REPEATABLE READ. */
async function agregarRegistroDeAncla<E>(db: Kysely<E>, opciones: OpcionesDeVerificacion): Promise<Anclaje> {
  const lote = loteDe(opciones.lote);
  const anclajes = indexarAnclajes(opciones.anclajes ?? []);
  return await db
    .transaction()
    .setIsolationLevel("repeatable read")
    .execute(async (trx) => {
      const resultado = await recorrer(trx, lote, anclajes);
      if (!resultado.integra) {
        const { secuencia, motivo } = resultado.primerError ?? { secuencia: 0, motivo: "sin detalle" };
        throw new Error(`la cadena de auditoría no verifica y no se ancla: registro ${secuencia}, ${motivo}`);
      }
      // ADR 0020, punto 1.2: el registro de ancla lleva la sal y nada más; la sal no va a ningún log ni evento.
      const { secuencia, huella } = await auditar(trx, {
        actor: ACTOR_DEL_ANCLA,
        accion: "anclar",
        recurso: `auditoria.ancla/${resultado.registros}`,
        antes: null,
        despues: { sal: randomBytes(32).toString("hex") },
      });
      return { secuencia, huella };
    });
}

/**
 * Ancla la cadena fuera de la base (ADR 0020, opción C; Ley 25.326, art. 4 y 5; técnico 9.1.4 y 9.2.5):
 *
 * 1. en una transacción REPEATABLE READ propia, verifica la cadena (contra los anclajes anteriores, si se pasan) y le
 *    agrega el **registro de ancla** (`ACTOR_DEL_ANCLA`, `anclar`, `auditoria.ancla/<secuencia verificada>`, `despues`
 *    `{ sal }` con 32 bytes aleatorios). Si la cadena no verifica, no escribe ni publica y lanza: anclar una cadena
 *    rota la legitimaría. Un error de serialización (otra escritura movió la cabeza) reintenta todo el ancla;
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
  opciones: OpcionesDeVerificacion = {},
): Promise<Anclaje> {
  if (db.isTransaction) {
    throw new Error("anclarCabeza() confirma en una transacción propia antes de publicar: no recibe una transacción");
  }
  for (let intento = 1; ; intento++) {
    let anclaje: Anclaje;
    try {
      anclaje = await agregarRegistroDeAncla(db, opciones);
    } catch (error) {
      if (intento < INTENTOS_DEL_ANCLA && esReintentable(error)) continue;
      throw error;
    }
    await publicar({ secuencia: anclaje.secuencia, huella: anclaje.huella });
    return anclaje;
  }
}
