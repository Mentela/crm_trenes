// Cerrar la sesión a propósito con envíos sin conexión pendientes (T1-68, cola de T1-57): `prepararCierreDeSesion` de
// @crm/ui pregunta con la cantidad y descarta si confirma. Una sesión que vence sola no pasa por acá: lo capturado
// queda retenido para cuando vuelva a entrar quien lo cargó.

import { type ColaSinConexion, prepararCierreDeSesion, type UsuarioWeb } from "@crm/ui";
import { colaDeLaWeb } from "./cola.ts";

export function preguntaDeCierre(pendientes: number): string {
  const cuantos =
    pendientes === 1
      ? "Hay 1 envío guardado sin conexión que todavía no llegó al servidor."
      : `Hay ${pendientes} envíos guardados sin conexión que todavía no llegaron al servidor.`;
  return `${cuantos} Si cerrás la sesión, se descarta. ¿Cerrar igual?`;
}

export async function puedeCerrarSesion(
  usuario: UsuarioWeb | null,
  {
    cola = colaDeLaWeb,
    confirmar = (pregunta: string) => window.confirm(pregunta),
  }: { cola?: ColaSinConexion; confirmar?: (pregunta: string) => boolean } = {},
): Promise<boolean> {
  try {
    return await prepararCierreDeSesion(cola, usuario, (n) => confirmar(preguntaDeCierre(n)));
  } catch {
    // Sin IndexedDB no hay pendientes que mostrar ni que perder: no se deja a nadie sin poder salir.
    return true;
  }
}
