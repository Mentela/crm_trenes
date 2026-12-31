// Proceso del worker: `pnpm --filter @crm/worker dev` (contra la base de `pnpm infra`) o `start` en producción,
// después de `pnpm --filter @crm/db db:migrar` con DATABASE_URL_MIGRACION (el worker de producción no migra).
import { crearSalidaDelLog, ultimaLinea } from "@crm/observabilidad";
import { instalarApagado } from "./apagado.ts";
import { componerModulos } from "./composicion.ts";
import { type Configuracion, ErrorDeConfiguracion, leerConfiguracion } from "./configuracion.ts";
import { leerConfiguracionDeExportacion } from "./configuracionDeExportacion.ts";
import { type ConfiguracionDeLosModulos, leerConfiguracionDelArranque } from "./configuracionDeLosModulos.ts";
import { leerConfiguracionDelDisco } from "./configuracionDelDisco.ts";
import { EsquemaDesactualizado, PgBossDesactualizado } from "./esquema.ts";
import { paraElLog } from "./fallas.ts";
import { instalarFallasDelProceso } from "./fallasDelProceso.ts";
import { crearLog } from "./log.ts";
import { MarcaNoAdmitida } from "./marcaDeProduccion.ts";
import { RegistroInvalido } from "./registroInvalido.ts";
import { PoliticaDeColaDistinta } from "./trabajos.ts";
import { crearWorker } from "./worker.ts";

const salida = crearSalidaDelLog("Worker");
// Salga como salga, también en el apagado prolijo: termina de escribir el log, y si no puede lo dice, sin citar ninguna línea
// (T1-635).
process.on("exit", () => {
  const descartadas = salida.cerrar();
  if (descartadas) console.error(`Worker: se descartaron ${descartadas} líneas del log sin escribir`);
});
// Antes que nada y con su propio log: la configuración, que dice el nivel del otro, todavía no se leyó.
instalarFallasDelProceso(process, crearLog("fatal", salida.alSalir));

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

const log = crearLog(configuracion.nivelDeLog, salida);
// Con el mismo nivel, para lo último que se escribe: sale después de lo pendiente y, si el log falla, por la salida de error.
const alSalir = crearLog(configuracion.nivelDeLog, salida.alSalir);
for (const aviso of deExportacion.avisos) log.warn(aviso);
try {
  // Los suscriptores, las tareas y los trabajos de cada módulo, con sus puertos (ADR 0009 §2). Un nombre repetido no deja
  // arrancar.
  const exportacion = deExportacion.exportacion && { ...deExportacion.exportacion, disco };
  const compuestos = componerModulos({ configuracion: modulos, exportacion });
  const worker = crearWorker({ configuracion, ...compuestos, log });
  let arranque: Promise<void> | undefined;
  // Una señal durante el arranque espera a que termine o falle. Si falla, lo atiende el `catch` de abajo, que espera la misma
  // promesa desde antes: queda por qué falló y sale con 1, no con el 0 del apagado prolijo (T1-635).
  const detener = () => worker.detener().then(() => arranque);
  instalarApagado({ proceso: process, detener, log, alSalir, salir: (codigo) => process.exit(codigo) });
  arranque = worker.iniciar();
  await arranque;
} catch (error) {
  ultimaLinea("Worker", (...linea) => alSalir.error(...linea), ...fallaDelArranque(error));
  process.exit(1);
}

/**
 * Qué queda y con qué texto. El mensaje va solo en estos cinco, que escribe el worker para quien despliega: dicen qué hacer y
 * no citan lo que dijo la base. El de una migración que falla lo cita, así que de ese va el resumen.
 */
function fallaDelArranque(error: unknown): [queda: object, texto: string] {
  if (error instanceof EsquemaDesactualizado) return [{ pendientes: error.pendientes.length }, error.message];
  if (error instanceof MarcaNoAdmitida) return [{ motivo: error.motivo }, error.message];
  if (
    error instanceof PgBossDesactualizado ||
    error instanceof PoliticaDeColaDistinta ||
    error instanceof RegistroInvalido
  ) {
    return [{}, error.message];
  }
  return [{ falla: paraElLog(error) }, "el worker no pudo arrancar"];
}
