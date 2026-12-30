// Las transacciones que la aplicación tiene abiertas en la base del entorno (T1-372): para probar que una lectura del
// almacén no retiene una conexión mientras espera la respuesta.
import { sql } from "@crm/db";
import type { Entorno } from "./entorno.test-utils.ts";

/** La última consulta de cada sesión que abrió una transacción y está esperando a la aplicación. */
export async function transaccionesAbiertas({ dbAdmin }: Pick<Entorno, "dbAdmin">): Promise<string[]> {
  const { rows } = await sql<{ query: string }>`
    select query from pg_stat_activity
     where datname = current_database() and pid <> pg_backend_pid() and state = 'idle in transaction'`.execute(dbAdmin);
  return rows.map((r) => r.query);
}
