// Proceso de la API: `pnpm --filter @crm/api dev` (contra la base de `pnpm infra`) o, en producción, el
// comando de `start` directo, sin pnpm ni un shell delante (README.md, T1-655).
import { crearSalidaDelLog, ultimaLinea } from "@crm/observabilidad";
import { detenerTrasElArranque, instalarApagado } from "./apagado.ts";
import { type Api, fallaDelArranque, iniciarApi } from "./arranque.ts";
import { componerAsignacionesDeRed, componerEvaluacionDelStc, componerModulos } from "./composicion.ts";
import { type Configuracion, ErrorDeConfiguracion, leerConfiguracion } from "./configuracion.ts";
import { type ConfiguracionDeLosModulos, leerConfiguracionDeLosModulos } from "./configuracionDeLosModulos.ts";
import { instalarFallasDelProceso } from "./fallasDelProceso.ts";
import { crearLog } from "./log.ts";

const salida = crearSalidaDelLog("API");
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
// Con el mismo nivel, para lo último que se escribe: sale después de lo pendiente y, si el log falla, por la salida de error.
const alSalir = crearLog(configuracion.nivelDeLog, salida.alSalir);
let arranque: Promise<Api> | undefined;
// Antes de arrancar: sin quien las tome, una señal corta el proceso y se pierde lo que falta escribir (T1-655). Si el arranque
// falla con la API ya apagándose, lo atiende el `catch` de abajo, que espera la misma promesa desde antes: queda por qué falló.
const detener = async () => {
  if (arranque) await detenerTrasElArranque(arranque, configuracion.apagadoMaxMs);
};
instalarApagado({ proceso: process, detener, log, alSalir, salir: (codigo) => process.exit(codigo) });
try {
  arranque = iniciarApi({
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
  await arranque;
} catch (error) {
  ultimaLinea("API", (...linea) => alSalir.error(...linea), fallaDelArranque(error), "la api no pudo arrancar");
  process.exit(1);
}
