// Tema claro por defecto y oscuro opcional (DESIGN.md). La elección queda en este navegador; index.html la
// aplica antes del primer pintado para que no parpadee. El tema es uno solo para toda la página: los conmutadores
// (barra de escritorio, panel del teléfono, banda del acceso) lo leen de acá y se enteran cuando cambia.

import { useSyncExternalStore } from "react";

export type Tema = "claro" | "oscuro";

export const CLAVE_TEMA = "crm.tema";

function aplicarTema(tema: Tema) {
  if (tema === "oscuro") document.documentElement.dataset.tema = "oscuro";
  else delete document.documentElement.dataset.tema;
  try {
    localStorage.setItem(CLAVE_TEMA, tema);
  } catch {
    // Sin almacenamiento (ventana privada, bloqueado): el tema vale solo para esta visita.
  }
}

const oyentes = new Set<() => void>();

/** El tema que rige: el que está aplicado en el documento (index.html lo pone antes del primer pintado). */
const temaActual = (): Tema => (document.documentElement.dataset.tema === "oscuro" ? "oscuro" : "claro");

function suscribir(oyente: () => void) {
  oyentes.add(oyente);
  return () => oyentes.delete(oyente);
}

export function cambiarTema(tema: Tema) {
  aplicarTema(tema);
  for (const oyente of oyentes) oyente();
}

/** El tema actual y cómo cambiarlo, compartido por todos los conmutadores de la página. */
export function useTema(): [Tema, (tema: Tema) => void] {
  return [useSyncExternalStore(suscribir, temaActual), cambiarTema];
}
