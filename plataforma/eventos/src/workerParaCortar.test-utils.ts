// Un worker en su propio proceso, para matarlo de verdad en el medio de una entrega (revisionDeAgotadas.test.ts; T1-679). Se
// corre con `node`, que lee TypeScript, y solo atiende las colas: DATABASE_URL es la base de prueba, con crm_worker.
import { crearDb, crearPool } from "@crm/db";
import { PgBoss } from "pg-boss";
import { crearDespachador } from "./despachador.ts";
import { desarrollo } from "./pruebas.test-utils.ts";
import type { TablasDeEventos } from "./tablas.ts";

const boss = new PgBoss({
  connectionString: String(process.env.DATABASE_URL),
  max: 2,
  migrate: false,
  schedule: false,
  supervise: false,
});
boss.on("error", () => {});
await boss.start();
await crearDespachador<TablasDeEventos>({
  ...desarrollo,
  db: crearDb<TablasDeEventos>(crearPool({ max: 4 })),
  boss,
  maxIntentos: Number(process.env.MAX_INTENTOS),
  // Quien lo mata mira la base y el receptor; lo que quede en su log no importa.
  alFallar: () => {},
}).iniciar({ cadaMs: 60_000, sondeoSegundos: 0.5 });
