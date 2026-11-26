// Los últimos destinos del menú de comandos, por usuario y en este navegador, como el alcance y la barra colapsada
// (docs/diseno/layout-panel.md, «Persistencia»). Las preferencias en el servidor serán otra tarea.

import { MAXIMO_DE_RECIENTES } from "./comandos.ts";

export const CLAVE_RECIENTES = "crm.recientes";

export const claveDeRecientes = (usuarioId: string) => `${CLAVE_RECIENTES}.${usuarioId}`;

/** Solo rutas internas («/…»): lo guardado se puede haber tocado a mano. */
const esRuta = (valor: unknown): valor is string =>
  typeof valor === "string" && valor.startsWith("/") && !valor.startsWith("//");

export function recientesGuardados(usuarioId: string): string[] {
  try {
    const guardado: unknown = JSON.parse(localStorage.getItem(claveDeRecientes(usuarioId)) ?? "[]");
    return Array.isArray(guardado) ? guardado.filter(esRuta).slice(0, MAXIMO_DE_RECIENTES) : [];
  } catch {
    return [];
  }
}

export function guardarRecientes(usuarioId: string, recientes: readonly string[]) {
  try {
    localStorage.setItem(claveDeRecientes(usuarioId), JSON.stringify(recientes));
  } catch {
    // Sin almacenamiento (ventana privada, bloqueado): los recientes valen solo para esta visita.
  }
}
