// Geometría de la tira de la capa en los tests de componentes (T1-190). jsdom no hace layout: este ayudante aplica
// bienes.css a mano sobre un elemento ya montado y calcula su posición y su ancho en px para un ancho de tira dado. Toma
// las reglas de bienes.css que el elemento cumple, en el orden de la hoja (las de la tira no compiten por
// especificidad), y después su estilo en línea; resuelve `var()` con esas declaraciones y con los tokens de @crm/ui,
// y evalúa `calc()`, `min()`, `max()` y `clamp()` con px y %.
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const leer = (ruta: string) => readFileSync(fileURLToPath(new URL(ruta, import.meta.url)), "utf8");

/** Los tokens de medida de @crm/ui en px (los de espacio y borde: iguales en claro y en oscuro). */
export const TOKENS: Readonly<Record<string, number>> = Object.fromEntries(
  [...leer("../../../../plataforma/ui/src/estilo/tokens.css").matchAll(/(--[\w-]+):\s*(-?[\d.]+)px;/g)].map(
    ([, nombre, valor]) => [nombre as string, Number(valor)],
  ),
);

/** Pone bienes.css en el documento de jsdom (una vez). */
export function aplicarHojaDeBienes() {
  if (document.getElementById("hoja-de-bienes")) return;
  const hoja = document.createElement("style");
  hoja.id = "hoja-de-bienes";
  hoja.textContent = leer("./bienes.css");
  document.head.append(hoja);
}

/** Las declaraciones que rigen para el elemento: reglas de bienes.css en orden y después el estilo en línea. */
function declaraciones(elemento: Element): Map<string, string> {
  const valores = new Map<string, string>();
  const anotar = (estilo: CSSStyleDeclaration) => {
    for (let i = 0; i < estilo.length; i++) {
      const propiedad = estilo.item(i);
      valores.set(propiedad, estilo.getPropertyValue(propiedad).trim());
    }
  };
  for (const hoja of [...document.styleSheets]) {
    for (const regla of [...hoja.cssRules]) {
      if (regla instanceof CSSStyleRule && elemento.matches(regla.selectorText)) anotar(regla.style);
    }
  }
  if (elemento instanceof HTMLElement) anotar(elemento.style);
  return valores;
}

/** Un valor con sus `var()` resueltos: primero lo declarado para el elemento, después los tokens. */
function resolver(valor: string, propias: Map<string, string>): string {
  const resuelto = valor.replace(/var\((--[\w-]+)\)/g, (_, nombre: string) => {
    const propio = propias.get(nombre);
    if (propio !== undefined) return resolver(propio, propias);
    const token = TOKENS[nombre];
    if (token === undefined) throw new Error(`Variable sin resolver: ${nombre}`);
    return `${token}px`;
  });
  return resuelto;
}

/** Una expresión de longitud en px, con los % sobre el ancho del contenedor. */
function enPx(expresion: string, anchoDelContenedor: number): number {
  const aritmetica = expresion
    .replace(/(-?[\d.]+)%/g, (_, n: string) => `(${n}*${anchoDelContenedor}/100)`)
    .replace(/(-?[\d.]+)px/g, "($1)")
    .replace(/\bcalc\(/g, "(")
    .replace(/\b(min|max)\(/g, "Math.$1(");
  if (!/^[\d\s.+\-*/(),a-zA-Z]*$/.test(aritmetica)) throw new Error(`Expresión no soportada: ${expresion}`);
  const clamp = (minimo: number, valor: number, maximo: number) => Math.max(minimo, Math.min(valor, maximo));
  return new Function("clamp", `return ${aritmetica};`)(clamp) as number;
}

/** Cómo queda un elemento de la tira: su borde izquierdo y su ancho en px, y su `transform` tal como está escrito. */
export function geometria(elemento: Element, anchoDeLaTira: number) {
  const propias = declaraciones(elemento);
  const medir = (propiedad: string) => {
    const valor = propias.get(propiedad);
    if (valor === undefined) throw new Error(`Sin ${propiedad}`);
    return enPx(resolver(valor, propias), anchoDeLaTira);
  };
  return { izquierda: medir("left"), ancho: medir("width"), transform: propias.get("transform") ?? "" };
}
