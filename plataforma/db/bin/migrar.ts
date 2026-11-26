// `pnpm db:migrar`: aplica las migraciones pendientes de todo el monorepo contra DATABASE_URL.
import { fileURLToPath } from "node:url";
import { crearPool, migrarMonorepo } from "../src/index.ts";

const raiz = fileURLToPath(new URL("../../../", import.meta.url));
const pool = crearPool({ max: 1 });
try {
  const aplicadas = await migrarMonorepo(pool, raiz);
  for (const m of aplicadas) console.log(`  + ${m.esquema}/${m.nombre}`);
  console.log(`migraciones: ${aplicadas.length} aplicada(s)`);
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
} finally {
  await pool.end();
}
