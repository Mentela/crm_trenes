// Lo último que dice un proceso antes de salir, igual en la API y en el worker (T1-636; T1-654; REQ-PLA-003).
import { resumenDelError } from "@crm/nucleo/errores-en-registros";

/**
 * `escribir` lanza si la salida estándar falla (`alSalir`, salidaDelLog.ts): enseguida con el disco lleno o sin nadie que la
 * lea; si quien lee está atrasado, recién al vencer el plazo. Entonces lo mismo va a la salida de error, con lo que pasó con
 * el log. `queda` lleva resúmenes, nunca un error entero: el mensaje y el `detail` de uno de la base pueden citar a una
 * persona (Ley 25.326, arts. 4 y 9). `proceso` es el mismo nombre que recibe `crearSalidaDelLog`.
 */
export function ultimaLinea(
  proceso: string,
  escribir: (queda: object, texto: string) => void,
  queda: object,
  texto: string,
): void {
  try {
    escribir(queda, texto);
  } catch (delLog) {
    console.error(`${proceso}: ${texto}`, JSON.stringify({ ...queda, falloDelLog: resumenDelError(delLog) }));
  }
}
