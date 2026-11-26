// Proceso de la API: `pnpm --filter @crm/api dev` (contra la base de `pnpm infra`) o `start` en producción.
import { instalarApagado } from "./apagado.ts";
import { iniciarApi } from "./arranque.ts";
import { ErrorDeConfiguracion, leerConfiguracion } from "./configuracion.ts";
import { crearLog } from "./log.ts";
import { modulos } from "./registro.ts";

let configuracion: ReturnType<typeof leerConfiguracion>;
try {
  configuracion = leerConfiguracion(process.env);
} catch (error) {
  if (!(error instanceof ErrorDeConfiguracion)) throw error;
  console.error(error.message);
  process.exit(1);
}

const log = crearLog(configuracion.nivelDeLog);
try {
  const api = await iniciarApi({ configuracion, log, modulos });
  instalarApagado({ proceso: process, detener: api.detener, log, salir: (codigo) => process.exit(codigo) });
} catch (error) {
  log.error({ err: error }, "la api no pudo arrancar");
  process.exit(1);
}
