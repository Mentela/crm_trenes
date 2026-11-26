// Previsualización en HTML del mismo Documento que va al PDF: la web muestra el informe antes de emitirlo sin
// generar el PDF. Solo estructura con clases; el estilo lo pone la pantalla que lo muestra. Todo texto se escapa.
import type { Bloque, Documento } from "./documento.ts";

const ESCAPES: Record<string, string> = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };

const escapar = (texto: string) => texto.replace(/[&<>"']/g, (c) => ESCAPES[c] as string);
const conSaltos = (texto: string) => escapar(texto).replaceAll("\n", "<br>");

function bloqueAHtml(bloque: Bloque): string {
  if (bloque.tipo === "seccion") return `<h2>${conSaltos(bloque.titulo)}</h2>`;
  if (bloque.tipo === "parrafo") return `<p${bloque.tenue ? ' class="tenue"' : ""}>${conSaltos(bloque.texto)}</p>`;
  if (bloque.filas.length === 0) return `<p class="vacio">${conSaltos(bloque.siVacia)}</p>`;
  const total = bloque.columnas.reduce((suma, c) => suma + c.ancho, 0);
  const columnas = bloque.columnas.map((c) => `<col style="width:${((c.ancho / total) * 100).toFixed(3)}%">`).join("");
  const titulos = bloque.columnas.map((c) => `<th>${conSaltos(c.titulo)}</th>`).join("");
  const filas = bloque.filas
    .map((fila) => {
      const celdas = bloque.columnas.map(
        (c, i) => `<td${c.mono ? ' class="mono"' : ""}>${conSaltos(fila[i] ?? "")}</td>`,
      );
      return `<tr>${celdas.join("")}</tr>`;
    })
    .join("");
  return `<table><colgroup>${columnas}</colgroup><thead><tr>${titulos}</tr></thead><tbody>${filas}</tbody></table>`;
}

export function documentoAHtml(documento: Documento): string {
  const subtitulos = documento.subtitulos.map((s) => `<p>${conSaltos(s)}</p>`).join("");
  const referencias = documento.referencias.map((r) => `<p class="referencia">${conSaltos(r)}</p>`).join("");
  return [
    '<article class="informe">',
    `<header><div><h1>${conSaltos(documento.titulo)}</h1>${subtitulos}</div><div>${referencias}</div></header>`,
    ...documento.bloques.map(bloqueAHtml),
    "</article>",
  ].join("");
}
