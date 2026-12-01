// Proceso de la API: `pnpm --filter @crm/api dev` (contra la base de `pnpm infra`) o `start` en producción.
import { instalarApagado } from "./apagado.ts";
import { iniciarApi } from "./arranque.ts";
import { componerModulos } from "./composicion.ts";
import { type Configuracion, ErrorDeConfiguracion, leerConfiguracion } from "./configuracion.ts";
import { type ConfiguracionDeLosModulos, leerConfiguracionDeLosModulos } from "./configuracionDeLosModulos.ts";
import { crearLog } from "./log.ts";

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
try {
  const api = await iniciarApi({
    configuracion,
    log,
    // Los roles reservados solo valen en usuarios de la concesionaria (T1-86): la misma empresa que usan los módulos.
    empresaConcesionaria: modulos.concesion.empresa,
    componer: (pool) => componerModulos({ pool, configuracion: modulos }),
  });
  instalarApagado({ proceso: process, detener: api.detener, log, salir: (codigo) => process.exit(codigo) });
} catch (error) {
  log.error({ err: error }, "la api no pudo arrancar");
  process.exit(1);
}
