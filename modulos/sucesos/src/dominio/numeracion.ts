// Número visible del suceso: el que usan el boletín de novedades y el parte diario para citarlo. Correlativo por
// empresa, línea y año del suceso; lo asigna el alta (T1-22).

/** `BEL-2027-`: lo que comparten los números de una línea en un año. */
export function prefijoDeNumero(linea: string, anio: number): string {
  return `${linea
    .replace(/[^a-z0-9]/g, "")
    .slice(0, 3)
    .toUpperCase()}-${anio}-`;
}

/** `BEL-2027-0001`: prefijo de la línea, año del suceso y correlativo de al menos cuatro cifras. */
export function numeroDeSuceso(n: { linea: string; anio: number; correlativo: number }): string {
  if (!Number.isInteger(n.anio) || n.anio < 1 || !Number.isInteger(n.correlativo) || n.correlativo < 1) {
    throw new RangeError("El año y el correlativo del número son enteros positivos");
  }
  return `${prefijoDeNumero(n.linea, n.anio)}${String(n.correlativo).padStart(4, "0")}`;
}
