// Proceso del worker: `pnpm --filter @crm/worker dev` (contra la base de `pnpm infra`) o `start` en producción,
// después de `pnpm --filter @crm/db db:migrar` con DATABASE_URL_MIGRACION (el worker de producción no migra).
import { instalarApagado } from "./apagado.ts";
import { componerModulos } from "./composicion.ts";
import { type Configuracion, ErrorDeConfiguracion, leerConfiguracion } from "./configuracion.ts";
import { leerConfiguracionDeExportacion } from "./configuracionDeExportacion.ts";
import { type ConfiguracionDeLosModulos, leerConfiguracionDelArranque } from "./configuracionDeLosModulos.ts";
import { leerConfiguracionDelDisco } from "./configuracionDelDisco.ts";
import { EsquemaDesactualizado, PgBossDesactualizado } from "./esquema.ts";
import { escribirFalla } from "./fallas.ts";
import { instalarFallasDelProceso } from "./fallasDelProceso.ts";
import { crearLog, salidaEnElActo } from "./log.ts";
import { MarcaNoAdmitida } from "./marcaDeProduccion.ts";
import { RegistroInvalido } from "./registroInvalido.ts";
import { PoliticaDeColaDistinta } from "./trabajos.ts";
import { crearWorker } from "./worker.ts";

instalarFallasDelProceso(process, crearLog("fatal", salidaEnElActo));

/** Lee las configuraciones y, si alguna falla, nombra juntos los problemas de todas. */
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
const deLosModulos = leer(() => leerConfiguracionDelArranque(process.env), problemas);
// DATABASE_URL_EXPORTACION y el almacén: obligatorios en producción (ADR 0015); fuera, sin ellos, solo un aviso.
const deExportacion = leer(() => leerConfiguracionDeExportacion(process.env), problemas);
// El nombre de la máquina y la carpeta del id de su disco: obligatorios en producción (ADR 0024, enmienda 1; T1-427).
const disco = leer(() => leerConfiguracionDelDisco(process.env), problemas);
if (problemas.length || !leida || !deLosModulos || !deExportacion || !disco) {
  // El almacén lo leen dos configuraciones: un mismo problema se nombra una sola vez.
  console.error(new ErrorDeConfiguracion([...new Set(problemas)]).message);
  process.exit(1);
}
const configuracion: Configuracion = leida;
const modulos: ConfiguracionDeLosModulos = deLosModulos;

const log = crearLog(configuracion.nivelDeLog);
for (const aviso of deExportacion.avisos) log.warn(aviso);
try {
  // Los suscriptores, las tareas y los trabajos de cada módulo, con sus puertos (ADR 0009 §2). Un nombre repetido no deja
  // arrancar.
  const exportacion = deExportacion.exportacion && { ...deExportacion.exportacion, disco };
  const compuestos = componerModulos({ configuracion: modulos, exportacion });
  const worker = crearWorker({ configuracion, ...compuestos, log });
  instalarApagado({ proceso: process, detener: worker.detener, log, salir: (codigo) => process.exit(codigo) });
  await worker.iniciar();
} catch (error) {
  // El mensaje va solo en estos cinco, que escribe el worker para quien despliega: dicen qué hacer y no citan lo que dijo la
  // base. El de una migración que falla lo cita, así que de ese va el resumen.
  if (error instanceof EsquemaDesactualizado) log.error({ pendientes: error.pendientes.length }, error.message);
  else if (
    error instanceof PgBossDesactualizado ||
    error instanceof PoliticaDeColaDistinta ||
    error instanceof RegistroInvalido
  ) {
    log.error(error.message);
  } else if (error instanceof MarcaNoAdmitida) log.error({ motivo: error.motivo }, error.message);
  else escribirFalla(log, error, {}, "el worker no pudo arrancar");
  process.exit(1);
}
