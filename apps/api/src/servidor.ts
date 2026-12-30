// Proceso de la API: `pnpm --filter @crm/api dev` (contra la base de `pnpm infra`) o `start` en producción.
import { instalarApagado } from "./apagado.ts";
import { fallaDelArranque, iniciarApi } from "./arranque.ts";
import { componerAsignacionesDeRed, componerEvaluacionDelStc, componerModulos } from "./composicion.ts";
import { type Configuracion, ErrorDeConfiguracion, leerConfiguracion } from "./configuracion.ts";
import { type ConfiguracionDeLosModulos, leerConfiguracionDeLosModulos } from "./configuracionDeLosModulos.ts";
import { instalarFallasDelProceso, ultimaLinea } from "./fallasDelProceso.ts";
import { crearLog } from "./log.ts";
import { crearSalidaDelLog } from "./salidaDelLog.ts";

const salida = crearSalidaDelLog();
// Salga como salga, también en el apagado prolijo: termina de escribir el log, y si no puede lo dice, sin citar ninguna línea.
process.on("exit", () => {
  const descartadas = salida.cerrar();
  if (descartadas) console.error(`API: se descartaron ${descartadas} líneas del log sin escribir`);
});
// Antes que nada y con su propio log: la configuración, que dice el nivel del otro, todavía no se leyó.
instalarFallasDelProceso({
  proceso: process,
  log: crearLog("fatal", salida.alSalir),
  salir: (codigo) => process.exit(codigo),
});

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

const log = crearLog(configuracion.nivelDeLog, salida);
try {
  const api = await iniciarApi({
    configuracion,
    log,
    // Los roles reservados solo valen en usuarios de la concesionaria (T1-86): la misma empresa que usan los módulos.
    empresaConcesionaria: modulos.concesion.empresa,
    componer: (pool) => componerModulos({ pool, configuracion: modulos }),
    // ADR 0009 §4 (REQ-RED-006): un subcontratista de ramal ve solo los ramales que le asigna la red ferroviaria.
    asignacionesDeRed: (pool) => componerAsignacionesDeRed({ pool, configuracion: modulos }),
    // Contrato 7.7.2 (REQ-STC-002; ADR 0019): en producción, una línea con el simulador, con la licencia vencida o, desde
    // la TdP, sin sistema queda en modo degradado (503 en sus rutas de operación de STC y tráfico); la API arranca igual.
    evaluacionDelStc: (pool) => componerEvaluacionDelStc({ pool, configuracion: modulos }),
  });
  instalarApagado({ proceso: process, detener: api.detener, log, salir: (codigo) => process.exit(codigo) });
} catch (error) {
  // Con el mismo nivel y después de lo pendiente: si el log no se puede escribir, va a la salida de error (T1-636).
  const alSalir = crearLog(configuracion.nivelDeLog, salida.alSalir);
  ultimaLinea((...linea) => alSalir.error(...linea), fallaDelArranque(error), "la api no pudo arrancar");
  process.exit(1);
}
