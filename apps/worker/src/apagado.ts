// Apagado prolijo del proceso (ADR 0008): SIGTERM (el orquestador de contenedores) o SIGINT (Ctrl+C) detienen el
// worker, que termina el trabajo en curso antes de cerrar. Una segunda señal no espera más: sale con 1.
import { ultimaLinea } from "@crm/observabilidad";
import { paraElLog } from "./fallas.ts";
import type { Log } from "./log.ts";

type Senal = "SIGTERM" | "SIGINT";
const SENALES: readonly Senal[] = ["SIGTERM", "SIGINT"];

/** Lo único que se usa de `process`: así el test le pasa un emisor de eventos. */
export type ProcesoConSenales = {
  on(evento: Senal, manejador: (senal: Senal) => void): unknown;
  off(evento: Senal, manejador: (senal: Senal) => void): unknown;
};

export type OpcionesDeApagado = {
  proceso: ProcesoConSenales;
  detener: () => Promise<void>;
  log: Log;
  /** El log de la última línea: lanza si no se pudo escribir (`alSalir`). Por defecto, el mismo `log`. */
  alSalir?: Log;
  salir: (codigo: number) => void;
};

/** Instala los manejadores de señales; devuelve la función que los quita. */
export function instalarApagado({ proceso, detener, log, alSalir = log, salir }: OpcionesDeApagado): () => void {
  let apagando = false;
  const alRecibir = (senal: Senal) => {
    if (apagando) {
      // Por qué se cerró tiene que quedar, aunque el log no se pueda escribir (T1-635).
      const texto = "segunda señal: salida inmediata sin esperar el trabajo en curso";
      ultimaLinea("Worker", (...linea) => alSalir.warn(...linea), { senal }, texto);
      salir(1);
      return;
    }
    apagando = true;
    log.info({ senal }, "apagando: se termina el trabajo en curso");
    detener().then(
      () => {
        log.info("worker detenido");
        salir(0);
      },
      (error: unknown) => {
        ultimaLinea("Worker", (...linea) => alSalir.error(...linea), { falla: paraElLog(error) }, "el apagado falló");
        salir(1);
      },
    );
  };
  for (const senal of SENALES) proceso.on(senal, alRecibir);
  return () => {
    for (const senal of SENALES) proceso.off(senal, alRecibir);
  };
}
