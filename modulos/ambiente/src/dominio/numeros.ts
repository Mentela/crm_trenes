// Los números que entran en una columna `numeric` (T1-683; contrato 19.4.1; REQ-PLA-003). PostgreSQL redondea en silencio
// los decimales de más y falla si no entra la parte entera o si un `check (… > 0)` ve el número ya redondeado a cero. Un
// 500 detiene la cola del teléfono, así que lo que no entra se rechaza acá y se dice por qué. Es la única definición: la
// usan la pantalla y la API, y `src/db/numeros.test.ts` la compara con las columnas de la base.
//
// Las cifras se cuentan en el texto y no con cuentas: `1.005 * 100` da 100,49999999999999. `String(n)` es el texto más corto
// que identifica al número y es lo mismo que se manda a la base, así que lo que se cuenta es lo que llega a la columna.

export type ReglaDeNumero = {
  /** `numeric(precision, escala)`. */
  precision: number;
  escala: number;
  mayorQueCero: boolean;
  /** Lo que se dice si falta, no es un número o es menor que el mínimo. */
  falta: string;
  /** Lo que se dice si lleva más decimales que los que entran. */
  decimalesDeMas: string;
  /** Lo que se dice si es demasiado grande. */
  demasiadoGrande: string;
};

const KM_VALIDO = "Km mayor o igual a cero, con hasta tres decimales";
/** Kilómetro de un ramal, con resolución de 1 m, como lo guarda `plataforma/red`. */
export const KM: ReglaDeNumero = {
  precision: 9,
  escala: 3,
  mayorQueCero: false,
  falta: KM_VALIDO,
  decimalesDeMas: KM_VALIDO,
  demasiadoGrande: "El km más grande que se puede cargar es 999.999,999",
};

const LIMITES_DE_LA_EXTENSION = "Con dos decimales como máximo, como 12,35, y hasta 9.999.999.999,99 metros";
/** Extensión estimada de un pasivo de la línea de base, en metros (REQ-AMB-002). */
export const EXTENSION_ESTIMADA: ReglaDeNumero = {
  precision: 12,
  escala: 2,
  mayorQueCero: true,
  falta: "Extensión estimada en metros, mayor que cero",
  decimalesDeMas: LIMITES_DE_LA_EXTENSION,
  demasiadoGrande: LIMITES_DE_LA_EXTENSION,
};

const CANTIDAD_VALIDA = "Cantidad mayor que 0, con hasta tres decimales";
/** Cantidad de un retiro de residuos, en su unidad (REQ-AMB-011). */
export const CANTIDAD_DE_RESIDUO: ReglaDeNumero = {
  precision: 14,
  escala: 3,
  mayorQueCero: true,
  falta: CANTIDAD_VALIDA,
  decimalesDeMas: CANTIDAD_VALIDA,
  demasiadoGrande: "La cantidad más grande que se puede cargar es 99.999.999.999,999",
};

/**
 * Qué está mal en un número para su columna, o `null` si entra tal cual. Acepta también el texto que escribió la persona,
 * con punto decimal: ahí un cero al final cuenta como decimal, para que «1.500» no pase por 1,5.
 */
export function faltaDeNumero(valor: number | string, regla: ReglaDeNumero): string | null {
  const texto = String(valor);
  // `String` pasa a la forma `1e-7` por debajo de 0,000001: ninguna columna guarda tantos decimales.
  if (typeof valor === "number" && valor > 0 && valor < 1e-6) return regla.decimalesDeMas;
  if (typeof valor === "number" && Number.isFinite(valor) && valor >= 1e21) return regla.demasiadoGrande;
  const partes = /^(\d*)(?:\.(\d*))?$/.exec(texto);
  const enteros = (partes?.[1] ?? "").replace(/^0+(?=\d)/, "");
  const decimales = partes?.[2] ?? "";
  if (enteros + decimales === "") return regla.falta;
  if (regla.mayorQueCero && !/[1-9]/.test(enteros + decimales)) return regla.falta;
  if (enteros.length > regla.precision - regla.escala) return regla.demasiadoGrande;
  return decimales.length > regla.escala ? regla.decimalesDeMas : null;
}
