// Qué no sale de los textos libres de un módulo cuando la exportación completa se pide sin los datos reservados (Ley
// 25.326, arts. 4 y 10; técnico 9.2.6; REQ-PLA-011; T1-469). El módulo dice qué campos son, en listas por tabla, y acá se
// traducen a lo que recibe `exportarEsquemaCompleto`: el worker no copia ninguna lista.
//
// - Un campo que es una columna entera (`motivo`, o la huella de un texto) no sale: el manifiesto la lista en
//   `excluidos.columnas`.
// - Un campo que es una parte de un jsonb (`magnitud.detalle`, `causas[]`, `acciones[].evidencia.referencia`) sale como
//   «[reservado]» y el resto del objeto, igual: el manifiesto lista la columna en `columnasTratadas`. Un dato nulo sigue
//   nulo, porque no había nada, y una clave que no está no se agrega.
// - Si el objeto no tiene la forma de la ruta, o la ruta no se entiende, se reserva de más y nunca de menos. La regla es
//   sincrónica y no lanza: si lanzara, el pedido fallaría en cada intento por la misma fila (PR #491).
import type { ReglaDeColumna } from "@crm/db";
import { MARCA_DE_RESERVADO } from "./reservadosDeLosEventos.ts";

type Columna = `${string}.${string}`;

/** Los campos reservados de cada tabla: una columna o una ruta desde ella, como en `TEXTOS_LIBRES` de sucesos. */
export type CamposPorTabla = Readonly<Record<string, readonly string[]>>;

/** Lo que `exportarEsquemaCompleto` recibe de un esquema en `reservados.columnas` y en `reglas`. */
export type ReservadosDelEsquema = {
  columnas: readonly Columna[];
  reglas: Readonly<Record<Columna, ReglaDeColumna>>;
};

/** Los pasos de lo que sigue a la columna: una clave, o `[]` por «cada elemento». Vacío si no se entiende. */
const pasosDe = (ruta: string): string[] =>
  /^(\[\]|\.[a-z0-9_]+)*$/i.test(ruta) ? (ruta.match(/\[\]|[a-z0-9_]+/gi) ?? []) : [];

/** `valor` con la marca en cada lugar al que llega la ruta, o entero reservado si no tiene su forma. */
function marcar(valor: unknown, pasos: readonly string[]): unknown {
  if (valor === null) return null;
  const [paso, ...resto] = pasos;
  if (paso === undefined) return MARCA_DE_RESERVADO;
  if (paso === "[]") {
    return Array.isArray(valor) ? valor.map((elemento) => marcar(elemento, resto)) : MARCA_DE_RESERVADO;
  }
  // Otra ruta ya lo reservó, o no es el objeto que la ruta espera.
  if (typeof valor !== "object" || Array.isArray(valor)) return MARCA_DE_RESERVADO;
  return Object.fromEntries(Object.entries(valor).map(([clave, v]) => [clave, clave === paso ? marcar(v, resto) : v]));
}

const reglaDe =
  (columna: string, rutas: readonly (readonly string[])[]): ReglaDeColumna =>
  (fila) => {
    const texto = fila[columna];
    if (texto === null || texto === undefined) return null;
    try {
      return JSON.stringify(rutas.reduce<unknown>(marcar, JSON.parse(texto)));
    } catch {
      // El error puede citar el texto: no se guarda ni se escribe.
      return JSON.stringify(MARCA_DE_RESERVADO);
    }
  };

/** Junta las listas de un módulo. Si un campo pide la columna entera, no sale aunque otro pida solo una parte. */
export function reservarCampos(...listas: readonly CamposPorTabla[]): ReservadosDelEsquema {
  const rutas = new Map<Columna, string[][]>();
  for (const lista of listas) {
    for (const [tabla, campos] of Object.entries(lista)) {
      for (const campo of campos) {
        const nombre = campo.split(/[.[]/, 1)[0] ?? "";
        const columna: Columna = `${tabla}.${nombre}`;
        rutas.set(columna, [...(rutas.get(columna) ?? []), pasosDe(campo.slice(nombre.length))]);
      }
    }
  }
  const entera = (pasos: readonly string[][]) => pasos.some((p) => p.length === 0);
  return {
    columnas: [...rutas].filter(([, pasos]) => entera(pasos)).map(([columna]) => columna),
    reglas: Object.fromEntries(
      [...rutas]
        .filter(([, pasos]) => !entera(pasos))
        .map(([columna, pasos]) => [columna, reglaDe(columna.slice(columna.indexOf(".") + 1), pasos)]),
    ),
  };
}

/**
 * La regla de `exportacion.pedidos.manifiesto`: el de un pedido hecho con los datos reservados lleva la huella de cada
 * archivo con ellos adentro. Quien recibe después una exportación sin ellos tendría casi todas esas filas y podría probar
 * valores hasta dar con la huella. El de un pedido sin reservados sale igual.
 */
export const reservarManifiestoConReservados: ReglaDeColumna = ({ manifiesto, incluye_reservados }) =>
  manifiesto === null || manifiesto === undefined || incluye_reservados === "false"
    ? (manifiesto ?? null)
    : JSON.stringify(MARCA_DE_RESERVADO);
