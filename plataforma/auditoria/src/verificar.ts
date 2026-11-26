// Verificación de la cadena de auditoría (técnico 9.2.5: auditable por la CNRT en integridad y trazabilidad).
// Recalcula cada huella desde el génesis. Detecta lo que los triggers no pueden impedir: un superusuario que
// los apaga y altera, borra o intercala registros, o recorta el final de la cadena.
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

/** Compara una fila con lo esperado: devuelve el motivo del error o `null` si está bien. */
function problemaDe(fila: Fila, esperada: number, anterior: string): string | null {
  const secuencia = Number(fila.secuencia);
  if (secuencia < esperada) return `el registro ${secuencia} está repetido`;
  if (secuencia > esperada) return `falta el registro ${esperada}: la cadena salta al ${secuencia}`;
  if (fila.huella_anterior !== anterior) return "el enlace con el registro anterior no coincide con su huella";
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

async function recorrer<E>(trx: Transaction<E>, lote: number): Promise<ResultadoDeVerificacion> {
  let anterior = GENESIS;
  let esperada = 1;
  let cursor: Cursor | null = null;
  const fallo = (secuencia: number, motivo: string): ResultadoDeVerificacion => ({
    integra: false,
    registros: esperada - 1,
    cabeza: anterior,
    primerError: { secuencia, motivo },
  });

  for (;;) {
    const rows: Fila[] = await leerLote(trx, cursor, lote);
    for (const fila of rows) {
      const motivo = problemaDe(fila, esperada, anterior);
      if (motivo) return fallo(Math.min(Number(fila.secuencia), esperada), motivo);
      anterior = fila.huella;
      esperada++;
    }
    const ultima: Fila | undefined = rows.at(-1);
    if (!ultima || rows.length < lote) break;
    cursor = { secuencia: ultima.secuencia, marca: ultima.marca };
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
 */
export function verificarCadena<E>(db: Kysely<E>, opciones: { lote?: number } = {}): Promise<ResultadoDeVerificacion> {
  const lote = opciones.lote ?? 1000;
  if (db.isTransaction) return recorrer(db as Transaction<E>, lote);
  return db
    .transaction()
    .setIsolationLevel("repeatable read")
    .execute((trx) => recorrer(trx, lote));
}
