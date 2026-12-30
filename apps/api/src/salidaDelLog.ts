// La salida estándar de la API para el log (T1-636). Escribe cada línea en el acto y, si quien lee está atrasado, guarda lo
// que no entró y lo reintenta, sin frenar a la API. La de pino escribe en otro hilo: al salir no sabe cuánto entró de lo
// último que mandó, así que lo pierde o lo corta, y reintenta sin fin lo demás. Entre esas líneas puede estar el único
// respaldo de un cambio del modo degradado sin auditar (ADR 0019 §3).
import { writeSync } from "node:fs";
import type { DestinationStream } from "pino";

/**
 * Cuánto se espera, como mucho y en total, a quien lee el log atrasado antes de salir. Lo mismo que el cierre del modo
 * degradado y el del pool (`TOPE_DE_CIERRE_MS`), y la mitad de los 10 s que Docker da por omisión antes de matar el
 * proceso: docker-compose.yml no dice otra cosa.
 */
export const PLAZO_DE_SALIDA_MS = 5_000;
/** Cada cuánto se vuelve a probar mientras la salida no acepta más. */
const REINTENTO_MS = 20;

const codigoDe = (error: unknown) => (error as NodeJS.ErrnoException).code;
/** La salida está llena porque quien la lee está atrasado: es pasajero. Cualquier otro error es definitivo. */
const lectorAtrasado = (error: unknown) => codigoDe(error) === "EAGAIN" || codigoDe(error) === "EBUSY";

const NADA = Buffer.alloc(0);
const cuantasLineas = (texto: string) => texto.split("\n").length - 1;

export type SalidaDelLog = DestinationStream & {
  /**
   * Para la última línea del proceso: espera hasta `PLAZO_DE_SALIDA_MS` a que salga lo pendiente y la escribe al final.
   * Mientras espera no atiende nada más. Lanza el error de escritura si no pudo.
   */
  alSalir: DestinationStream;
  /** Con el mismo plazo, termina de escribir lo pendiente. Devuelve cuántas líneas se descartaron. No lanza. */
  cerrar(): number;
};

export function crearSalidaDelLog(): SalidaDelLog {
  // Leer `process.stdout` hace que Node abra la salida sin bloqueo: si no, un lector atrasado frenaría a la API.
  const fd = process.stdout.fd ?? 1;
  /** Lo que se está escribiendo: puede haber entrado una parte. Después va `siguientes`. */
  let actual: Buffer = NADA;
  let siguientes = "";
  let reintento: NodeJS.Timeout | undefined;
  /** El primer error definitivo: desde ahí no se escribe más. */
  let rota: { error: unknown } | undefined;
  let sinEscribir = 0;
  let vence: number | undefined;

  /** Escribe todo lo que entre. Devuelve el error si quien lee está atrasado, y lanza si es definitivo. */
  function vaciar(): unknown {
    if (rota) throw rota.error;
    try {
      for (;;) {
        if (!actual.length) {
          if (!siguientes) return undefined;
          actual = Buffer.from(siguientes);
          siguientes = "";
        }
        actual = actual.subarray(writeSync(fd, actual));
      }
    } catch (error) {
      if (lectorAtrasado(error)) return error;
      rota = { error };
      throw error;
    }
  }

  function vaciarConPlazo(): void {
    vence ??= performance.now() + PLAZO_DE_SALIDA_MS;
    for (let atrasado = vaciar(); atrasado; atrasado = vaciar()) {
      if (performance.now() >= vence) throw atrasado;
      // Duerme el hilo entero: no usa la CPU, y no se sigue atendiendo en un estado que no se conoce.
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, REINTENTO_MS);
    }
  }

  function escribirLoPendiente(): void {
    reintento = undefined;
    try {
      if (vaciar()) reintento = setTimeout(escribirLoPendiente, REINTENTO_MS).unref();
    } catch (error) {
      // Como la de pino: sin nadie que lea, la API sigue sin log; con cualquier otro error, es uno sin atender.
      if (codigoDe(error) === "EPIPE") return;
      setImmediate(() => {
        throw error;
      });
    }
  }

  return {
    write(linea) {
      if (rota) {
        sinEscribir += cuantasLineas(linea);
        return;
      }
      siguientes += linea;
      if (!reintento) escribirLoPendiente();
    },
    alSalir: {
      write(linea) {
        vaciarConPlazo();
        actual = Buffer.from(linea);
        try {
          vaciarConPlazo();
        } catch (error) {
          // La recibe quien escribe, que la manda a otro lado: no cuenta como descartada.
          actual = NADA;
          throw error;
        }
      },
    },
    cerrar() {
      try {
        vaciarConPlazo();
        return sinEscribir;
      } catch {
        return sinEscribir + cuantasLineas(actual.toString("utf8") + siguientes);
      }
    },
  };
}
