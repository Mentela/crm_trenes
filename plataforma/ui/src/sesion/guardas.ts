// Guarda de escritura para las rutas que montan las páginas de los módulos (permiso «escribir» del descriptor).
// La guarda de sesión y las redirecciones al acceso son del router y quedan en apps/web. Es comodidad de interfaz:
// la API vuelve a autorizar cada pedido con @crm/identidad (ADR 0004).

import { puedeEscribir, type UsuarioWeb } from "./usuario.ts";

/** La ruta es de escritura y el usuario no escribe (la CNRT, técnico 10.2): la ruta muestra «solo lectura». */
export class AccesoDeSoloLectura extends Error {
  constructor() {
    super("Acceso de solo lectura");
    this.name = "AccesoDeSoloLectura";
  }
}

export function exigirEscritura(usuario: UsuarioWeb | null): void {
  if (!puedeEscribir(usuario)) throw new AccesoDeSoloLectura();
}
