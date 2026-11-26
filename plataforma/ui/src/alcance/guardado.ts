// El último alcance elegido, por usuario y en este navegador, como la barra colapsada y el tema
// (docs/diseno/layout-panel.md, «Persistencia»). Las preferencias en el servidor serán otra tarea.

import type { AlcanceElegido } from "./alcance.ts";

export const CLAVE_ALCANCE = "crm.alcance";

/** Una clave por usuario: otra cuenta en el mismo navegador no hereda la elección. */
export const claveDeAlcance = (usuarioId: string) => `${CLAVE_ALCANCE}.${usuarioId}`;

/** Lo guardado tal cual (sin validar: lo valida `opcionVigente` contra lo que el usuario puede elegir hoy). */
export function alcanceGuardado(usuarioId: string): unknown {
  try {
    const guardado = localStorage.getItem(claveDeAlcance(usuarioId));
    return guardado ? JSON.parse(guardado) : null;
  } catch {
    return null;
  }
}

export function guardarAlcance(usuarioId: string, { linea, ramal }: AlcanceElegido) {
  try {
    localStorage.setItem(claveDeAlcance(usuarioId), JSON.stringify({ linea, ramal }));
  } catch {
    // Sin almacenamiento (ventana privada, bloqueado): el alcance vale solo para esta visita.
  }
}
