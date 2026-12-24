// Datos de personas que no pueden ser de nadie (Ley 25.326, arts. 2 y 4) y el sorteo con semilla. Lo inventado se
// reconoce a simple vista: ninguna lista sale de docs/fuentes.

/** Al principio de todo texto libre y de todo PDF. */
export const PREFIJO = "DATO DE PRUEBA";

export const texto = (contenido: string) => `${PREFIJO}: ${contenido}`;

/** Un texto con la clave que identifica a su registro: así la carga lo reconoce si se repite. */
export const textoConClave = (clave: string, contenido: string) => `${PREFIJO} [${clave}]: ${contenido}`;

/** La clave de un texto de `textoConClave`, o `null` si lo escribió una persona. */
export function claveDelTexto(valor: string | null | undefined): string | null {
  const [, prefijo, clave] = /^(.+?) \[([^\]]+)\]: /.exec(valor ?? "") ?? [];
  return prefijo === PREFIJO ? (clave ?? null) : null;
}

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

const PESOS_DEL_CUIL = [5, 4, 3, 2, 7, 6, 5, 4, 3, 2];

/** Si los once dígitos cumplen el dígito verificador (módulo 11): un resto de 10 no tiene dígito posible. */
export function esCuilValido(cuil: string): boolean {
  const digitos = cuil.replace(/\D/g, "");
  if (digitos.length !== 11) return false;
  const suma = PESOS_DEL_CUIL.reduce((total, peso, i) => total + peso * Number(digitos[i]), 0);
  return (11 - (suma % 11)) % 11 === Number(digitos[10]);
}

/**
 * CUIL con el dígito verificador mal a propósito: por construcción no es el de nadie. No se usa un DNI, que no tiene
 * dígito verificador: de ningún número se puede asegurar que no sea, o no vaya a ser, el de una persona. El número del
 * medio va de 0 a 999, para que tampoco parezca un DNI.
 */
export function documento(n: number): string {
  const cuerpo = `20-${String(n % 1000).padStart(8, "0")}`;
  const digito = [0, 1].find((d) => !esCuilValido(`${cuerpo}-${d}`));
  return `CUIL ${cuerpo}-${digito} (FICTICIO)`;
}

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
