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
// Qué se ancla (T1-213; Ley 25.326, art. 4 y 5; técnico 9.1.4): el último registro que `historialDelModulo` no depura
// para ninguna autoridad, no siempre la cabeza. Con la huella de un registro depurado (SHA-256 sin sal sobre un
// contenido que el historial entrega casi entero) un motivo previsible se confirmaría probando valores. Ver «Qué se
// ancla» en SPEC.md, con el caso de dos anclas y un depurado entre medio.
import { type Kysely, sql, type Transaction } from "@crm/db";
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
import { seDepuraParaAlgunaAutoridad } from "./historial.ts";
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

/** El resultado y, si la cadena verifica, el último registro que se puede anclar (el génesis si no hay ninguno). */
type Recorrido = { resultado: ResultadoDeVerificacion; anclable: Anclaje };

async function recorrer<E>(trx: Transaction<E>, lote: number, anclajes: Map<number, string[]>): Promise<Recorrido> {
  let anclable: Anclaje = { secuencia: 0, huella: GENESIS };
  let anterior = GENESIS;
  let anteriorEn: Date | null = null;
  let esperada = 1;
  let cursor: Cursor | null = null;
  const fallo = (secuencia: number, motivo: string): Recorrido => ({
    resultado: { integra: false, registros: esperada - 1, cabeza: anterior, primerError: { secuencia, motivo } },
    anclable,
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
      if (!seDepuraParaAlgunaAutoridad(fila.antes, fila.despues))
        anclable = { secuencia: esperada, huella: fila.huella };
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
  return { resultado: { integra: true, registros: esperada - 1, cabeza: anterior, primerError: null }, anclable };
}

/** Recorre la cadena en una foto consistente: la transacción de `db` si ya lo es, o una REPEATABLE READ propia. */
function recorrerEnFoto<E>(db: Kysely<E>, opciones: OpcionesDeVerificacion): Promise<Recorrido> {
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
  return (await recorrerEnFoto(db, opciones)).resultado;
}

/**
 * Verifica la cadena (contra los anclajes anteriores, si se pasan) y publica con `publicar` la huella del último
 * registro que `historialDelModulo` no depura para ninguna autoridad: la cabeza, salvo que la cabeza sea un pedido de
 * una autoridad con motivo o solicitante (Ley 25.326, art. 4 y 5; T1-213); el génesis si no hay ninguno. `publicar`
 * la tiene que dejar fuera del alcance de la base: un objeto con bloqueo en modo compliance, un parte a la CNRT. Si la
 * cadena no verifica no publica nada y lanza: anclar una cadena rota la legitimaría. Lo que va después del registro
 * anclado queda verificado pero sin anclar hasta el próximo ancla.
 */
export async function anclarCabeza<E>(
  db: Kysely<E>,
  publicar: (anclaje: Anclaje) => Promise<void>,
  opciones: OpcionesDeVerificacion = {},
): Promise<Anclaje> {
  const { resultado, anclable } = await recorrerEnFoto(db, opciones);
  if (!resultado.integra) {
    const { secuencia, motivo } = resultado.primerError ?? { secuencia: 0, motivo: "sin detalle" };
    throw new Error(`la cadena de auditoría no verifica y no se ancla: registro ${secuencia}, ${motivo}`);
  }
  const anclaje: Anclaje = { ...anclable };
  await publicar(anclaje);
  return anclaje;
}
