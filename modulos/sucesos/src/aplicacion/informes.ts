// Emisión transaccional de informes (T1-144; REQ-SUC-034). El contrato lo fija el consumidor (ADR 0012 §1, aplicado
// por analogía): sucesos dice qué espera de `emitir` de @crm/informes para que un informe nuevo quede registrado,
// auditado y publicado en una sola transacción, o nada de eso. Lo cumple T1-143 en `plataforma/informes`; mientras
// tanto `emitirConRegistro` registra y después, en otra transacción, audita y publica; si esa falla, la reemisión del
// mismo corte lo completa. El contrato está escrito en SPEC.md («Emisión transaccional de informes»).
import { enTransaccion, type Transaction } from "@crm/db";
import type { InformeEmitido, Informes } from "@crm/informes";
import type { TablasDeSucesos } from "../db/esquema.ts";
import type { Db } from "./comun.ts";

/** Lo que `emitir` recibe hoy de @crm/informes. */
export type EntradaDeEmision = Parameters<Informes["emitir"]>[0];

/**
 * Lo que el módulo hace con el informe recién registrado (auditar y publicar), en la transacción que lo registra. La
 * transacción es la de `emitir`, sobre la misma base que el módulo.
 */
export type AlRegistrar = (trx: Transaction<TablasDeSucesos>, informe: InformeEmitido) => Promise<void>;

export type InformeEmitidoConRegistro = InformeEmitido & {
  nuevo: boolean;
  /** true si `emitir` cumplió el contrato: registró el informe y corrió `alRegistrar` en la misma transacción. */
  registradoEnTransaccion?: true;
};

/**
 * El contrato que sucesos espera de `emitir` (T1-143 lo cumple en @crm/informes):
 *
 * 1. Genera y sube el PDF antes y fuera de la transacción (no se llama al almacén con una transacción abierta).
 * 2. Solo si el informe es nuevo, en una transacción, inserta en `informes.emitidos` y llama a `alRegistrar` con esa
 *    misma `trx` y el informe registrado. Si `alRegistrar` falla, la transacción se deshace (no queda fila) y el error
 *    se propaga tal cual.
 * 3. Una emisión repetida (misma empresa, plantilla, versión, corte y datos) devuelve `nuevo: false` sin llamar a
 *    `alRegistrar`.
 * 4. Cuando cumplió 2 y 3, el resultado trae `registradoEnTransaccion: true` (también con `nuevo: false`).
 *
 * El `Informes` de hoy es un `EmisionTransaccional` que ignora `alRegistrar` y no trae `registradoEnTransaccion`.
 */
export type EmisionTransaccional = {
  emitir(entrada: EntradaDeEmision & { alRegistrar?: AlRegistrar }): Promise<InformeEmitidoConRegistro>;
};

/**
 * Corre `alRegistrar` en `trx` solo si el informe todavía no tiene fila en `sucesos.informes_registrados` (0023), y la
 * inserta en la misma transacción: si `alRegistrar` falla, tampoco queda la fila. Con dos a la vez, la segunda espera
 * la clave primaria y no inserta.
 */
async function registrarUnaVez(
  trx: Transaction<TablasDeSucesos>,
  informe: InformeEmitido,
  conservarHasta: string,
  alRegistrar: AlRegistrar,
): Promise<void> {
  const insertada = await trx
    .insertInto("sucesos.informes_registrados")
    .values({
      informe_id: informe.id,
      empresa_id: informe.empresa,
      linea: informe.linea,
      conservar_hasta: conservarHasta,
    })
    .onConflict((c) => c.column("informe_id").doNothing())
    .returning("informe_id")
    .executeTakeFirst();
  if (insertada) await alRegistrar(trx, informe);
}

/**
 * Emite el informe y corre `alRegistrar` una sola vez por informe. Si `emitir` cumple el contrato, en su transacción;
 * si no (el @crm/informes de antes de T1-143), después, en una transacción propia. En ese respaldo, el registro del
 * informe y su auditoría y publicación no son atómicos: si la segunda transacción falla, el informe queda emitido sin
 * auditar ni publicar. Por eso el respaldo también corre con `nuevo: false`: la reemisión del mismo corte audita y
 * publica la emisión que había quedado sin hacerlo (`sucesos.informes_registrados` evita repetirla). Quitar este
 * respaldo queda para una tarea posterior a T1-143.
 */
export async function emitirConRegistro(
  { db, conservarHasta }: { db: Db; conservarHasta: string },
  informes: EmisionTransaccional,
  entrada: EntradaDeEmision,
  alRegistrar: AlRegistrar,
): Promise<InformeEmitidoConRegistro> {
  const unaVez: AlRegistrar = (trx, registrado) => registrarUnaVez(trx, registrado, conservarHasta, alRegistrar);
  const informe = await informes.emitir({ ...entrada, alRegistrar: unaVez });
  if (informe.registradoEnTransaccion !== true) {
    await enTransaccion(db, (trx) => unaVez(trx, informe));
  }
  return informe;
}
