// Ayudas de los tests del worker.
import { readFile } from "node:fs/promises";
import type { BaseDePrueba } from "@crm/db/pruebas";

/**
 * Crea la marca de la base como lo hace el despliegue: con el administrador y el SQL de apps/api/README.md, que es el
 * único que hay. Así se prueba que sus permisos, dados a crm_app, le alcanzan a crm_worker (ADR 0018).
 */
export async function marcarBase(
  base: Pick<BaseDePrueba, "pool">,
  entorno: "produccion" | "pruebas" = "produccion",
): Promise<void> {
  const readme = await readFile(new URL("../../api/README.md", import.meta.url), "utf8");
  const sql = /```sql\r?\n([\s\S]*?)```/.exec(readme)?.[1];
  if (!sql) throw new Error("apps/api/README.md no tiene el SQL de la marca");
  await base.pool.query(sql);
  if (entorno !== "produccion") await base.pool.query("update datos_de_prueba.marca set entorno = $1", [entorno]);
}
