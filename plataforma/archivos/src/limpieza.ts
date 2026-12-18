// Limpieza de los MinIO de prueba que dejó una corrida cortada (T1-335). `detener()` borra el contenedor de cada
// archivo de test; si la corrida se corta (un `kill`, un timeout del agente, Ctrl+C), nada lo borra y `--rm` no
// alcanza, porque MinIO no termina solo. En el servidor de desarrollo compartido llegaron a quedar 69 vivos.
//
// Etiquetas: además de `crm.pruebas=archivos`, cada contenedor lleva `crm.pruebas.inicio=<ISO>` (hora en que se
// levantó) y `crm.pruebas.pid=<pid>@<host>` (el proceso que lo levantó). Las pone `levantarS3DePrueba` en el mismo
// `docker run`, así la marca nace con el contenedor.
//
// Regla: una vez por proceso, antes de levantar el primero, se borra (`docker rm --force --volumes`) un contenedor
// `crm.pruebas=archivos` solo si tiene las dos etiquetas nuevas, su dueño es de este host, su inicio es de hace más de
// ANTIGUEDAD_PARA_LIMPIAR y su proceso dueño ya no existe. Uno sin las etiquetas nuevas (de una rama de antes de
// T1-335, que puede estar corriendo en el mismo Docker) o de otro host no se toca: no hay forma de saber si es de una
// corrida viva. Un error de Docker se avisa y la corrida sigue.
//
// Borrado a mano de los que queden, solo cuando ninguna corrida esté usando ese Docker (los borra todos):
//
//   docker rm -f $(docker ps -aq --filter label=crm.pruebas=archivos)
import { execFile } from "node:child_process";
import { hostname } from "node:os";
import { promisify } from "node:util";

const ejecutar = promisify(execFile);

export const ETIQUETA = "crm.pruebas=archivos";
export const ETIQUETA_INICIO = "crm.pruebas.inicio";
export const ETIQUETA_DUENO = "crm.pruebas.pid";

/**
 * Antigüedad mínima para borrar un MinIO de prueba huérfano: 2 h. Una corrida completa de `pnpm verificar` tarda
 * minutos y cada MinIO vive lo que dura su archivo de test; 2 h deja margen de sobra para una corrida lenta o pausada
 * en un depurador, y los huérfanos igual se van en la corrida siguiente.
 */
export const ANTIGUEDAD_PARA_LIMPIAR = 2 * 60 * 60 * 1000;

/** Las etiquetas de `docker run` que identifican al contenedor como de esta corrida (además de ETIQUETA). */
export function etiquetasDeCorrida(ahora: number = Date.now()): string[] {
  return [
    "--label",
    ETIQUETA,
    "--label",
    `${ETIQUETA_INICIO}=${new Date(ahora).toISOString()}`,
    "--label",
    `${ETIQUETA_DUENO}=${process.pid}@${hostname()}`,
  ];
}

export type MinioDePrueba = {
  id: string;
  /** Valor de ETIQUETA_INICIO; vacío si no la tiene. */
  inicio: string;
  /** Valor de ETIQUETA_DUENO; vacío si no la tiene. */
  dueno: string;
};

/** Los contenedores con ETIQUETA (corriendo o no) y sus etiquetas de corrida, leídos de `docker ps`. */
export async function listarMiniosDePrueba(docker: string): Promise<MinioDePrueba[]> {
  const { stdout } = await ejecutar(docker, [
    "ps",
    "--all",
    "--no-trunc",
    "--filter",
    `label=${ETIQUETA}`,
    "--format",
    `{{.ID}}\t{{.Label "${ETIQUETA_INICIO}"}}\t{{.Label "${ETIQUETA_DUENO}"}}`,
  ]);
  return stdout
    .split(/\r?\n/)
    .filter((linea) => linea.trim() !== "")
    .map((linea) => {
      const [id = "", inicio = "", dueno = ""] = linea.split("\t");
      return { id: id.trim(), inicio: inicio.trim(), dueno: dueno.trim() };
    });
}

/** Si el proceso existe en este host. EPERM: existe, pero es de otro usuario. */
export function procesoVivo(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === "EPERM";
  }
}

export type OpcionesDeLimpieza = {
  /** Hora de referencia en milisegundos; por defecto, la actual. */
  ahora?: number;
  /** Dónde se avisa un error de Docker; por defecto, `console.warn`. */
  avisar?: (mensaje: string) => void;
};

function esHuerfano({ inicio, dueno }: MinioDePrueba, ahora: number): boolean {
  const separador = dueno.lastIndexOf("@");
  if (separador <= 0 || dueno.slice(separador + 1) !== hostname()) return false;
  const pidTexto = dueno.slice(0, separador);
  if (!/^\d+$/.test(pidTexto)) return false;
  const desde = Date.parse(inicio);
  if (Number.isNaN(desde) || ahora - desde <= ANTIGUEDAD_PARA_LIMPIAR) return false;
  return !procesoVivo(Number(pidTexto));
}

/**
 * Borra los MinIO de prueba huérfanos de este host según la regla de arriba. Nunca falla: un error de `docker ps` o de
 * un borrado (otra corrida puede estar borrándolo a la vez) se avisa y sigue. Devuelve los ids que borró esta llamada.
 */
export async function limpiarMiniosHuerfanos(docker: string, opciones: OpcionesDeLimpieza = {}): Promise<string[]> {
  const ahora = opciones.ahora ?? Date.now();
  const avisar = opciones.avisar ?? console.warn;
  let contenedores: MinioDePrueba[];
  try {
    contenedores = await listarMiniosDePrueba(docker);
  } catch (error) {
    avisar(`No se pudieron listar los MinIO de prueba huérfanos: ${(error as Error).message.trim()}`);
    return [];
  }
  const borrados: string[] = [];
  for (const contenedor of contenedores) {
    if (!esHuerfano(contenedor, ahora)) continue;
    try {
      await ejecutar(docker, ["rm", "--force", "--volumes", contenedor.id]);
      borrados.push(contenedor.id);
    } catch (error) {
      avisar(`No se pudo borrar el MinIO de prueba huérfano ${contenedor.id}: ${(error as Error).message.trim()}`);
    }
  }
  return borrados;
}

const limpiezas = new Map<string, Promise<void>>();

/**
 * Limpia los MinIO de prueba huérfanos del Docker de `docker` una sola vez por proceso (por módulo cargado: con el
 * aislamiento de Vitest, una vez por archivo de test). Nunca falla.
 */
export function limpiarUnaVezPorProceso(
  docker: string,
  limpiar: (docker: string) => Promise<unknown> = limpiarMiniosHuerfanos,
  avisar: (mensaje: string) => void = console.warn,
): Promise<void> {
  let limpieza = limpiezas.get(docker);
  if (limpieza === undefined) {
    limpieza = limpiar(docker).then(
      () => {},
      (error: unknown) => avisar(`No se pudieron limpiar los MinIO de prueba huérfanos: ${(error as Error).message}`),
    );
    limpiezas.set(docker, limpieza);
  }
  return limpieza;
}
