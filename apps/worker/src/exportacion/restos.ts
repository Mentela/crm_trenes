// Restos en claro de la exportación completa (T1-221; técnico 9.2.6). Cada intento trabaja en una carpeta propia que
// borra en un `finally`; si el proceso muere, no corre ningún `finally` y quedan en el disco los CSV en claro, con los
// datos reservados si el pedido los pedía. Ley 25.326, art. 9: la seguridad de los datos obliga a no dejarlos ahí. El
// worker los borra al arrancar.
//
// Es un borrado recursivo en una carpeta que puede ser la temporal del sistema, así que solo toca una carpeta (`lstat`,
// sin seguir enlaces) hija directa, con el prefijo de los intentos, del usuario del proceso y más vieja que lo que
// puede durar un intento: la de otro proceso del worker en la misma máquina puede estar en uso.
import type { Stats } from "node:fs";
import { lstat, readdir, rm } from "node:fs/promises";
import path from "node:path";
import type { Log } from "../log.ts";

/** Prefijo de la carpeta temporal de cada intento (`mkdtemp`). */
export const PREFIJO_DE_LA_CARPETA_DEL_INTENTO = "crm-exportacion-";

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
};

/** Borra los restos y deja cada uno en el log con su ruta. No lanza: un resto que no se puede borrar no frena al worker. */
export async function borrarRestosDeExportacion({
  temporales,
  antiguedadMs,
  log,
  ahora = new Date(),
  usuario = process.getuid?.(),
}: OpcionesDeLimpiezaDeRestos): Promise<void> {
  // La fecha de la carpeta nunca es anterior a su creación: si es más vieja que el vencimiento, el intento también.
  const esResto = (datos: Stats) =>
    datos.isDirectory() &&
    (usuario === undefined || datos.uid === usuario) &&
    ahora.getTime() - datos.mtimeMs > antiguedadMs;

  let nombres: string[];
  try {
    nombres = await readdir(temporales);
  } catch (error) {
    log.warn({ err: error, temporales }, "no se pudieron buscar restos de exportaciones cortadas");
    return;
  }
  for (const nombre of nombres) {
    if (!nombre.startsWith(PREFIJO_DE_LA_CARPETA_DEL_INTENTO)) continue;
    const carpeta = path.join(temporales, nombre);
    try {
      if (!esResto(await lstat(carpeta))) continue;
      await rm(carpeta, { recursive: true, force: true });
      log.warn({ carpeta }, "resto de una exportación cortada: carpeta borrada");
    } catch (error) {
      // Otro worker que arranca a la vez ya la borró.
      if ((error as NodeJS.ErrnoException).code === "ENOENT") continue;
      log.error({ err: error, carpeta }, "no se pudo borrar un resto en claro de una exportación cortada");
    }
  }
}
