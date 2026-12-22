// Datos de personas que no pueden ser de nadie (Ley 25.326, arts. 2 y 4) y el sorteo con semilla. Lo inventado se
// reconoce a simple vista: ninguna lista sale de docs/fuentes.

/** Al principio de todo texto libre y de todo PDF. */
export const PREFIJO = "DATO DE PRUEBA";

export const texto = (contenido: string) => `${PREFIJO}: ${contenido}`;

/** Nombres inventados para este paquete: el apellido dice que la persona no existe. */
export const NOMBRES = [
  "Ámbar Ficticia",
  "Bruno Inventado",
  "Celia Imaginaria",
  "Dardo Simulado",
  "Elvira Inexistente",
  "Fausto Supuesto",
  "Greta Hipotética",
  "Horacio Irreal",
  "Irma Ilusoria",
  "Jacinto Apócrifo",
  "Kuki Novelesca",
  "Lautaro Aparente",
] as const;

/** DNI de 99.000.000 a 99.000.999: el Registro Nacional de las Personas no asigna números de 99 millones. */
export const documento = (n: number) => `DNI 99.000.${String(n % 1000).padStart(3, "0")}`;

/** Característica 000: ninguna de la numeración nacional empieza con cero. */
export const telefono = (n: number) => `(000) 000-${String(n % 10_000).padStart(4, "0")}`;

export const legajo = (n: number) => `PRUEBA-L${String(n).padStart(4, "0")}`;

export const patente = (n: number) => `PRUEBA-${String(n).padStart(3, "0")}`;

/** Dominio reservado para ejemplos (RFC 2606): no recibe correo. */
export const correo = (casilla: string) => `${casilla}@example.org`;

export type Sorteo = {
  /** Entero entre los dos, inclusive. */
  entero(desde: number, hasta: number): number;
  uno<T>(opciones: readonly T[]): T;
};

/** Sorteo reproducible: la misma semilla da la misma serie (FNV-1a para sembrar y mulberry32 para la serie). */
export function crearSorteo(semilla: string): Sorteo {
  let estado = 0x811c9dc5;
  for (const letra of semilla) estado = Math.imul(estado ^ (letra.codePointAt(0) ?? 0), 0x01000193);
  const siguiente = () => {
    estado = (estado + 0x6d2b79f5) | 0;
    let t = Math.imul(estado ^ (estado >>> 15), 1 | estado);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 2 ** 32;
  };
  const entero = (desde: number, hasta: number) => desde + Math.floor(siguiente() * (hasta - desde + 1));
  return { entero, uno: <T>(opciones: readonly T[]) => opciones[entero(0, opciones.length - 1)] as T };
}
