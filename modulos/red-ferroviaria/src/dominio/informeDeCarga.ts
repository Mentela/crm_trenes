// Informe de la carga de los listados del pliego (REQ-RED-004). Lo arma la importación de los listados de ramales y lo
// reutilizan las importaciones siguientes del módulo (atributos, estaciones, PaN, OdA). `provincia-distinta` (T1-10,
// REQ-RED-020): el PaN u OdA cuya provincia en el anexo no es la de la jurisdicción del km; se carga observado.
// `eje-de-estacion` (T1-12, REQ-RED-017): la fila de «eje de estación» del listado de OdA de Urquiza, que es una
// referencia y no se carga como OdA. `nombre-anterior` (T1-379, REQ-RED-012): la fila del anexo 2 cargada en una estación
// que se llamaba así antes de corregirse; se carga observada, porque puede ser de otra que todavía no está en la red.
// `fila-corregida` y `fila-sin-tramo` (T1-497): la fila del listado de ramales que alguien corrigió, que vale como quedó, y
// la que está cargada pero no tiene tramo en la concesión, porque se dio de baja o porque nadie pidió que entre.
// `dado-de-baja` (T1-514): la fila de una estación, un paso, una obra o un segmento de capa que alguien dio de baja por mal
// cargado: repetir la importación no lo trae de vuelta. También observa la fila de un paso o de una obra que se carga en el
// km de uno dado de baja: puede ser el mismo error, que vuelve por otra fila.
//
// Contrato 5.2.7: la información de los bienes que entrega el Concedente es «completa, verificable y utilizable», sin
// garantía de exactitud; hallazgos 09, 10, 12 y 13: los anexos tienen filas sin ramal, de longitud cero, con celdas
// vacías o desalineadas, números repetidos y totales que no cierran. La carga nunca corrige en silencio: cada fila
// rechazada u observada queda en el informe con el archivo, la página, la fila, el motivo y el texto original.

/**
 * Por qué una fila se rechaza (no se carga) o se observa (se carga, con la observación a la vista). Los seis primeros
 * son los que nombra REQ-RED-004; los demás, los que aparecen al leer los listados.
 */
export const MOTIVOS_DE_CARGA = [
  "sin-ramal",
  "longitud-cero",
  "progresiva-invalida",
  "duplicado",
  "superposicion",
  "celda-vacia",
  "fila-desalineada",
  "ubicacion-invalida",
  "fila-repetida",
  "numero-invalido",
  "situacion-invalida",
  "cruza-limite",
  "ramal-de-otra-linea",
  "fila-ya-cargada-con-otros-datos",
  "longitud-distinta",
  "km-via-distinto",
  "fuera-de-la-concesion",
  "total-desconocido",
  "ramal-desconocido",
  "valor-no-reconocido",
  "sin-dato",
  "coordenada-invalida",
  "punto-desconocido",
  "provincia-distinta",
  "eje-de-estacion",
  "nombre-anterior",
  "fila-corregida",
  "fila-sin-tramo",
  "dado-de-baja",
] as const;
export type MotivoDeCarga = (typeof MOTIVOS_DE_CARGA)[number];

/** Dónde está la fila en el archivo: la línea del archivo siempre; la página y la fila del listado si se leyeron. */
export type UbicacionEnElArchivo = {
  lineaDelArchivo: number;
  pagina: number | null;
  fila: number | null;
  /** El texto de la fila tal como vino, sin tocar. */
  texto: string;
};

/** Una fila rechazada (no se carga) u observada (se carga y la observación queda a la vista). */
export type EntradaDelInforme = UbicacionEnElArchivo & {
  archivo: string;
  estado: "rechazada" | "observada";
  motivo: MotivoDeCarga;
  /** El porqué en palabras, con las cifras cuando las hay (las dos longitudes, el km del límite). */
  detalle: string;
};

/** Entrada que todavía no sabe de qué archivo viene (la arma quien lee la planilla). */
export type EntradaSinArchivo = Omit<EntradaDelInforme, "archivo">;

const entrada = (
  { lineaDelArchivo, pagina, fila, texto }: UbicacionEnElArchivo,
  estado: EntradaSinArchivo["estado"],
  motivo: MotivoDeCarga,
  detalle: string,
): EntradaSinArchivo => ({ lineaDelArchivo, pagina, fila, texto, estado, motivo, detalle });

export const rechazo = (ubicacion: UbicacionEnElArchivo, motivo: MotivoDeCarga, detalle: string) =>
  entrada(ubicacion, "rechazada", motivo, detalle);

export const observacion = (ubicacion: UbicacionEnElArchivo, motivo: MotivoDeCarga, detalle: string) =>
  entrada(ubicacion, "observada", motivo, detalle);

/**
 * Orden estable del informe: por línea del archivo y, dentro de una fila, por el orden de los motivos. Así importar
 * dos veces el mismo archivo da el mismo informe, entrada por entrada.
 */
export function ordenarEntradas<E extends EntradaSinArchivo>(entradas: readonly E[]): E[] {
  return [...entradas].sort(
    (a, b) =>
      a.lineaDelArchivo - b.lineaDelArchivo || MOTIVOS_DE_CARGA.indexOf(a.motivo) - MOTIVOS_DE_CARGA.indexOf(b.motivo),
  );
}
