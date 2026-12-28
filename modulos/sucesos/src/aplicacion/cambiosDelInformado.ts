// Registra qué cambió de un suceso desde que se informó (T1-496; REQ-SUC-008 y REQ-SUC-017; contrato 7.6.4.2 y 24.3.3), en
// `cambios_del_suceso_informado` y en la transacción del cambio. Todo caso de uso que escribe la fila de `sucesos.sucesos` saca
// la foto con el suceso ya bloqueado (`FOR UPDATE`), escribe y registra. Compara la fila entera como quedó en la base: una
// columna nueva entra sola. Qué se lista y con qué valores lo dice `dominio/cambiosDelInformado.ts`.
import { sql } from "@crm/db";
import { nuevoId } from "@crm/nucleo";
import { cambiosDelInformado, type FotoDeLaFila } from "../dominio/cambiosDelInformado.ts";
import type { Trx } from "./comun.ts";

export type FotosDeSucesos = ReadonlyMap<string, FotoDeLaFila>;

/** La fila de cada suceso como está ahora. Se llama con los sucesos ya bloqueados y antes de escribirlos. */
export async function fotosDeSucesos(trx: Trx, ids: readonly string[]): Promise<FotosDeSucesos> {
  const { rows } = await sql<{ id: string; foto: FotoDeLaFila }>`
    select s.id, to_jsonb(s) as foto from sucesos.sucesos s where s.id = any(${[...ids]}) order by s.id`.execute(trx);
  return new Map(rows.map(({ id, foto }) => [id, foto]));
}

/**
 * Agrega una fila por cada dato que cambió desde `antes`, si el suceso ya estaba informado. Va después de la escritura que
 * sube la versión y antes de la auditoría, que frena a las demás. `personas`: el conductor o el jefe de tren que se
 * corrigieron. Uno igual al guardado también cuenta: si no, el expediente sin reservados lo confirmaría (T1-485; Ley 25.326,
 * arts. 9 y 10).
 */
export async function registrarCambiosDelInformado(
  trx: Trx,
  antes: FotosDeSucesos,
  personas: Parameters<typeof cambiosDelInformado>[2] = [],
): Promise<void> {
  const filas = [...(await fotosDeSucesos(trx, [...antes.keys()]))].flatMap(([id, foto]) =>
    cambiosDelInformado(antes.get(id) as FotoDeLaFila, foto, personas).map((cambio) => ({
      id: nuevoId("csi"),
      suceso_id: id,
      version: foto.version as number,
      ...cambio,
      conservar_hasta: foto.conservar_hasta as string,
    })),
  );
  if (filas.length > 0) await trx.insertInto("sucesos.cambios_del_suceso_informado").values(filas).execute();
}
