// Proceso del worker: `pnpm --filter @crm/worker dev` (contra la base de `pnpm infra`) o `start` en producción,
// después de `pnpm --filter @crm/db db:migrar` con DATABASE_URL_MIGRACION (el worker de producción no migra).
import { instalarApagado } from "./apagado.ts";
import { componerModulos } from "./composicion.ts";
import { type Configuracion, ErrorDeConfiguracion, leerConfiguracion } from "./configuracion.ts";
import { type ConfiguracionDeLosModulos, leerConfiguracionDeLosModulos } from "./configuracionDeLosModulos.ts";
import { EsquemaDesactualizado } from "./esquema.ts";
import { crearLog } from "./log.ts";
import { crearWorker } from "./worker.ts";

/** Lee las dos configuraciones y, si alguna falla, nombra juntos los problemas de ambas. */
function leer<T>(lectura: () => T, problemas: string[]): T | undefined {
  try {
    return lectura();
  } catch (error) {
    if (!(error instanceof ErrorDeConfiguracion)) throw error;
    problemas.push(...error.problemas);
    return undefined;
  }
}

const problemas: string[] = [];
const leida = leer(() => leerConfiguracion(process.env), problemas);
const deLosModulos = leer(() => leerConfiguracionDeLosModulos(process.env), problemas);
if (problemas.length || !leida || !deLosModulos) {
  console.error(new ErrorDeConfiguracion(problemas).message);
  process.exit(1);
}
const configuracion: Configuracion = leida;
const modulos: ConfiguracionDeLosModulos = deLosModulos;

const log = crearLog(configuracion.nivelDeLog);
// Los suscriptores y las tareas de cada módulo, con sus puertos (ADR 0009 §2). Un nombre repetido no deja arrancar.
const { suscriptores, tareas } = componerModulos({ configuracion: modulos });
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
