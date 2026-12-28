// Mantenimiento de lo que es de cada proceso y no de la base: su disco (T1-411; técnico 9.2.6; Ley 25.326, art. 9). Una
// tarea programada (tareas.ts) no sirve: el cron de pg-boss la da a un solo worker, que limpiaría su disco y no el de
// los demás. Acá cada worker la corre al arrancar y después con su propio reloj.
//
// Una vuelta que falla queda en el log y además como un trabajo `failed`, para que se vea en la base. Ese trabajo es
// solo el rastro: se crea y se falla en una misma transacción, en una cola que ningún worker atiende. Así otro worker,
// en otra máquina, nunca lo toma ni puede creer que limpió este disco; `data` dice de qué máquina y proceso es. La
// vuelta siguiente del mismo proceso es el reintento. Guarda el código del error y no su mensaje, que puede citar un dato
// de una persona (Ley 25.326, art. 4; T1-540).
import { hostname } from "node:os";
import type { Kysely } from "@crm/db";
import type { PgBoss } from "pg-boss";
import { RestosSinBorrar } from "./exportacion/restos.ts";
import { dejarEnElLog, TrabajoFallido } from "./fallas.ts";
import type { Log } from "./log.ts";
import { adaptadorDe, colaDeFallasDe, type TrabajoADemanda } from "./trabajos.ts";

/** Programa una vuelta dentro de `ms` y devuelve cómo cancelarla. Los tests pasan uno que avanzan a mano. */
export type Temporizador = (vuelta: () => Promise<void>, ms: number) => () => void;

export const temporizadorDelSistema: Temporizador = (vuelta, ms) => {
  const id = setTimeout(() => void vuelta(), ms);
  return () => clearTimeout(id);
};

export type Mantenimiento = {
  /** Corre la primera vuelta de cada uno, la espera y programa las siguientes. */
  iniciar(): Promise<void>;
  /** Cancela las vueltas programadas; la promesa espera solo a las que ya estaban corriendo. */
  detener(): Promise<void>;
};

export type OpcionesDeMantenimiento = {
  trabajos: readonly TrabajoADemanda[];
  boss: PgBoss;
  db: Kysely<object>;
  log: Log;
  temporizador: Temporizador;
};

export function crearMantenimiento({ trabajos, boss, db, log, temporizador }: OpcionesDeMantenimiento): Mantenimiento {
  let detenido = false;
  const programadas = new Map<string, () => void>();
  const enCurso = new Set<Promise<void>>();

  async function dejarFallido(cola: string, error: unknown) {
    // El de `RestosSinBorrar` lo arma la limpieza con rutas y códigos del sistema: dice qué carpeta hay que borrar a mano.
    const { message } = error instanceof RestosSinBorrar ? error : new TrabajoFallido(cola, error);
    await db.transaction().execute(async (trx) => {
      const opciones = { db: adaptadorDe(trx) };
      const id = await boss.send(cola, { maquina: hostname(), pid: process.pid }, { ...opciones, retryLimit: 0 });
      if (!id) throw new Error(`pg-boss no creó el trabajo fallido de ${cola}`);
      await boss.fail(cola, id, { message }, opciones);
    });
  }

  /** Nunca lanza: una vuelta que falla no frena al worker ni a las que siguen. */
  async function correr(cola: string, mantenimiento: NonNullable<TrabajoADemanda["enCadaProceso"]>) {
    const proceso = { cola, id: `del proceso ${process.pid}` };
    const rastro = { mantenimiento: cola };
    try {
      await mantenimiento.correr({ log });
    } catch (error) {
      dejarEnElLog(log, proceso, error, rastro, "falló el mantenimiento de este proceso");
      try {
        await dejarFallido(cola, error);
      } catch (errorAlRegistrar) {
        dejarEnElLog(log, proceso, errorAlRegistrar, rastro, "no se pudo dejar el trabajo fallido");
      }
    }
  }

  async function vuelta(cola: string, mantenimiento: NonNullable<TrabajoADemanda["enCadaProceso"]>): Promise<void> {
    programadas.delete(cola);
    const corriendo = correr(cola, mantenimiento);
    enCurso.add(corriendo);
    await corriendo;
    enCurso.delete(corriendo);
    // La siguiente se programa al terminar esta: nunca hay dos a la vez en el mismo proceso.
    if (!detenido) {
      programadas.set(
        cola,
        temporizador(() => vuelta(cola, mantenimiento), mantenimiento.cadaMs),
      );
    }
  }

  return {
    async iniciar() {
      for (const trabajo of trabajos) {
        if (!trabajo.enCadaProceso) continue;
        const cola = colaDeFallasDe(trabajo.nombre, trabajo.enCadaProceso.proposito);
        await boss.createQueue(cola, { retryLimit: 0 });
        await vuelta(cola, trabajo.enCadaProceso);
      }
    },
    async detener() {
      detenido = true;
      for (const cancelar of programadas.values()) cancelar();
      programadas.clear();
      await Promise.all(enCurso);
    },
  };
}
