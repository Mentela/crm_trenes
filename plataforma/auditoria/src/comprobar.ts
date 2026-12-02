// Comprobación de un registro de la auditoría por su secuencia (ADR 0017, opción D; técnico 9.1.4 y 9.2.5;
// contrato 7.2.9.1 y 34.3). Un módulo que encadena algo con `auditar()` guarda la `secuencia` y la `huella` que le
// devolvió y, más tarde, comprueba con esto que el registro sigue en la cadena con esa huella y lee su contenido,
// sin tocar el esquema `auditoria` (CLAUDE.md: nunca tablas de otro esquema).
//
// Mismo límite que `verificarCadena()`: contra la base sola, quien sea dueño de las tablas puede rehacer la cadena
// desde el registro. Lo delata un anclaje publicado fuera de la base (`anclarCabeza()`) posterior al registro.
import { type Kysely, sql, type Transaction } from "@crm/db";
import type { RegistroDeAuditoria } from "./auditar.ts";
import {
  type Anterior,
  CONTENIDO_ALTERADO,
  type Cursor,
  contenidoDe,
  contraAnclajes,
  type Fila,
  HUELLA,
  indexarAnclajes,
  leerLote,
  problemaDe,
} from "./cadena.ts";
import { GENESIS } from "./huella.ts";
import type { OpcionesDeVerificacion } from "./verificar.ts";

/** Lo que el módulo guardó de lo que le devolvió `auditar()`. */
export type RegistroAComprobar = { secuencia: number; huella: string };

export type ResultadoDeComprobacion =
  /** El registro sigue en la cadena con esa huella y la cadena es íntegra hasta él (y hasta el anclaje siguiente). */
  | { estado: "coincide"; registro: RegistroDeAuditoria }
  /** El registro está, pero su contenido ya no da su huella o su huella no es la que se guardó. */
  | { estado: "huella-distinta"; registro: RegistroDeAuditoria; motivo: string }
  | { estado: "no-existe"; secuencia: number }
  /** La cadena está rota antes del registro, en su enlace o entre él y el anclaje publicado siguiente. */
  | {
      estado: "cadena-rota";
      registro: RegistroDeAuditoria;
      primerError: { secuencia: number; motivo: string };
    };

/**
 * Comprueba el registro `secuencia` contra la `huella` guardada, sobre una foto consistente de la base (REPEATABLE
 * READ; si `db` ya es una transacción, con lo que esa transacción ve). Recorre la cadena desde el génesis, o desde
 * el último anclaje publicado que no sea posterior al registro (que tiene que seguir con su huella), hasta el
 * registro y, si hay un anclaje posterior, hasta el primero de ellos. Solo lee: le alcanza el SELECT de `crm_app`
 * sobre `auditoria.registro`. Un registro alterado no lanza: se informa en el resultado. Una secuencia, huella o
 * anclaje mal formado es un error de uso y sí lanza.
 */
export async function comprobarRegistro<E>(
  db: Kysely<E>,
  pedido: RegistroAComprobar,
  opciones: OpcionesDeVerificacion = {},
): Promise<ResultadoDeComprobacion> {
  if (!Number.isSafeInteger(pedido.secuencia) || pedido.secuencia < 1 || !HUELLA.test(pedido.huella)) {
    throw new Error(`registro a comprobar inválido: ${JSON.stringify(pedido)}`);
  }
  const lote = opciones.lote ?? 1000;
  const anclajes = indexarAnclajes(opciones.anclajes ?? []);
  if (db.isTransaction) return comprobar(db as Transaction<E>, pedido, lote, anclajes);
  return db
    .transaction()
    .setIsolationLevel("repeatable read")
    .execute((trx) => comprobar(trx, pedido, lote, anclajes));
}

const registroDe = (fila: Fila): RegistroDeAuditoria => ({ ...contenidoDe(fila), huella: fila.huella });

async function comprobar<E>(
  trx: Transaction<E>,
  pedido: RegistroAComprobar,
  lote: number,
  anclajes: Map<number, string[]>,
): Promise<ResultadoDeComprobacion> {
  const objetivo = pedido.secuencia;
  const { rows } = await sql<Fila>`
    select secuencia, registrado_en, actor, accion, recurso, antes, despues, huella_anterior, huella,
           registrado_en::text as marca
      from auditoria.registro
     where secuencia = ${objetivo}::bigint
     order by registrado_en
     limit 1`.execute(trx);
  const fila = rows[0];
  if (!fila) return { estado: "no-existe", secuencia: objetivo };
  const registro = registroDe(fila);
  const rota = (secuencia: number, motivo: string): ResultadoDeComprobacion => ({
    estado: "cadena-rota",
    registro,
    primerError: { secuencia, motivo },
  });

  const publicadas = [...anclajes.keys()];
  // Sin spread en Math.max/min: años de anclajes diarios no tienen que pasar como argumentos de una llamada.
  const inicio = publicadas.filter((s) => s <= objetivo).reduce((maxima, s) => Math.max(maxima, s), 0);
  const fin = publicadas.filter((s) => s >= objetivo).reduce((minima, s) => Math.min(minima, s), Infinity);
  const hasta = Number.isFinite(fin) ? fin : objetivo;

  // Desde el génesis, o desde el registro anclado: su enlace con el anterior no se mira, su huella la fija el anclaje.
  let anterior: Anterior | null = null;
  if (inicio === 0) {
    const genesis = contraAnclajes(anclajes, 0, GENESIS);
    if (genesis) return rota(0, genesis);
    anterior = { huella: GENESIS, registradoEn: null };
  }
  let esperada = inicio === 0 ? 1 : inicio;
  let cursor: Cursor | null = null;

  for (;;) {
    const filas: Fila[] = await leerLote(trx, cursor, lote, inicio === 0 ? null : inicio);
    for (const actual of filas) {
      const secuencia = Number(actual.secuencia);
      // Tramo completo y esta fila ya está fuera: coincide. Un repetido del último registro del tramo, o una fila
      // que salta por encima de uno que falta antes de `hasta`, sí se mira (lo informa problemaDe).
      if (secuencia > hasta && esperada > hasta) return { estado: "coincide", registro };
      const motivo = problemaDe(actual, esperada, anterior ?? { huella: actual.huella_anterior, registradoEn: null });
      const esElPedido = secuencia === objetivo && esperada === objetivo;
      if (esElPedido && motivo === CONTENIDO_ALTERADO) return { estado: "huella-distinta", registro, motivo };
      if (motivo) return rota(Math.min(secuencia, esperada), motivo);
      if (esElPedido && actual.huella !== pedido.huella) {
        return {
          estado: "huella-distinta",
          registro,
          motivo: `la huella guardada no es la del registro ${objetivo} en la cadena`,
        };
      }
      const contraAnclaje = contraAnclajes(anclajes, esperada, actual.huella);
      if (contraAnclaje) return rota(esperada, contraAnclaje);
      anterior = { huella: actual.huella, registradoEn: actual.registrado_en };
      esperada++;
    }
    const ultima: Fila | undefined = filas.at(-1);
    if (!ultima || filas.length < lote) break;
    cursor = { secuencia: ultima.secuencia, marca: ultima.marca };
  }

  if (esperada > hasta) return { estado: "coincide", registro };
  return rota(
    esperada,
    `la cadena termina en el registro ${esperada - 1} pero hay un anclaje publicado del registro ${hasta}`,
  );
}
