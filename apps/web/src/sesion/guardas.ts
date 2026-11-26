// Guardas de ruta (TanStack Router, en beforeLoad): sesión obligatoria y rutas de escritura por rol.
// Son comodidad de interfaz: la API vuelve a autorizar cada pedido con @crm/identidad (ADR 0004).

import { redirect } from "@tanstack/react-router";
import type { MotivoDeAcceso } from "./sesion.ts";
import { puedeEscribir, type UsuarioWeb } from "./usuario.ts";

type SesionDeGuarda = { usuario: () => UsuarioWeb | null; tomarMotivo: () => MotivoDeAcceso | undefined };

/** Sin sesión, a la pantalla de acceso con la ruta pedida para volver después de ingresar. */
export function exigirSesion(sesion: SesionDeGuarda, ubicacion: { href: string }): void {
  if (sesion.usuario()) return;
  const motivo = sesion.tomarMotivo();
  throw redirect({ to: "/acceso", search: { volver: ubicacion.href, ...(motivo ? { motivo } : {}) } });
}

/** Adónde va la web cuando la sesión vence mientras alguien está en `href`: al acceso, sin perder la ruta. */
export function accesoPorVencimiento(href: string) {
  return { to: "/acceso", search: { motivo: "vencida", volver: href } } as const;
}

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
