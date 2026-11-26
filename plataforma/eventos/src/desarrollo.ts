// Opciones de desarrollo y pruebas (http, red privada): sirven para el receptor local de los tests y de
// `pnpm dev`. En producción no se pueden activar: si alguien las pasa, por código o desde una variable de
// configuración, falla fuerte en vez de abrir la puerta.

export function opcionDeDesarrollo(nombre: string, valor: boolean | undefined): boolean {
  if (!valor) return false;
  if (process.env.NODE_ENV === "production") {
    throw new Error(`${nombre} es solo para desarrollo y pruebas: en producción no se puede activar`);
  }
  return true;
}
