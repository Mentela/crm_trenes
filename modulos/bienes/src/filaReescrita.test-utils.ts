// Lo que puede hacer el dueño de la base con una fila de las que no cambian: reescribirla con los triggers apagados
// (T1-372). Los `check`, los `not null` y el tipo de la columna siguen valiendo; las claves foráneas, no.
import type { Entorno } from "./entorno.test-utils.ts";

export type Reescritura = { tabla: string; id: string; columna: string; valor: string };

/** Corre `hacer` con esa columna de la fila en `valor`, como texto de PostgreSQL, y la deja como estaba. */
export async function conLaColumnaReescrita(
  { base }: Entorno,
  { tabla, id, columna, valor }: Reescritura,
  hacer: () => Promise<void>,
): Promise<void> {
  const cliente = await base.pool.connect();
  const escribir = (nuevo: string) =>
    cliente.query(`update ${tabla} set ${columna} = $2::text::${tipo} where id = $1`, [id, nuevo]);
  const { rows } = await cliente.query(
    `select t.${columna}::text as antes, format_type(a.atttypid, a.atttypmod) as tipo
       from ${tabla} t join pg_attribute a on a.attrelid = t.tableoid and a.attname = $2 where t.id = $1`,
    [id, columna],
  );
  const { antes, tipo } = rows[0] as { antes: string; tipo: string };
  try {
    await cliente.query("set session_replication_role = replica");
    await escribir(valor);
    await hacer();
  } finally {
    await escribir(antes);
    await cliente.query("reset session_replication_role");
    cliente.release();
  }
}
