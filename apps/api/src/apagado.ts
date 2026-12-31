// Apagado prolijo (técnico 9.2.2 y ADR 0008): SIGTERM (el orquestador de contenedores) o SIGINT (Ctrl+C) dejan de
// aceptar conexiones, terminan los requests en curso y recién entonces cierran la base. Mientras tanto, un request
// que llegue por una conexión abierta recibe 503 (Fastify, `return503OnClosing`). Una segunda señal no espera más.
import { resumenDelError } from "@crm/nucleo/errores-en-registros";
import { ultimaLinea } from "@crm/observabilidad";
import type { FastifyInstance } from "fastify";

type Senal = "SIGTERM" | "SIGINT";
const SENALES: readonly Senal[] = ["SIGTERM", "SIGINT"];

type Log = { info(...args: unknown[]): void; warn(...args: unknown[]): void; error(...args: unknown[]): void };

/** Lo único que se usa de `process`: así el test le pasa un emisor de eventos. */
export type ProcesoConSenales = {
  on(evento: Senal, manejador: (senal: Senal) => void): unknown;
  off(evento: Senal, manejador: (senal: Senal) => void): unknown;
};

export class ApagadoVencido extends Error {
  constructor(ms: number) {
    super(`Los requests en curso no terminaron en ${ms} ms: se cortaron sus conexiones`);
    this.name = "ApagadoVencido";
  }
}

/**
 * Cierra la app esperando los requests en curso hasta `maxMs`. Los hooks `onClose` (el pool de la base) corren
 * después de que terminan. Si se vence el tope, corta las conexiones que quedan y rechaza con `ApagadoVencido`.
 */
export async function cerrarConTope(app: FastifyInstance, maxMs: number): Promise<void> {
  let temporizador: ReturnType<typeof setTimeout> | undefined;
  const cierre = app.close();
  const tope = new Promise<"vencido">((listo) => {
    temporizador = setTimeout(() => listo("vencido"), maxMs);
  });
  try {
    if ((await Promise.race([cierre.then(() => "cerrado" as const), tope])) === "cerrado") return;
  } finally {
    clearTimeout(temporizador);
  }
  app.server.closeAllConnections();
  await cierre;
  throw new ApagadoVencido(maxMs);
}

export class ArranqueSinTerminar extends Error {
  constructor(ms: number) {
    super(`El arranque no terminó en ${ms} ms: la API se cierra sin esperarlo más`);
    this.name = "ArranqueSinTerminar";
  }
}

/**
 * Con una señal durante el arranque (T1-655): espera a que termine y cierra la API, así no se corta por la mitad ni se pierde
 * por qué falló. Con tope: una base que no contesta no deja el cierre sin volver (el orquestador mandaría SIGKILL).
 */
export async function detenerTrasElArranque(
  arranque: Promise<{ detener(): Promise<void> }>,
  maxMs: number,
): Promise<void> {
  let temporizador: ReturnType<typeof setTimeout> | undefined;
  const tope = new Promise<never>((_, vencer) => {
    temporizador = setTimeout(() => vencer(new ArranqueSinTerminar(maxMs)), maxMs);
  });
  const api = await Promise.race([arranque, tope]).finally(() => clearTimeout(temporizador));
  await api.detener();
}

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
      // Por qué se cerró tiene que quedar, aunque el log no se pueda escribir (T1-655).
      const texto = "segunda señal: salida inmediata sin esperar los requests en curso";
      ultimaLinea("API", (...linea) => alSalir.warn(...linea), { senal }, texto);
      salir(1);
      return;
    }
    apagando = true;
    log.info({ senal }, "apagando: se terminan los requests en curso");
    detener().then(
      () => {
        log.info("api detenida");
        salir(0);
      },
      (error: unknown) => {
        const queda = { falla: resumenDelError(error) };
        ultimaLinea("API", (...linea) => alSalir.error(...linea), queda, "el apagado no terminó prolijo");
        salir(1);
      },
    );
  };
  for (const senal of SENALES) proceso.on(senal, alRecibir);
  return () => {
    for (const senal of SENALES) proceso.off(senal, alRecibir);
  };
}
