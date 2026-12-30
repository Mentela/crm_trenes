// Registra qué cambió de un suceso desde el alta (T1-496; REQ-SUC-008 y REQ-SUC-017; contrato 7.6.4.2 y 24.3.3), en
// `cambios_del_suceso` y en la transacción del cambio. Todo caso de uso que escribe la fila de `sucesos.sucesos` saca
// la foto con el suceso ya bloqueado (`FOR UPDATE`), escribe y registra. Compara la fila entera como quedó en la base: una
// columna nueva entra sola. Qué se lista y con qué valores lo dice `dominio/cambiosDelSuceso.ts`.
import { sql } from "@crm/db";
import { nuevoId } from "@crm/nucleo";
import { CON_VALORES_RESERVADOS, cambiosDelSuceso, type FotoDeLaFila } from "../dominio/cambiosDelSuceso.ts";
import type { Trx } from "./comun.ts";

export type FotosDeSucesos = ReadonlyMap<string, FotoDeLaFila>;

/** Un dato que cambió y su fila en `cambios_del_suceso`: lo que lleva la auditoría en lugar de los dos valores (T1-567). */
export type CambioGuardado = { campo: string; id: string };

/** La fila de cada suceso como está ahora. Se llama con los sucesos ya bloqueados y antes de escribirlos. */
export async function fotosDeSucesos(trx: Trx, ids: readonly string[]): Promise<FotosDeSucesos> {
  const { rows } = await sql<{ id: string; foto: FotoDeLaFila }>`
    select s.id, to_jsonb(s) as foto from sucesos.sucesos s where s.id = any(${[...ids]}) order by s.id`.execute(trx);
  return new Map(rows.map(({ id, foto }) => [id, foto]));
}

/**
 * Agrega una fila por cada dato que cambió desde `antes`, en cualquier estado del suceso. Va después de la escritura que
 * sube la versión y antes de la auditoría, que frena a las demás. `personas`: el conductor o el jefe de tren que se
 * corrigieron. Uno igual al guardado también cuenta: si no, el expediente sin reservados lo confirmaría (T1-485; Ley 25.326,
 * arts. 9 y 10).
 *
 * Devuelve, por suceso, las filas de los campos que la auditoría no lleva en claro y cuyos valores están solo acá
 * (`CON_VALORES_RESERVADOS`): quien audita el suceso se las pasa a `auditarCambio`.
 */
export async function registrarCambiosDelSuceso(
  trx: Trx,
  antes: FotosDeSucesos,
  personas: Parameters<typeof cambiosDelSuceso>[2] = [],
): Promise<ReadonlyMap<string, readonly CambioGuardado[]>> {
  const filas = [...(await fotosDeSucesos(trx, [...antes.keys()]))].flatMap(([id, foto]) =>
    cambiosDelSuceso(antes.get(id) as FotoDeLaFila, foto, personas).map((cambio) => ({
      id: nuevoId("cds"),
      suceso_id: id,
      version: foto.version as number,
      ...cambio,
      conservar_hasta: foto.conservar_hasta as string,
    })),
  );
  if (filas.length > 0) await trx.insertInto("sucesos.cambios_del_suceso").values(filas).execute();
  const reservadas = filas.filter(({ campo }) => CON_VALORES_RESERVADOS.includes(campo));
  return new Map(
    [...antes.keys()].map((id) => [
      id,
      reservadas.filter((fila) => fila.suceso_id === id).map((fila) => ({ campo: fila.campo, id: fila.id })),
    ]),
  );
}
