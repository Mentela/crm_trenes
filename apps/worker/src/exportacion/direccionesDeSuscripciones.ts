// Qué sale de la dirección de cada sistema suscripto (`eventos.suscripciones.url`) en la exportación completa (T1-562;
// REQ-PLA-011 y REQ-PLA-004; Ley 25.326, arts. 4 y 9; técnico 9.2.6): el protocolo, el servidor y el puerto. Lo demás puede
// ser una clave: el usuario, la clave, el camino (muchos receptores la ponen ahí), la consulta y el fragmento.
//
// - Vale con y sin los datos reservados: es una credencial, como `suscripciones.secreto`. Por eso no es una regla de
//   `exportarEsquemaCompleto`: las reglas no se aplican con `incluirReservados`. Tampoco va en `credenciales`, que dejaría la
//   columna afuera entera.
// - Se recorta lo que la base devuelve, antes de que la exportación lo escriba: la dirección entera no llega al disco, y las
//   filas y las huellas del manifiesto son las del archivo recortado.
// - Si la columna no pasa por acá, por ejemplo porque la exportación la lee de otra manera, la exportación falla.
// - No lanza por una dirección: cada reintento del pedido encontraría la misma fila (PR #491).
import { exportarEsquemaCompleto, type Kysely, type Manifiesto } from "@crm/db";

const ESQUEMA = "eventos";
const COLUMNA = "url";

/** Lo que sale en el lugar de una dirección de la que no se sabe cuál es el servidor. */
export const DIRECCION_ILEGIBLE = "[no se puede leer]";

/** Va en `notas` del manifiesto del paquete. */
export const NOTA_DE_LAS_DIRECCIONES =
  "En eventos/suscripciones.csv, la columna url sale recortada, también con los datos reservados: queda la dirección hasta " +
  "el puerto (el protocolo, el servidor y el puerto; si el puerto no está, es el del protocolo). No salen el usuario, la " +
  "clave, el camino, la consulta ni el fragmento, porque ahí puede haber una credencial del sistema que recibe los avisos. " +
  `Donde dice «${DIRECCION_ILEGIBLE}» había una dirección de la que no se puede saber cuál es el servidor.`;

/** Protocolo, servidor y puerto, leídos como los lee el envío (`new URL`). */
export function recortarDireccion(direccion: string): string {
  try {
    const { protocol, host, pathname, search, hash } = new URL(direccion);
    // Una clave con `/`, `?` o `#` sin codificar (`https://usuario:12/ave@servidor`) hace que se lea el usuario como servidor
    // y el principio de la clave como puerto. No se distingue de una @ legítima en el camino: se reserva de más.
    if (!host || `${pathname}${search}${hash}`.includes("@")) return DIRECCION_ILEGIBLE;
    return `${protocol}//${host}`;
  } catch {
    // El error de `new URL` repite la dirección: no se guarda ni se escribe.
    return DIRECCION_ILEGIBLE;
  }
}

/** Falla si alguna fila exportada con dirección no pasó por el recorte. */
export function comprobarRecorte({ esquema, tablas }: Manifiesto, recortadas: number): void {
  const conDireccion = tablas.filter((t) => t.columnas.includes(COLUMNA)).reduce((suma, t) => suma + t.filas, 0);
  if (recortadas !== conDireccion) {
    throw new Error(`Las direcciones de ${esquema} no pasaron por el recorte: ${recortadas} de ${conDireccion}`);
  }
}

/** `exportarEsquemaCompleto`, con las direcciones de `eventos` recortadas. Los demás esquemas salen igual. */
export async function exportarEsquemaSinDirecciones(
  db: Kysely<object>,
  opciones: Parameters<typeof exportarEsquemaCompleto>[1],
): Promise<Manifiesto> {
  if (opciones.esquema !== ESQUEMA) return exportarEsquemaCompleto(db, opciones);
  let recortadas = 0;
  const conRecorte = db.withPlugin({
    transformQuery: ({ node }) => node,
    async transformResult({ result }) {
      const rows = result.rows.map((fila) => {
        const direccion = fila[COLUMNA];
        if (direccion === undefined) return fila;
        recortadas++;
        return { ...fila, [COLUMNA]: direccion === null ? null : recortarDireccion(String(direccion)) };
      });
      return { ...result, rows };
    },
  });
  const manifiesto = await exportarEsquemaCompleto(conRecorte, opciones);
  comprobarRecorte(manifiesto, recortadas);
  return manifiesto;
}
