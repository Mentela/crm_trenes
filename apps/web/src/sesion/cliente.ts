// Cómo la sesión OIDC de la web se conecta al cliente HTTP de @crm/ui (`conectarSesion`, en main.tsx).

import type { UsuarioWeb } from "@crm/ui";
import type { SesionDelCliente } from "@crm/ui/sesion";
import { avisarRolNoHabilitado } from "./rolNoHabilitado.ts";

/** Lo que el cliente HTTP usa de la sesión (la clase Sesion lo cumple). */
export type SesionConectable = {
  tokenDeAcceso: () => string | null;
  renovar: () => Promise<boolean>;
  vencer: () => Promise<void>;
  usuario: () => UsuarioWeb | null;
};

/**
 * El token, su renovación y los dos avisos de la API: el 401 que no se puede renovar da la sesión por vencida (vuelve
 * al acceso); el 403 `rol-reservado-no-habilitado` muestra el aviso de asignación de roles y deja la sesión como está
 * (T1-109, contrato en plataforma/ui/SPEC.md).
 */
export function sesionDelCliente(sesion: SesionConectable): SesionDelCliente {
  return {
    token: () => sesion.tokenDeAcceso(),
    renovar: () => sesion.renovar(),
    alVencer: () => void sesion.vencer(),
    alRolNoHabilitado: () => avisarRolNoHabilitado(sesion.usuario()),
  };
}
