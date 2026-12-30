// El id propio del disco de un worker (T1-427; ADR 0024, enmienda 2). Un aviso dice en qué disco quedó una carpeta con
// datos personales en claro (Ley 25.326, art. 9), y solo ese disco puede darlo por resuelto. El nombre de la máquina no
// sirve para eso: se puede repetir por error, y un worker cerraría lo que sigue en el disco de otro.
//
// Es un archivo por nombre de máquina y carpeta de restos, con un id al azar y ese nombre, en una carpeta del mismo volumen
// que la de restos y fuera de ella. Cuál es la de restos (la ruta real y el inodo) va en el nombre del archivo: si TMPDIR es
// un enlace y pasa a apuntar a otra, o la renombran y crean una vacía en su lugar, el id es otro y lo que se abrió con la
// anterior queda abierto. Nunca se reescribe un archivo: cada carpeta tiene el suyo.
//
// Se vuelve a leer en cada vuelta: si el volumen se desmonta, la carpeta de restos aparece vacía y se cerrarían avisos con
// los datos todavía ahí. Sin un id seguro se avisa igual, con uno provisorio, y no se cierra nada.
//
// Límites:
//  - Un disco copiado entero a otra máquina con el mismo nombre comparte el id: cada una puede cerrar avisos de la otra.
//  - Dos volúmenes de contenedores guardados en un mismo disco del anfitrión se ven como un solo sistema de archivos. Por
//    eso las dos carpetas tienen que estar en el mismo volumen, y no solo en el mismo disco.
//  - Si se cambia WORKER_MAQUINA con avisos abiertos, los del nombre anterior no se cierran solos: hay que revisarlos a mano.
//    Lo mismo si cambia la carpeta de restos, salvo que vuelva la anterior.
//  - El inodo dice cuál es la carpeta solo mientras existe. Si la mueven a otro disco y crean otra en su lugar, el sistema
//    puede darle el mismo número, y se vería como la misma. Si el sistema de archivos cambia los números al montarse, cada
//    montaje se ve como otra carpeta, y los avisos anteriores se cierran a mano.
import { createHash, randomUUID } from "node:crypto";
import { constants } from "node:fs";
import { type FileHandle, link, lstat, mkdir, open, realpath, stat, unlink } from "node:fs/promises";
import path from "node:path";
import type { ConfiguracionDelDisco } from "./configuracionDelDisco.ts";

/**
 * `temporales` es la ruta real de la carpeta de restos, o la configurada si no se la pudo seguir. `dispositivo` es el
 * sistema de archivos donde están esa carpeta y el id. Si no es seguro, `disco` es un id provisorio, al azar y uno solo por
 * proceso.
 */
export type LecturaDelDisco =
  | { seguro: true; disco: string; dispositivo: number; temporales: string }
  | { seguro: false; disco: string; temporales: string; motivo: string; codigo?: string };

export type IdentidadDelDisco = {
  /**
   * Lee el disco otra vez. Nunca lanza. Si el archivo no está, lo crea; pero si este proceso ya tuvo un id, solo cuando la
   * carpeta de restos es otra y el archivo de la anterior sigue ahí.
   */
  leer(): Promise<LecturaDelDisco>;
};

export type OpcionesDeIdentidad = ConfiguracionDelDisco & {
  /** La carpeta de restos, que puede ser un enlace: tiene que estar en el mismo sistema de archivos. */
  temporales: string;
  /** Solo para los tests: en qué sistema de archivos está una carpeta. */
  dispositivoDe?: (carpeta: string) => Promise<number>;
};

/** Por qué no hay un id seguro. Los textos son fijos: no citan lo que dice el archivo. */
class SinIdSeguro extends Error {}

const UUID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
/** Con un nombre de 255 caracteres no llega a la mitad. */
const BYTES_MAXIMOS = 4096;
/** En Windows no existen y valen 0. Sin `O_NONBLOCK`, abrir un FIFO esperaría para siempre. */
const SIN_SEGUIR_ENLACES = (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0);

export const codigoDelSistema = (error: unknown) => (error as NodeJS.ErrnoException | null)?.code;
export const dispositivoDelSistema = async (carpeta: string) => (await stat(carpeta)).dev;

/** Del usuario del proceso y sin permisos para nadie más. En Windows no hay dueño ni permisos que mirar. */
function exigirPropio({ uid, mode }: { uid: number; mode: number }, que: string) {
  const usuario = process.geteuid?.();
  if (usuario === undefined) return;
  if (uid !== usuario) throw new SinIdSeguro(`${que} es de otro usuario del sistema`);
  if ((mode & 0o077) !== 0) throw new SinIdSeguro(`${que} tiene permisos para otros usuarios`);
}

