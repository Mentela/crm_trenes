/**
 * PostgreSQL cita los primeros caracteres de cada columna de la fila que rechaza (`detail`, y el texto cerca de la falla en
 * `where`), y ese error va entero al log. Con una fila que lleva el valor al azar de la huella del acta, el error sale sin
 * los dos (T1-611; Ley 25.326, arts. 4 y 9): quedan el mensaje, el código, la tabla y la restricción.
 */
export async function sinCitarLaFila<T>(trabajo: Promise<T>): Promise<T> {
  try {
    return await trabajo;
  } catch (error) {
    if (error instanceof Error && "code" in error) Object.assign(error, { detail: undefined, where: undefined });
    throw error;
  }
}
