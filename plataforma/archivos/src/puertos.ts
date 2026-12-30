// Puerto para el MinIO de prueba, por debajo del rango de las conexiones salientes (T1-630). Si lo elige Docker, sale
// de ese mismo rango y se lo puede ganar una conexión de otra suite entre que lo elige y lo abre.
import { randomInt } from "node:crypto";
import { readFile } from "node:fs/promises";
import { createServer } from "node:net";

/** De dónde sale el rango de las conexiones salientes en Linux: «32768 60999». */
export const RANGO_DE_SALIDA = "/proc/sys/net/ipv4/ip_local_port_range";

/** El comienzo habitual en Linux. Sirve también donde el archivo no existe: Windows y macOS empiezan en 49152. */
const PRIMERO_POR_DEFECTO = 32_768;

/**
 * El puerto más bajo que se elige. Queda por encima de los fijos del repo (docker-compose.yml, la API, la web y sus
 * e2e; lo comprueba puertos.test.ts) y del 10080, el último que `fetch` rechaza por «bad port».
 */
const PUERTO_MINIMO = 11_000;

/** Con menos puertos que estos entre el mínimo y el rango de salida, las corridas a la vez chocarían entre sí. */
const LUGAR_MINIMO = 100;

/** El primer puerto de las conexiones salientes de este sistema. */
export async function primerPuertoDeSalida(archivo = RANGO_DE_SALIDA): Promise<number> {
  const contenido = await readFile(archivo, "utf8").catch(() => "");
  const primero = /^(\d+)\s+\d+\s*$/.exec(contenido)?.[1];
  return primero === undefined ? PRIMERO_POR_DEFECTO : Number(primero);
}

/**
 * Si se puede escuchar en ese puerto. Hace falta mirarlo antes: cuando lo tiene otro contenedor, Docker no dice
 * «address already in use» sino «port is already allocated», y ese error no se reintenta.
 */
function estaLibre(puerto: number): Promise<boolean> {
  return new Promise((resolver) => {
    const servidor = createServer();
    servidor.once("error", () => resolver(false));
    servidor.listen({ host: "127.0.0.1", port: puerto, exclusive: true }, () => servidor.close(() => resolver(true)));
  });
}

/** Un entero al azar desde `desde` y menor que `hasta`, como `randomInt`. */
export type Azar = (desde: number, hasta: number) => number;

/**
 * Un puerto libre al azar por debajo de `primeroDeSalida` que no esté en `yaProbados`. Si el sorteado no sirve, sigue
 * con los que le siguen. `undefined` si no hay lugar debajo del rango: ahí lo elige Docker.
 */
export async function elegirPuerto(opciones: {
  primeroDeSalida: number;
  yaProbados?: ReadonlySet<number>;
  azar?: Azar;
}): Promise<number | undefined> {
  const { primeroDeSalida, yaProbados = new Set(), azar = randomInt } = opciones;
  const cantidad = primeroDeSalida - PUERTO_MINIMO;
  if (cantidad < LUGAR_MINIMO) return undefined;
  const sorteado = azar(PUERTO_MINIMO, primeroDeSalida) - PUERTO_MINIMO;
  for (let i = 0; i < cantidad; i++) {
    const puerto = PUERTO_MINIMO + ((sorteado + i) % cantidad);
    if (!yaProbados.has(puerto) && (await estaLibre(puerto))) return puerto;
  }
  return undefined;
}
