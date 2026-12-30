// Qué máquina es esta y dónde guarda el id de su disco (ADR 0024, enmiendas 1 y 2; T1-427), solo del entorno (ADR 0008):
//  - WORKER_MAQUINA: el nombre con que una persona la encuentra. Va en los avisos de operación. No identifica el disco. Si se
//    cambia con avisos abiertos, los del nombre anterior no se cierran solos: hay que revisarlos a mano.
//  - WORKER_CARPETA_DEL_DISCO: una carpeta propia del worker, en el mismo volumen que la temporal (TMPDIR) y fuera de ella.
//    Conviene que sea una que todavía no existe adentro del volumen: la crea el worker, solo para su usuario.
// Las dos son obligatorias en producción: en un contenedor el `hostname` puede cambiar en cada arranque.
import { homedir, hostname, tmpdir } from "node:os";
import path from "node:path";
import { ErrorDeConfiguracion } from "./configuracion.ts";

export type ConfiguracionDelDisco = { maquina: string; carpeta: string };

/** De 1 a 255 caracteres (lo que admite `operacion.avisos`), sin saltos de línea ni otros de control. */
const NOMBRE_DE_MAQUINA = /^[^\p{Cc}]{1,255}$/u;

const estaAdentro = (ruta: string, carpeta: string) => {
  const relativa = path.relative(carpeta, ruta);
  return relativa !== ".." && !relativa.startsWith(`..${path.sep}`) && !path.isAbsolute(relativa);
};

export function leerConfiguracionDelDisco(
  entorno: Record<string, string | undefined>,
  temporales = tmpdir(),
  carpetaPersonal = homedir,
): ConfiguracionDelDisco {
  const produccion = entorno.NODE_ENV === "production";
  const problemas: string[] = [];
  const deEntorno = (variable: string, porOmision: () => string) => {
    const valor = entorno[variable]?.trim();
    if (valor) return valor;
    if (!produccion) return porOmision();
    problemas.push(`${variable}: obligatoria en producción (avisos de operación, ADR 0024)`);
    // No se usa: la función termina con el error. `homedir` puede fallar en un contenedor y taparía qué variable falta.
    return "sin-dato";
  };

  const maquina = deEntorno("WORKER_MAQUINA", hostname);
  if (!NOMBRE_DE_MAQUINA.test(maquina)) {
    problemas.push("WORKER_MAQUINA: tiene que tener entre 1 y 255 caracteres, sin saltos de línea");
  }
  const carpeta = deEntorno("WORKER_CARPETA_DEL_DISCO", () => path.join(carpetaPersonal(), ".crm-ferroviario-worker"));
  if (entorno.WORKER_CARPETA_DEL_DISCO?.trim()) {
    if (!path.isAbsolute(carpeta)) {
      problemas.push("WORKER_CARPETA_DEL_DISCO: tiene que ser una ruta absoluta");
    } else if (estaAdentro(carpeta, temporales)) {
      problemas.push("WORKER_CARPETA_DEL_DISCO: tiene que estar fuera de la carpeta temporal (TMPDIR)");
    }
  }

  if (problemas.length) throw new ErrorDeConfiguracion(problemas);
  return { maquina, carpeta };
}
