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
import { type Kysely, sql, type Transaction } from "@crm/db";
import { GENESIS, huellaDeRegistro } from "./huella.ts";

export type ResultadoDeVerificacion = {
  integra: boolean;
  /** Registros verificados como íntegros antes del primer error. */
  registros: number;
  /** Huella del último registro íntegro (la que se publica para que la CNRT la contraste). */
  cabeza: string;
  primerError: { secuencia: number; motivo: string } | null;
};

/** La cabeza de la cadena en un momento: registro `secuencia` con huella `huella` (0 y GENESIS si estaba vacía). */
export type Anclaje = { secuencia: number; huella: string };

export type OpcionesDeVerificacion = {
  /** Registros por lote al recorrer la cadena. */
  lote?: number;
  /**
   * Cabezas publicadas fuera de la base (almacenamiento con bloqueo de objetos, partes a la CNRT). Cada una
   * tiene que seguir en la cadena con la misma huella; si no, la cadena se reescribió desde la base.
   */
  anclajes?: readonly Anclaje[];
};

const HUELLA = /^[0-9a-f]{64}$/;

/** Agrupa los anclajes por secuencia. Uno mal formado es un error de uso, no una cadena rota: se lanza. */
function indexarAnclajes(anclajes: readonly Anclaje[]): Map<number, string[]> {
  const porSecuencia = new Map<number, string[]>();
  for (const anclaje of anclajes) {
    if (!Number.isSafeInteger(anclaje.secuencia) || anclaje.secuencia < 0 || !HUELLA.test(anclaje.huella)) {
      throw new Error(`anclaje inválido: ${JSON.stringify(anclaje)}`);
    }
    porSecuencia.set(anclaje.secuencia, [...(porSecuencia.get(anclaje.secuencia) ?? []), anclaje.huella]);
  }
  return porSecuencia;
}

/** Motivo del error si la huella del registro `secuencia` no es la de todos sus anclajes, o `null`. */
function contraAnclajes(anclajes: Map<number, string[]>, secuencia: number, huella: string): string | null {
  const publicadas = anclajes.get(secuencia) ?? [];
  if (publicadas.every((h) => h === huella)) return null;
  return `la huella del registro ${secuencia} no coincide con el anclaje publicado fuera de la base: la cadena se reescribió`;
}

type Fila = {
  secuencia: string;
  registrado_en: Date;
  actor: string;
  accion: string;
  recurso: string;
  antes: unknown;
  despues: unknown;
  huella_anterior: string;
  huella: string;
  /** `registrado_en` como texto, con toda su precisión: la clave del cursor. */
  marca: string;
};

/** El registro anterior ya verificado: su huella y su `registrado_en` (null antes del primero). */
type Anterior = { huella: string; registradoEn: Date | null };

/** Compara una fila con lo esperado: devuelve el motivo del error o `null` si está bien. */
function problemaDe(fila: Fila, esperada: number, anterior: Anterior): string | null {
  const secuencia = Number(fila.secuencia);
  if (secuencia < esperada) return `el registro ${secuencia} está repetido`;
  if (secuencia > esperada) return `falta el registro ${esperada}: la cadena salta al ${secuencia}`;
  if (fila.huella_anterior !== anterior.huella) return "el enlace con el registro anterior no coincide con su huella";
  // Contrato 7.2.9.1 y técnico 9.2.5: el orden de la cadena es el del tiempo (el trigger lo exige desde T0-36).
  if (anterior.registradoEn && fila.registrado_en.getTime() < anterior.registradoEn.getTime()) {
    return `el registrado_en del registro ${secuencia} retrocede respecto del registro ${secuencia - 1}`;
  }
  const recalculada = huellaDeRegistro({
    secuencia,
    registradoEn: fila.registrado_en,
    actor: fila.actor,
    accion: fila.accion,
    recurso: fila.recurso,
    antes: fila.antes,
    despues: fila.despues,
    huellaAnterior: fila.huella_anterior,
  });
  if (recalculada !== fila.huella) return "el contenido del registro no coincide con su huella";
  return null;
}

type Cursor = { secuencia: string; marca: string };

/** Un lote de la cadena, paginado por (secuencia, registrado_en): la clave primaria, así un repetido no se saltea. */
async function leerLote<E>(trx: Transaction<E>, cursor: Cursor | null, lote: number): Promise<Fila[]> {
  const desde = cursor
    ? sql`where (secuencia, registrado_en) > (${cursor.secuencia}::bigint, ${cursor.marca}::timestamptz)`
    : sql``;
  const { rows } = await sql<Fila>`
    select secuencia, registrado_en, actor, accion, recurso, antes, despues, huella_anterior, huella,
           registrado_en::text as marca
      from auditoria.registro ${desde}
     order by secuencia, registrado_en
     limit ${lote}`.execute(trx);
  return rows;
}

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

/**
 * Recorre toda la cadena en lotes, sobre una foto consistente de la base (REPEATABLE READ), y devuelve el
 * primer error que encuentra. Si `db` ya es una transacción, verifica con lo que esa transacción ve.
 * Sin `anclajes` solo contrasta con `auditoria.cabeza`, que está en la misma base (ver el límite arriba).
 */
export async function verificarCadena<E>(
  db: Kysely<E>,
  opciones: OpcionesDeVerificacion = {},
): Promise<ResultadoDeVerificacion> {
  const lote = opciones.lote ?? 1000;
  const anclajes = indexarAnclajes(opciones.anclajes ?? []);
  if (db.isTransaction) return recorrer(db as Transaction<E>, lote, anclajes);
  return db
    .transaction()
    .setIsolationLevel("repeatable read")
    .execute((trx) => recorrer(trx, lote, anclajes));
}

/**
 * Verifica la cadena (contra los anclajes anteriores, si se pasan) y publica su cabeza con `publicar`, que
 * la tiene que dejar fuera del alcance de la base: un objeto con bloqueo en modo compliance, un parte a la
 * CNRT. Si la cadena no verifica no publica nada y lanza: anclar una cadena rota la legitimaría.
 */
export async function anclarCabeza<E>(
  db: Kysely<E>,
  publicar: (anclaje: Anclaje) => Promise<void>,
  opciones: OpcionesDeVerificacion = {},
): Promise<Anclaje> {
  const resultado = await verificarCadena(db, opciones);
  if (!resultado.integra) {
    const { secuencia, motivo } = resultado.primerError ?? { secuencia: 0, motivo: "sin detalle" };
    throw new Error(`la cadena de auditoría no verifica y no se ancla: registro ${secuencia}, ${motivo}`);
  }
  const anclaje: Anclaje = { secuencia: resultado.registros, huella: resultado.cabeza };
  await publicar(anclaje);
  return anclaje;
}
