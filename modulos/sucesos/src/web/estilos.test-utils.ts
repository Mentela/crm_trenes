// Lectura de las hojas de estilo del módulo en los tests de componentes: jsdom no aplica el CSS de los archivos, así
// que lo que una regla le hace a una clase (ocultarla, cambiarle el orden) se mira en el texto de la hoja.
import { readFileSync } from "node:fs";

/** Las hojas del módulo que importan las pantallas. */
const HOJAS = ["./sucesos.css", "./parte.css"];

const texto = () => HOJAS.map((h) => readFileSync(new URL(h, import.meta.url), "utf8")).join("\n");

/**
 * Las declaraciones de las reglas cuyo selector nombra alguna de las clases (también dentro de un `@media`), con su
 * selector, para decir cuál rompe qué.
 */
export function reglasDe(clases: readonly string[]): { selector: string; cuerpo: string }[] {
  const sinComentarios = texto().replace(/\/\*[\s\S]*?\*\//g, "");
  const reglas: { selector: string; cuerpo: string }[] = [];
  for (const [, selector = "", cuerpo = ""] of sinComentarios.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    const nombra = clases.some((c) => new RegExp(`\\.${c}(?![\\w-])`).test(selector));
    if (nombra) reglas.push({ selector: selector.trim(), cuerpo: cuerpo.trim() });
  }
  return reglas;
}

/** Las clases de un elemento y de sus descendientes. */
export const clasesDe = (elemento: Element): string[] => [
  ...new Set([elemento, ...elemento.querySelectorAll("*")].flatMap((e) => [...e.classList])),
];
