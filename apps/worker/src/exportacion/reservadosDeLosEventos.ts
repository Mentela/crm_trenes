// Qué sale en `eventos.outbox.datos` cuando la exportación completa se pide sin los datos reservados (Ley 25.326,
// arts. 4 y 10; técnico 9.2.6; REQ-PLA-011; T1-480). Cada evento declara en `reservados` las rutas de sus datos que son
// personales o reservadas: en esos lugares sale «[reservado]», y el resto del evento sale igual.
//
// - Son las mismas rutas que `quitarReservados` de @crm/eventos saca de una entrega externa. Acá no se borra la clave:
//   quien recibe la exportación tiene que ver que había un dato y cuál era. Un dato nulo sigue nulo: no había nada.
// - Si las rutas no se pueden leer, si una no está en los datos o si los datos no son un objeto, no se sabe qué
//   reservar: sale «[reservado]» en lugar del objeto entero.
// - No lanza nunca y es sincrónica: `exportarEsquemaCompleto` haría fallar la exportación, y cada reintento del pedido
//   encontraría la misma fila (PR #491).
import type { ReglaDeColumna } from "@crm/db";
import { rutaPresente, rutaReservadaValida } from "@crm/eventos";

/** Lo que sale en el lugar de un dato reservado, como en las exportaciones de los módulos. */
export const MARCA_DE_RESERVADO = "[reservado]";
/** El objeto entero reservado. La columna sigue siendo un JSON: un texto en lugar de un objeto. */
const OBJETO_RESERVADO = JSON.stringify(MARCA_DE_RESERVADO);

const esObjeto = (valor: unknown): valor is Record<string, unknown> =>
  typeof valor === "object" && valor !== null && !Array.isArray(valor);

/**
 * Las rutas del literal de PostgreSQL de `reservados`, o `null` si alguna no es válida. Una ruta válida no tiene comas,
 * llaves ni comillas, así que alcanza con partir por la coma; lo que PostgreSQL escribe entre comillas no es válido.
 */
function rutasDe(literal: string | null | undefined): string[] | null {
  if (!literal?.startsWith("{") || !literal.endsWith("}")) return null;
  const rutas = literal.slice(1, -1).split(",");
  return rutas.every(rutaReservadaValida) ? rutas : null;
}

/**
 * Pone la marca en cada lugar al que llega la ruta, con el mismo recorrido que `quitarReservados`. La ruta está en los
 * datos y es de claves propias (`rutaPresente`): `__proto__.x` no toca prototipos.
 */
function marcar(valor: unknown, tramos: readonly string[]): void {
  if (Array.isArray(valor)) {
    for (const elemento of valor) marcar(elemento, tramos);
    return;
  }
  const [clave, ...resto] = tramos;
  // Si otra ruta ya reservó este lugar, `valor` es la marca y no queda nada adentro.
  if (clave === undefined || !esObjeto(valor)) return;
  if (resto.length) marcar(valor[clave], resto);
  else if (valor[clave] !== null) valor[clave] = MARCA_DE_RESERVADO;
}

/** La regla de `outbox.datos` para `exportarEsquemaCompleto` del esquema `eventos`. */
export const reservarDatosDelEvento: ReglaDeColumna = ({ datos, reservados }) => {
  // Sin nada declarado, el texto de la base tal cual.
  if (reservados === "{}") return datos ?? null;
  try {
    const rutas = rutasDe(reservados);
    const evento: unknown = JSON.parse(datos ?? "null");
    if (!rutas || !esObjeto(evento) || !rutas.every((ruta) => rutaPresente(evento, ruta))) return OBJETO_RESERVADO;
    for (const ruta of rutas) marcar(evento, ruta.split("."));
    return JSON.stringify(evento);
  } catch {
    // El error puede citar el dato: no se guarda ni se escribe.
    return OBJETO_RESERVADO;
  }
};
