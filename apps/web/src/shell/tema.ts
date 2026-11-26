// Tema de tres estados (T0-35, docs/diseno/layout-panel.md §3): Claro, Oscuro o Sistema. Claro es el de siempre
// (DESIGN.md: el oscuro es un modo nocturno, no el de siempre); Sistema sigue `prefers-color-scheme` y cambia en el
// momento en que cambia el del sistema operativo. La preferencia queda en este navegador; index.html la aplica antes
// del primer pintado para que no parpadee. El tema es uno solo para toda la página: el menú de cuenta y el menú de
// comandos lo leen de acá y se enteran cuando cambia.

import { useSyncExternalStore } from "react";

/** El tema que rige en la página. */
export type Tema = "claro" | "oscuro";

/** Lo que eligió la persona. */
export type PreferenciaDeTema = Tema | "sistema";

export const CLAVE_TEMA = "crm.tema";

export const PREFERENCIAS_DE_TEMA: readonly PreferenciaDeTema[] = ["claro", "oscuro", "sistema"];

const CONSULTA_OSCURO = "(prefers-color-scheme: dark)";

/** La preferencia guardada; cualquier otra cosa (nada, un valor viejo o roto) es el tema claro de siempre. */
export function leerPreferencia(guardada: string | null): PreferenciaDeTema {
  return PREFERENCIAS_DE_TEMA.includes(guardada as PreferenciaDeTema) ? (guardada as PreferenciaDeTema) : "claro";
}

/** El tema que rige para una preferencia: Sistema toma el del sistema operativo. */
export function temaEfectivo(preferencia: PreferenciaDeTema, sistemaOscuro: boolean): Tema {
  if (preferencia === "sistema") return sistemaOscuro ? "oscuro" : "claro";
  return preferencia;
}

// ---------- Estado compartido de la página ----------

function preferenciaGuardada(): PreferenciaDeTema {
  try {
    return leerPreferencia(localStorage.getItem(CLAVE_TEMA));
  } catch {
    // Sin almacenamiento (ventana privada, bloqueado): el de siempre.
    return "claro";
  }
}

type Estado = { preferencia: PreferenciaDeTema; tema: Tema };

let estado: Estado | null = null;
let consulta: MediaQueryList | null | undefined;

/**
 * La consulta del sistema operativo, una sola para toda la página: cada `matchMedia` devuelve un objeto nuevo y el
 * oyente se tiene que sacar del mismo al que se puso. jsdom y navegadores viejos no tienen matchMedia.
 */
function consultaDelSistema(): MediaQueryList | null {
  consulta ??= typeof window.matchMedia === "function" ? window.matchMedia(CONSULTA_OSCURO) : null;
  return consulta;
}
const oyentes = new Set<() => void>();

function calcular(preferencia: PreferenciaDeTema): Estado {
  return { preferencia, tema: temaEfectivo(preferencia, consultaDelSistema()?.matches ?? false) };
}

function aplicar(nuevo: Estado) {
  estado = nuevo;
  if (nuevo.tema === "oscuro") document.documentElement.dataset.tema = "oscuro";
  else delete document.documentElement.dataset.tema;
  for (const oyente of oyentes) oyente();
}

/** El sistema operativo cambió de claro a oscuro (o al revés): solo importa si la preferencia es Sistema. */
function alCambiarElSistema() {
  const actual = leerEstado();
  if (actual.preferencia === "sistema") aplicar(calcular("sistema"));
}

function leerEstado(): Estado {
  estado ??= calcular(preferenciaGuardada());
  return estado;
}

function suscribir(oyente: () => void) {
  if (oyentes.size === 0) consultaDelSistema()?.addEventListener("change", alCambiarElSistema);
  oyentes.add(oyente);
  return () => {
    oyentes.delete(oyente);
    if (oyentes.size === 0) consultaDelSistema()?.removeEventListener("change", alCambiarElSistema);
  };
}

/** Elige el tema (Claro, Oscuro o Sistema), lo aplica y lo recuerda en este navegador. */
export function elegirTema(preferencia: PreferenciaDeTema) {
  try {
    localStorage.setItem(CLAVE_TEMA, preferencia);
  } catch {
    // Sin almacenamiento: el tema vale solo para esta visita.
  }
  aplicar(calcular(preferencia));
}

/** Vuelve a leer la preferencia guardada (los tests limpian el almacenamiento entre casos). */
export function reiniciarTema() {
  estado = null;
  consulta = undefined;
}

export type UsoDelTema = {
  /** Lo que eligió la persona. */
  preferencia: PreferenciaDeTema;
  /** El tema que rige en la página. */
  tema: Tema;
  elegir: (preferencia: PreferenciaDeTema) => void;
};

/** La preferencia, el tema que rige y cómo cambiarlo, compartidos por todos los que lo muestran. */
export function useTema(): UsoDelTema {
  const actual = useSyncExternalStore(suscribir, leerEstado);
  return { preferencia: actual.preferencia, tema: actual.tema, elegir: elegirTema };
}
