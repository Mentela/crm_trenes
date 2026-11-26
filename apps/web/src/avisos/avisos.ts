// Avisos flotantes (toasts, T0-35, docs/diseno/layout-panel.md §3): la API única para que cualquier pantalla le
// cuente algo a quien opera sin interrumpirlo. Se llama `avisar({ titulo })` desde donde sea (un componente, un
// manejador, una mutación de TanStack Query); la pila de `<Avisos />`, montada una sola vez en la raíz de las rutas,
// los muestra abajo a la derecha y los anuncia con `aria-live="polite"`. Viven en el navegador mientras la página
// esté abierta: no son constancia de nada (la constancia es la auditoría).

import { useSyncExternalStore } from "react";

export type TonoDeAviso = "exito" | "info" | "atencion" | "error";

export type NuevoAviso = {
  /** Qué pasó, en una frase: «Guardamos el suceso SUC-2027-0012». */
  titulo: string;
  /** Lo que sigue o cómo resolverlo, si hace falta. */
  detalle?: string;
  /** Info por defecto. El de error no se va solo: lo cierra quien lo leyó. */
  tono?: TonoDeAviso;
  /** Cuánto queda a la vista, en milisegundos (los de error lo ignoran). */
  duracion?: number;
};

export type Aviso = {
  id: string;
  titulo: string;
  detalle: string | null;
  tono: TonoDeAviso;
  /** `null`: no se va solo. */
  duracion: number | null;
};

/** Lo que queda a la vista un aviso que no es de error: tiempo de leer dos renglones sin apuro (WCAG 2.2.1). */
export const DURACION_DE_AVISO = 6000;

/** Más avisos que estos se vuelven ruido: el más viejo que no sea de error deja lugar al nuevo. */
export const MAXIMO_DE_AVISOS = 4;

let avisos: readonly Aviso[] = [];
let siguiente = 0;
const oyentes = new Set<() => void>();

function publicar(nuevos: readonly Aviso[]) {
  avisos = nuevos;
  for (const oyente of oyentes) oyente();
}

/** El que sale cuando la pila está llena: el más viejo que no sea de error; si todos lo son, el más viejo. */
function sobrante(pila: readonly Aviso[]): Aviso | undefined {
  return pila.find((a) => a.tono !== "error") ?? pila[0];
}

/** Muestra un aviso y devuelve su id (para cerrarlo antes, si hace falta). */
export function avisar({ titulo, detalle, tono = "info", duracion = DURACION_DE_AVISO }: NuevoAviso): string {
  siguiente++;
  const aviso: Aviso = {
    id: `aviso-${siguiente}`,
    titulo,
    detalle: detalle ?? null,
    tono,
    duracion: tono === "error" ? null : duracion,
  };
  let pila = avisos;
  while (pila.length >= MAXIMO_DE_AVISOS) {
    const sale = sobrante(pila);
    pila = pila.filter((a) => a !== sale);
  }
  publicar([...pila, aviso]);
  return aviso.id;
}

export function cerrarAviso(id: string) {
  if (avisos.some((a) => a.id === id)) publicar(avisos.filter((a) => a.id !== id));
}

/** Cierra todos (al salir de la sesión, y entre tests). */
export function limpiarAvisos() {
  if (avisos.length > 0) publicar([]);
}

function suscribir(oyente: () => void) {
  oyentes.add(oyente);
  return () => {
    oyentes.delete(oyente);
  };
}

/** Los avisos a la vista, del más viejo al más nuevo. */
export function useAvisos(): readonly Aviso[] {
  return useSyncExternalStore(suscribir, () => avisos);
}