function interpretar(texto: string, maquina: string): string {
  let guardado: { disco?: unknown; maquina?: unknown } | null;
  try {
    guardado = JSON.parse(texto);
  } catch {
    throw new SinIdSeguro("el archivo del id está vacío o roto");
  }
  const { disco, maquina: suya } = guardado ?? {};
  if (typeof disco !== "string" || !UUID.test(disco)) throw new SinIdSeguro("el archivo del id está vacío o roto");
  if (suya !== maquina) throw new SinIdSeguro("el archivo del id es de una máquina con otro nombre");
  return disco;
}

async function leerArchivo(archivo: string, maquina: string): Promise<string> {
  let abierto: FileHandle | undefined;
  try {
    abierto = await open(archivo, constants.O_RDONLY | SIN_SEGUIR_ENLACES);
    const datos = await abierto.stat();
    if (!datos.isFile() || datos.size > BYTES_MAXIMOS) throw new SinIdSeguro("el archivo del id está vacío o roto");
    exigirPropio(datos, "el archivo del id");
    return interpretar(await abierto.readFile("utf8"), maquina);
  } finally {
    await abierto?.close();
  }
}

/** Se escribe entero aparte y se publica con `link`, que no pisa: de dos que arrancan a la vez queda el primero. */
async function crearArchivo(archivo: string, maquina: string): Promise<void> {
  const aparte = `${archivo}.${randomUUID()}.nuevo`;
  const abierto = await open(aparte, "wx", 0o600);
  try {
    try {
      await abierto.writeFile(JSON.stringify({ disco: randomUUID(), maquina }));
      await abierto.sync();
    } finally {
      await abierto.close();
    }
    await link(aparte, archivo);
  } catch (error) {
    if (codigoDelSistema(error) !== "EEXIST") throw error;
  } finally {
    await unlink(aparte);
  }
}

export function crearIdentidadDelDisco({
  maquina,
  carpeta,
  temporales,
  dispositivoDe = dispositivoDelSistema,
}: OpcionesDeIdentidad): IdentidadDelDisco {
  const provisorio = randomUUID();
  // El último que tuvo. Si ese archivo ya no está, el volumen se fue: uno nuevo quedaría escrito abajo del punto de montaje.
  let ultimo: string | undefined;

  /** El de esta máquina para esa carpeta. El nombre puede tener cualquier carácter; el archivo lo guarda además entero. */
  async function archivoDe(restos: string): Promise<string> {
    // Sin el dispositivo: su número puede cambiar al reiniciar la máquina. Que sea el mismo volumen lo dice el archivo.
    const { ino } = await stat(restos, { bigint: true });
    const huella = createHash("sha256")
      .update(JSON.stringify([maquina, restos, String(ino)]))
      .digest("hex");
    return path.join(carpeta, `disco-${huella}.json`);
  }

  async function exigirCarpeta(restos: string): Promise<number> {
    if (!ultimo) {
      // Solo el último nivel: si falta el de arriba, puede ser el volumen que no está montado.
      await mkdir(carpeta, { mode: 0o700 }).catch((error: unknown) => {
        if (codigoDelSistema(error) !== "EEXIST") throw error;
      });
    }
    const datos = await lstat(carpeta);
    if (!datos.isDirectory()) throw new SinIdSeguro("la carpeta del id es un enlace o no es una carpeta");
    exigirPropio(datos, "la carpeta del id");
    const dispositivo = await dispositivoDe(carpeta);
    if (dispositivo !== (await dispositivoDe(restos))) {
      throw new SinIdSeguro("la carpeta del id está en otro sistema de archivos que la de restos");
    }
    return dispositivo;
  }

  async function leerOCrear(archivo: string): Promise<string> {
    try {
      return await leerArchivo(archivo, maquina);
    } catch (error) {
      if (codigoDelSistema(error) !== "ENOENT") throw error;
      if (ultimo) await leerArchivo(ultimo, maquina);
      await crearArchivo(archivo, maquina);
      return leerArchivo(archivo, maquina);
    }
  }

  return {
    async leer() {
      let restos = temporales;
      try {
        restos = await realpath(temporales);
        const dispositivo = await exigirCarpeta(restos);
        const archivo = await archivoDe(restos);
        const disco = await leerOCrear(archivo);
        ultimo = archivo;
        return { seguro: true, disco, dispositivo, temporales: restos };
      } catch (error) {
        const inseguro = { seguro: false, disco: provisorio, temporales: restos } as const;
        if (error instanceof SinIdSeguro) return { ...inseguro, motivo: error.message };
        const codigo = codigoDelSistema(error);
        return {
          ...inseguro,
          motivo: "no se pudo leer o crear el id, o no está la carpeta de restos",
          ...(codigo ? { codigo } : {}),
        };
      }
    },
  };
}
