// Barra lateral colapsable y atajos del marco (docs/diseno/layout-panel.md). El estado de la barra queda en este
// navegador, como el tema; las preferencias en el servidor serán otra tarea.

export const CLAVE_LATERAL = "crm.lateral";

export function lateralColapsadaGuardada(): boolean {
  try {
    return localStorage.getItem(CLAVE_LATERAL) === "colapsada";
  } catch {
    return false;
  }
}

export function guardarLateral(colapsada: boolean) {
  try {
    if (colapsada) localStorage.setItem(CLAVE_LATERAL, "colapsada");
    else localStorage.removeItem(CLAVE_LATERAL);
  } catch {
    // Sin almacenamiento (ventana privada, bloqueado): la barra vale solo para esta visita.
  }
}

type Tecla = Pick<KeyboardEvent, "key" | "ctrlKey" | "metaKey" | "altKey" | "shiftKey" | "repeat">;

/** ⌘B en Mac, Ctrl+B en el resto. Dejar la tecla apretada no alterna la barra una y otra vez. */
export function esAtajoDeLateral(e: Tecla): boolean {
  return (e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey && !e.repeat && e.key.toLowerCase() === "b";
}

/**
 * ⌘K en Mac, Ctrl+K en el resto: el menú de comandos abre desde cualquier lado, también con el foco en un campo. Si el
 * campo ya usa ⌘K para lo suyo y lo atendió (preventDefault), el menú no se mete.
 */
export function esAtajoDeComandos(e: Tecla & Pick<KeyboardEvent, "defaultPrevented">): boolean {
  if (e.defaultPrevented) return false;
  return (e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey && !e.repeat && e.key.toLowerCase() === "k";
}

const EDITABLE = 'input, textarea, select, [contenteditable]:not([contenteditable="false"])';

/** «?» abre la hoja de atajos, salvo que se esté escribiendo: ningún atajo de una letra pisa un campo. */
export function esAtajoDeAyuda(e: Tecla, objetivo: EventTarget | null): boolean {
  if (e.key !== "?" || e.ctrlKey || e.metaKey || e.altKey) return false;
  return !(objetivo instanceof Element && objetivo.closest(EDITABLE));
}

/** La tecla de comando que se muestra en los atajos: ⌘ en Mac y en iOS, Ctrl en el resto. */
export function teclaDeComando(plataforma: string): "⌘" | "Ctrl" {
  return /Mac|iPhone|iPad|iPod/.test(plataforma) ? "⌘" : "Ctrl";
}
