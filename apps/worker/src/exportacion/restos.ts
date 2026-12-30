// Restos en claro de la exportación completa (T1-221; técnico 9.2.6). Cada intento trabaja en una carpeta propia que
// borra en un `finally`; si el proceso muere, no corre ningún `finally` y quedan en el disco los CSV en claro, con los
// datos reservados si el pedido los pedía. Ley 25.326, art. 9: la seguridad de los datos obliga a no dejarlos ahí. El
// worker los borra al arrancar y después cada `INTERVALO_DE_LA_LIMPIEZA_MS` (T1-411).
//
// Es un borrado recursivo en una carpeta que puede ser la temporal del sistema, así que solo toca una carpeta (`lstat`,
// sin seguir enlaces) hija directa, con el prefijo de los intentos, del usuario del proceso y más vieja que lo que
// puede durar un intento: la de otro proceso del worker en la misma máquina puede estar en uso.
import type { Stats } from "node:fs";
import { lstat, lutimes, readdir, rm } from "node:fs/promises";
import path from "node:path";
import type { TipoDeAviso } from "@crm/operacion";
import { escribirFalla, paraElLog } from "../fallas.ts";
import type { Log } from "../log.ts";

/** Prefijo de la carpeta temporal de cada intento (`mkdtemp`). */
export const PREFIJO_DE_LA_CARPETA_DEL_INTENTO = "crm-exportacion-";

/**
 * Espera entre dos limpiezas: media hora. Un resto se borra desde las 6 h de su última modificación y no puede pasar de
 * las 7 h: con una hora justa, lo que tarda cada vuelta ya se pasaría.
 */
export const INTERVALO_DE_LA_LIMPIEZA_MS = 30 * 60 * 1000;

/** Un resto que sigue en el disco, o la carpeta temporal que no se pudo leer. Solo la ruta y el código del sistema. */
export type FallaDeLimpieza = { tipo: TipoDeAviso; ruta: string; codigo: string };

/** Quedaron restos en claro en el disco: con este mensaje queda el trabajo `failed`. */
export class RestosSinBorrar extends Error {
  constructor(fallas: readonly FallaDeLimpieza[]) {
    super(`quedaron restos en claro sin borrar: ${fallas.map((f) => `${f.ruta} (${f.codigo})`).join(", ")}`);
    this.name = "RestosSinBorrar";
  }
}

export type OpcionesDeLimpiezaDeRestos = {
  /** La carpeta donde el trabajo crea las de sus intentos. */
  temporales: string;
  /** Solo se borra una carpeta con más antigüedad que esta: el vencimiento del trabajo. */
  antiguedadMs: number;
  log: Log;
  /** La hora contra la que se mide la antigüedad; la de los archivos es la del sistema. */
  ahora?: Date;
  /** El dueño que tienen que tener las carpetas; por omisión, el del proceso (en Windows no hay, y no se mira). */
  usuario?: number | undefined;
  /** Solo para los tests: cómo se borra una carpeta. Por omisión, `rm` recursivo. */
  borrar?: (carpeta: string) => Promise<void>;
};

const codigoDe = (error: unknown) => (error as NodeJS.ErrnoException).code ?? "sin código";
const borrarCarpeta = (carpeta: string) => rm(carpeta, { recursive: true, force: true });

/** Borra los restos y deja cada uno en el log con su ruta. No lanza: devuelve lo que no pudo leer o borrar. */
export async function borrarRestosDeExportacion({
  temporales,
  antiguedadMs,
  log,
  ahora = new Date(),
  usuario = process.getuid?.(),
  borrar = borrarCarpeta,
}: OpcionesDeLimpiezaDeRestos): Promise<FallaDeLimpieza[]> {
  // La fecha de la carpeta nunca es anterior a su creación: si es más vieja que el vencimiento, el intento también.
  const esResto = (datos: Stats) =>
    datos.isDirectory() &&
    (usuario === undefined || datos.uid === usuario) &&
    ahora.getTime() - datos.mtimeMs > antiguedadMs;

  let nombres: string[];
  try {
    nombres = await readdir(temporales);
  } catch (error) {
    log.warn({ falla: paraElLog(error), temporales }, "no se pudieron buscar restos de exportaciones cortadas");
    return [{ tipo: "carpeta-de-exportacion-ilegible", ruta: temporales, codigo: codigoDe(error) }];
  }
  const fallas: FallaDeLimpieza[] = [];
  for (const nombre of nombres) {
    if (!nombre.startsWith(PREFIJO_DE_LA_CARPETA_DEL_INTENTO)) continue;
    const carpeta = path.join(temporales, nombre);
    let datos: Stats | undefined;
    try {
      datos = await lstat(carpeta);
      if (!esResto(datos)) continue;
      await borrar(carpeta);
      log.warn({ carpeta }, "resto de una exportación cortada: carpeta borrada");
    } catch (error) {
      // Otro worker que arranca a la vez ya la borró.
      if (codigoDe(error) === "ENOENT") continue;
      escribirFalla(log, error, { carpeta }, "no se pudo borrar un resto en claro de una exportación cortada");
      fallas.push({ tipo: "resto-de-exportacion-sin-borrar", ruta: carpeta, codigo: codigoDe(error) });
      // Un borrado a medias cambia la fecha de la carpeta: con la nueva, lo que queda esperaría otras 6 h.
      if (datos) await lutimes(carpeta, datos.atime, datos.mtime).catch(() => undefined);
    }
  }
  return fallas;
}
