// Guardas de ruta del router (TanStack Router, en beforeLoad): sesión obligatoria y adónde ir cuando vence. La guarda
// de escritura (`exigirEscritura`, `AccesoDeSoloLectura`) es de @crm/ui, porque también la aplica el montaje de las
// páginas de los módulos (ADR 0010). Son comodidad de interfaz: la API vuelve a autorizar cada pedido con
// @crm/identidad (ADR 0004).

import type { UsuarioWeb } from "@crm/ui";
import { redirect } from "@tanstack/react-router";
import type { MotivoDeAcceso } from "./sesion.ts";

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
