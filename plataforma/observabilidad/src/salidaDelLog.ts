// La salida estándar para el log de un proceso, la misma para la API y el worker (T1-636; T1-654). Escribe cada línea en el
// acto y, si quien lee está atrasado, guarda lo que no entró y lo reintenta. La de pino escribe en otro hilo: al salir no
// sabe cuánto entró de lo último que mandó, así que lo pierde o lo corta, y reintenta sin fin lo demás. Entre esas líneas
// puede estar, en la API, el único respaldo de un cambio del modo degradado sin auditar (ADR 0019 §3).
//
// Un lector atrasado no frena al proceso solo si la salida no bloquea, y eso depende del despliegue: con una tubería propia,
// Node la abre así. En una terminal, o si la tubería la comparte otro proceso de Node que termina y la deja bloqueante, cada
// escritura espera a que lean: con el lector parado, el proceso no atiende nada, ni SIGTERM, y el plazo de abajo no corre.
//
// La salida de error tiene que ir por otra tubería: si es la misma y el plazo vence, el aviso también se pierde.
//
// Quien la usa hace tres cosas: atiende los errores sin atender y escribe el suyo con `ultimaLinea` sobre `alSalir`; llama a
// `cerrar` en el `exit` del proceso; y dice por la salida de error cuántas líneas se descartaron, si hubo.
import { writeSync } from "node:fs";

/** Adonde pino escribe cada línea: con la misma forma que su `DestinationStream`. */
type Destino = { write(linea: string): void };

/**
 * Cuánto se espera, como mucho y en total, a quien lee el log atrasado antes de salir. Lo mismo que esperan en la
 * API el cierre del modo degradado y el del pool (`TOPE_DE_CIERRE_MS`), y la mitad de los 10 s que Docker da por omisión
 * antes de matar el proceso: docker-compose.yml no dice otra cosa.
 */
export const PLAZO_DE_SALIDA_MS = 5_000;
/**
 * Cada cuánto se vuelve a probar mientras la salida no acepta más. En cada vuelta entra, como mucho, una tubería llena (64 KB
 * en Linux): es lo que limita cuánto sale en el plazo aunque quien lee esté al día. Con 20 ms eran unos 16 MB.
 */
const REINTENTO_MS = 1;
/**
 * Cuánto se junta, más o menos, en cada escritura. Nunca todo lo pendiente: pasados unos 512 MB no entra en un texto, y
 * juntarlo lanzaría.
 */
const LOTE = 64 * 1024;

const codigoDe = (error: unknown) => (error as NodeJS.ErrnoException).code;
/** La salida está llena porque quien la lee está atrasado: es pasajero. Cualquier otro error es definitivo. */
const lectorAtrasado = (error: unknown) => codigoDe(error) === "EAGAIN" || codigoDe(error) === "EBUSY";

const NADA = Buffer.alloc(0);
const FIN_DE_LINEA = 0x0a;

function cuantasLineas(parte: Buffer): number {
  let cuantas = 0;
  for (let en = parte.indexOf(FIN_DE_LINEA); en !== -1; en = parte.indexOf(FIN_DE_LINEA, en + 1)) cuantas++;
  return cuantas;
}

export type SalidaDelLog = Destino & {
  /**
   * Para la última línea del proceso: espera hasta `PLAZO_DE_SALIDA_MS` a que salga lo pendiente y la escribe al final.
   * Mientras espera no atiende nada más. Lanza el error de escritura si no pudo.
   */
  alSalir: Destino;
  /** Con el mismo plazo, termina de escribir lo pendiente. Devuelve cuántas líneas se descartaron en total. No lanza. */
  cerrar(): number;
};

function enLaSalidaEstandar(): (parte: Buffer) => number {
  // Leer `process.stdout` hace que Node abra la tubería sin bloqueo.
  const fd = process.stdout.fd ?? 1;
  return (parte) => writeSync(fd, parte);
}

/**
 * `proceso` es cómo se nombra a sí mismo en la salida de error: «API», «Worker». `escribir` devuelve cuántos bytes entraron,
 * y lanza como `writeSync`; se cambia solo en los tests.
 */
export function crearSalidaDelLog(proceso: string, escribir = enLaSalidaEstandar()): SalidaDelLog {
  /** Lo que se está escribiendo: puede haber entrado una parte. Después van las `siguientes`, desde `proxima`. */
  let actual: Buffer = NADA;
  let siguientes: string[] = [];
  let proxima = 0;
  let reintento: NodeJS.Timeout | undefined;
  /** El primer error definitivo: desde ahí no se escribe más. */
  let rota: { error: unknown } | undefined;
  /** Las líneas que ya no se van a escribir. */
  let descartadas = 0;
  let vence: number | undefined;

  function tomarUnLote(): Buffer {
    let lote = "";
    while (proxima < siguientes.length && lote.length < LOTE) lote += siguientes[proxima++];
    // Suelta lo ya tomado sin correr toda la lista en cada lote.
    if (proxima * 2 >= siguientes.length) {
      siguientes = siguientes.slice(proxima);
      proxima = 0;
    }
    return Buffer.from(lote);
  }

  function descartarLoPendiente(): void {
    descartadas += cuantasLineas(actual) + siguientes.length - proxima;
    actual = NADA;
    siguientes = [];
    proxima = 0;
  }

  /** Escribe todo lo que entre. Devuelve el error si quien lee está atrasado, y lanza si es definitivo. */
  function vaciar(): unknown {
    if (rota) throw rota.error;
    try {
      for (;;) {
        if (!actual.length) actual = tomarUnLote();
        if (!actual.length) return undefined;
        actual = actual.subarray(escribir(actual));
      }
    } catch (error) {
      if (lectorAtrasado(error)) return error;
      rota = { error };
      descartarLoPendiente();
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
      // Sin nadie que lea, el proceso sigue sin log, y lo dice ahora: hasta que se cierre, en la API ya no queda el respaldo
      // de un cambio del modo degradado (ADR 0019 §3). Pasa una sola vez: con la salida rota no se vuelve a escribir. Con
      // cualquier otro error, es uno sin atender.
      if (codigoDe(error) === "EPIPE") {
        console.error(`${proceso}: ya nadie lee el log (EPIPE): lo que se escriba desde ahora se descarta`);
        return;
      }
      setImmediate(() => {
        throw error;
      });
    }
  }

  return {
    write(linea) {
      if (rota) {
        descartadas++;
        return;
      }
      siguientes.push(linea);
      if (!reintento) escribirLoPendiente();
    },
    alSalir: {
      write(linea) {
        vaciarConPlazo();
        const anteriores = descartadas;
        actual = Buffer.from(linea);
        try {
          vaciarConPlazo();
        } catch (error) {
          // La recibe quien escribe, que la manda a otro lado: no cuenta como descartada.
          actual = NADA;
          descartadas = anteriores;
          throw error;
        }
      },
    },
    cerrar() {
      try {
        vaciarConPlazo();
      } catch {
        descartarLoPendiente();
      }
      return descartadas;
    },
  };
}
