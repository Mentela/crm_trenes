// Tema claro por defecto y oscuro opcional (DESIGN.md). La elección queda en este navegador; index.html la
// aplica antes del primer pintado para que no parpadee.

export type Tema = "claro" | "oscuro";

export const CLAVE_TEMA = "crm.tema";

export function temaGuardado(): Tema {
  try {
    return localStorage.getItem(CLAVE_TEMA) === "oscuro" ? "oscuro" : "claro";
  } catch {
    return "claro";
  }
}

export function aplicarTema(tema: Tema) {
  if (tema === "oscuro") document.documentElement.dataset.tema = "oscuro";
  else delete document.documentElement.dataset.tema;
  try {
    localStorage.setItem(CLAVE_TEMA, tema);
  } catch {
    // Sin almacenamiento (ventana privada, bloqueado): el tema vale solo para esta visita.
  }
}
