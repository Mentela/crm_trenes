// Proceso del worker: `pnpm --filter @crm/worker dev` (contra la base de `pnpm infra`) o `start` en producción,
// después de `pnpm --filter @crm/db db:migrar` con DATABASE_URL_MIGRACION (el worker de producción no migra).
import { instalarApagado } from "./apagado.ts";
import { ErrorDeConfiguracion, leerConfiguracion } from "./configuracion.ts";
import { EsquemaDesactualizado } from "./esquema.ts";
import { crearLog } from "./log.ts";
import { suscriptores, tareas } from "./registro.ts";
import { crearWorker } from "./worker.ts";

let configuracion: ReturnType<typeof leerConfiguracion>;
try {
  configuracion = leerConfiguracion(process.env);
} catch (error) {
  if (!(error instanceof ErrorDeConfiguracion)) throw error;
  console.error(error.message);
  process.exit(1);
}

const log = crearLog(configuracion.nivelDeLog);
const worker = crearWorker({ configuracion, suscriptores, tareas, log });
instalarApagado({ proceso: process, detener: worker.detener, log, salir: (codigo) => process.exit(codigo) });

try {
  await worker.iniciar();
} catch (error) {
  // Con el esquema atrasado el mensaje ya dice qué hacer (migrar con la credencial del migrador, ADR 0011).
  if (error instanceof EsquemaDesactualizado) log.error({ pendientes: error.pendientes.length }, error.message);
  else log.error({ err: error }, "el worker no pudo arrancar");
  process.exit(1);
}
