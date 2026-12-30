// Los avisos a quien opera por los restos en claro que la limpieza no pudo borrar (T1-427; ADR 0024; Ley 25.326, art. 9;
// técnico 9.2.6): uno abierto por resto o carpeta ilegible, que se da por resuelto cuando ya no está. Llevan la máquina, la
// ruta y el código del sistema, nunca el contenido ni el mensaje del error.
//
// Cerrar uno de más es lo grave: nadie iría a borrar una carpeta con datos personales. Por eso solo se cierra con un id
// seguro del disco y de la carpeta de restos (identidadDelDisco.ts), comprobado antes y después de mirarlos. Ante la duda
// queda abierto, y lo cierra una persona.
import { lstat, readdir } from "node:fs/promises";
import path from "node:path";
import { auditar } from "@crm/auditoria";
import type { Kysely } from "@crm/db";
import { abiertosDelDisco, darPorResuelto, dejarAviso } from "@crm/operacion";
import { escribir, escribirFalla } from "../fallas.ts";
import {
  codigoDelSistema,
  crearIdentidadDelDisco,
  dispositivoDelSistema,
  type LecturaDelDisco,
  type OpcionesDeIdentidad,
} from "../identidadDelDisco.ts";
import type { Log } from "../log.ts";
import type { FallaDeLimpieza } from "./restos.ts";

type DiscoSeguro = Extract<LecturaDelDisco, { seguro: true }>;
type Problema = Pick<FallaDeLimpieza, "tipo" | "ruta">;

export type Vuelta = {
  /** La carpeta de restos de esta vuelta, por su ruta real: es la que se limpia y la que va en los avisos. */
  temporales: string;
  /** Se llama con lo que la limpieza no pudo borrar o leer. Nunca lanza: lo que falla queda en el log. */
  terminar(fallas: readonly FallaDeLimpieza[]): Promise<void>;
};
export type AvisosDeRestos = {
  /** Lee el id del disco antes de que la limpieza mire los restos. Nunca lanza. */
  empezar(contexto: { db: Kysely<object>; log: Log; ahora: Date }): Promise<Vuelta>;
};

/** Solo `ENOENT` dice que no está. Si sigue pero cambió de dueño o de fecha, la limpieza no lo toca y el aviso queda. */
async function noEsta(ruta: string): Promise<boolean> {
  try {
    await lstat(ruta);
    return false;
  } catch (error) {
    return codigoDelSistema(error) === "ENOENT";
  }
}

export function crearAvisosDeRestos({
  maquina,
  carpeta,
  temporales,
  dispositivoDe = dispositivoDelSistema,
}: OpcionesDeIdentidad): AvisosDeRestos {
  const identidad = crearIdentidadDelDisco({ maquina, carpeta, temporales, dispositivoDe });

  async function leerDisco(log: Log): Promise<LecturaDelDisco> {
    const lectura = await identidad.leer();
    if (!lectura.seguro) {
      const { motivo, codigo } = lectura;
      escribir(
        log,
        { carpeta, motivo, ...(codigo ? { codigo } : {}) },
        "sin un id seguro de este disco: en esta vuelta no se da por resuelto ningún aviso de restos",
      );
    }
    return lectura;
  }

  /**
   * La carpeta se lee y está en el mismo sistema de archivos que el id: si no, puede ser un punto de montaje vacío. No se
   * da por hecho que sea la de esta vuelta, aunque cada carpeta de restos tenga su id.
   */
  async function seLee(otra: string, { dispositivo }: DiscoSeguro): Promise<boolean> {
    try {
      await readdir(otra);
      return (await dispositivoDe(otra)) === dispositivo;
    } catch {
      return false;
    }
  }

  /** ADR 0024, punto 4: el problema ya no está, y se leyó bien en esta vuelta la carpeta que lo contiene. */
  async function resuelto({ tipo, ruta }: Problema, disco: DiscoSeguro, fallas: readonly FallaDeLimpieza[]) {
    if (fallas.some((f) => f.tipo === tipo && f.ruta === ruta)) return false;
    if (tipo === "carpeta-de-exportacion-ilegible") return seLee(ruta, disco);
    const contenedora = path.dirname(ruta);
    if (fallas.some((f) => f.tipo === "carpeta-de-exportacion-ilegible" && f.ruta === contenedora)) return false;
    // Se la lee también después: entre una cosa y la otra se pudo desmontar.
    return (await seLee(contenedora, disco)) && (await noEsta(ruta)) && (await seLee(contenedora, disco));
  }

  return {
    async empezar({ db, log, ahora }) {
      const antes = await leerDisco(log);

      async function dejar({ tipo, ruta, codigo }: FallaDeLimpieza) {
        try {
          await dejarAviso(db, { tipo, disco: antes.disco, maquina, ruta, codigo, ahora }, auditar<object>);
        } catch (error) {
          escribirFalla(log, error, { ruta }, "no se pudo guardar el aviso para quien opera");
        }
      }

      async function cerrar(disco: DiscoSeguro, fallas: readonly FallaDeLimpieza[]) {
        const resueltos: Problema[] = [];
        for (const problema of await abiertosDelDisco(db, disco)) {
          if (await resuelto(problema, disco, fallas)) resueltos.push(problema);
        }
        if (!resueltos.length) return;
        const despues = await leerDisco(log);
        if (!despues.seguro) return;
        if (despues.disco !== disco.disco || despues.dispositivo !== disco.dispositivo) {
          escribir(
            log,
            { carpeta },
            "el disco o la carpeta de restos cambió en medio de la vuelta: no se dio por resuelto nada",
          );
          return;
        }
        for (const { tipo, ruta } of resueltos) {
          await darPorResuelto(db, { tipo, disco: disco.disco, ruta, ahora }, auditar<object>);
        }
      }

      return {
        temporales: antes.temporales,
        async terminar(fallas) {
          for (const falla of fallas) await dejar(falla);
          // `cerrar` tampoco cerraría nada: sin un id seguro no hay dispositivo con qué comparar. Se queda porque es la regla,
          // porque el tipo la exige y porque evita buscar los avisos de un id provisorio.
          if (!antes.seguro) return;
          try {
            await cerrar(antes, fallas);
          } catch (error) {
            escribirFalla(log, error, {}, "no se pudieron dar por resueltos los avisos de restos");
          }
        },
      };
    },
  };
}
