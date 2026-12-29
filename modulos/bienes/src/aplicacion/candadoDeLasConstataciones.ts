// El candado de las constataciones de la empresa (T1-369; REQ-BIE-007; contrato 9.6.7 y 5.4.2). Congelar un inventario
// inicial cambia la calificación de los reclamos: trae la línea de base y marca las actas anteriores a la TdP. Lo toma
// exclusivo; lo toman compartido adjuntar un acta, y dar de alta o editar un reclamo, que auditan la calificación. O el
// reclamo se guardó antes y el congelamiento lo ve, o el congelamiento terminó antes y el reclamo se lee con lo que dejó.
// Es por empresa y no por línea: la línea del reclamo y la que se congela pueden ser distintas.
//
// Va aparte porque lo usan `reclamos.ts` y `constatacionesAnterioresALaTdp.ts`, que importa del primero.
//
// Orden de los candados, para que no se traben. Cada caso de uso toma los que necesita, siempre así:
//   1. la fila del reclamo;                         editar, confirmar y adjuntar el acta, comunicar su huella
//   2. el bien, `FOR SHARE`;                        el alta, y editar si cambia el bien
//   3. el del informe conjunto de la línea;         congelar
//   4. este;                                        congelar exclusivo; adjuntar, el alta y editar, compartido
//   5. el del acta de la red;                       congelar
//   6. el de la huella del acta;                    adjuntar
//   7. la cabeza de la auditoría, una para todo.    todos
// Congelar nunca toma la fila de un reclamo ni la de un bien, y quien toma el del informe para otra cosa no toma este.
import { sql } from "@crm/db";
import type { Trx } from "./comun.ts";

/** Toma el candado de las constataciones de la empresa, hasta el final de la transacción (el porqué, arriba). */
export async function candadoDeLasConstataciones(
  trx: Trx,
  empresa: string,
  modo: "exclusivo" | "compartido",
): Promise<void> {
  const tomar = sql.raw(modo === "exclusivo" ? "pg_advisory_xact_lock" : "pg_advisory_xact_lock_shared");
  await sql`select ${tomar}(hashtextextended(${`bienes.constataciones/${empresa}`}, 0))`.execute(trx);
}
