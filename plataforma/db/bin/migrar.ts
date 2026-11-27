// `pnpm --filter @crm/db db:migrar`: aplica las migraciones pendientes de todo el monorepo con la credencial del
// migrador (DATABASE_URL_MIGRACION, ADR 0011). Sin ella, en desarrollo cae a DATABASE_URL con un aviso; en
// producción no migra.
import { fileURLToPath } from "node:url";
import { migrarMonorepo } from "../src/index.ts";

const raiz = fileURLToPath(new URL("../../../", import.meta.url));
try {
  const aplicadas = await migrarMonorepo(raiz);
  for (const m of aplicadas) console.log(`  + ${m.esquema}/${m.nombre}`);
  console.log(`migraciones: ${aplicadas.length} aplicada(s)`);
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
}
