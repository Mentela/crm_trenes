// Si hay una versión nueva esperando (T1-68): la escribe el registro del service worker y la lee el aviso.

import { useSyncExternalStore } from "react";

type VersionNueva = { activar: () => void } | null;

let actual: VersionNueva = null;
const oyentes = new Set<() => void>();

function publicar(nueva: VersionNueva) {
  actual = nueva;
  for (const oyente of oyentes) oyente();
}

export function avisarVersionNueva(activar: () => void) {
  publicar({ activar });
}

/** Entre tests. */
export function olvidarVersionNueva() {
  publicar(null);
}

function suscribir(oyente: () => void) {
  oyentes.add(oyente);
  return () => {
    oyentes.delete(oyente);
  };
}

const leer = () => actual;

export function useVersionNueva(): VersionNueva {
  return useSyncExternalStore(suscribir, leer, leer);
}
