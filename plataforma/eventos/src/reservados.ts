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

function presente(valor: unknown, tramos: string[]): boolean {
  if (Array.isArray(valor)) return valor.every((elemento) => presente(elemento, tramos));
  if (!esObjeto(valor)) return false;
  const [clave, ...resto] = tramos as [string, ...string[]];
  if (!Object.hasOwn(valor, clave)) return false;
  return !resto.length || presente(valor[clave], resto);
}

/**
 * ¿La ruta apunta a una clave que está en `datos`? Una errata (`victima.dnii`) no sacaría nada y el dato
 * saldría en la entrega externa, así que `publicar()` la rechaza. Si un tramo es una lista, la clave tiene que
 * estar en cada elemento; una lista vacía no tiene nada que sacar.
 */
export const rutaPresente = (datos: Record<string, unknown>, ruta: string) => presente(datos, ruta.split("."));

/** Copia de `datos` sin las rutas reservadas. No modifica el original. */
export function quitarReservados<D extends Record<string, unknown>>(datos: D, rutas: readonly string[]): Partial<D> {
  const copia = structuredClone(datos);
  for (const ruta of rutas) quitar(copia, ruta.split("."));
  return copia;
}
