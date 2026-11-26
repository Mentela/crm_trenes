// Datos reservados (Ley 25.326; docs/arquitectura.md, «Seguridad y datos»): un evento marca qué rutas de sus
// datos son personales o reservadas, y ninguna entrega externa las lleva. Funciones puras.

const RUTA = /^[A-Za-z0-9_-]+(\.[A-Za-z0-9_-]+)*$/;

export const rutaReservadaValida = (ruta: string) => RUTA.test(ruta);

const esObjeto = (valor: unknown): valor is Record<string, unknown> =>
  typeof valor === "object" && valor !== null && !Array.isArray(valor);

function quitar(valor: unknown, tramos: string[]): void {
  if (Array.isArray(valor)) {
    for (const elemento of valor) quitar(elemento, tramos);
    return;
  }
  if (!esObjeto(valor)) return;
  const [clave, ...resto] = tramos as [string, ...string[]];
  // Solo claves propias: una ruta como `__proto__.x` no puede recorrer ni tocar prototipos.
  if (!Object.hasOwn(valor, clave)) return;
  if (!resto.length) delete valor[clave];
  else quitar(valor[clave], resto);
}

/** Copia de `datos` sin las rutas reservadas. No modifica el original. */
export function quitarReservados<D extends Record<string, unknown>>(datos: D, rutas: readonly string[]): Partial<D> {
  const copia = structuredClone(datos);
  for (const ruta of rutas) quitar(copia, ruta.split("."));
  return copia;
}
