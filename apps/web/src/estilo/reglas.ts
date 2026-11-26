// Regla del design system (ADR 0005): ningún componente usa colores, tamaños ni duraciones sueltos; todo sale
// de los tokens de tokens.css (de @crm/ui, ADR 0010). Lo verifica tokens.test.ts sobre todo apps/web/src. Es un
// chequeo léxico: alcanza para lo que se escribe a mano, no para valores armados en tiempo de ejecución.
// Es la misma regla que plataforma/ui/src/estilo/reglas.ts, que @crm/ui todavía no exporta: queda acá mientras
// tanto (T0-39, Notas) para que el shell siga controlado; cuando el paquete la exponga, este archivo se borra.

export type Infraccion = { linea: number; valor: string };

// Largo con unidad o duración: 13px, 2rem, -0.02em, 72ch, 150ms, 1s. Quedan fuera %, fr, deg, vw/vh/dvh.
const LARGO = /(?<![\w#.])\d*\.?\d+(?:px|rem|em|pt|pc|cm|mm|in|ch|ex|ms|s)\b/gi;
const HEX = /#[0-9a-f]{3,8}(?![\w-])/gi;
const FUNCION_COLOR = /\b(?:rgba?|hsla?|hwb|lab|lch|oklab|oklch|color)\(/gi;
const COLOR_CON_NOMBRE =
  /\b(?:white|black|red|green|blue|gray|grey|orange|yellow|purple|pink|brown|navy|silver|gold|cyan|magenta)\b/gi;
const ESTILO_EN_LINEA = /style=\{\{(?!\s*["']--)/g;
const TAMANO_EN_PROP = /\b(?:size|width|height|strokeWidth)=(?:\{\s*[\d.]+\s*\}|["'][\d.]+["'])/g;
const UNIDAD_DINAMICA = /\$\{[^}]*\}(?:px|rem|em|ch)\b/g;

/** Reemplaza un rango por espacios sin tocar los saltos de línea: los índices y las líneas no se mueven. */
const enBlanco = (texto: string) => texto.replace(/[^\n]/g, " ");

const sinComentariosCss = (css: string) => css.replace(/\/\*[\s\S]*?\*\//g, enBlanco);
const sinStringsNiUrlsCss = (css: string) =>
  css.replace(/url\([^)]*\)/gi, enBlanco).replace(/"(?:[^"\\\n]|\\.)*"|'(?:[^'\\\n]|\\.)*'/g, enBlanco);
const sinComentariosTs = (ts: string) => ts.replace(/\/\*[\s\S]*?\*\//g, enBlanco).replace(/^\s*\/\/.*$/gm, enBlanco);

function lineaDe(texto: string, indice: number): number {
  let linea = 1;
  for (let i = 0; i < indice; i++) if (texto.charCodeAt(i) === 10) linea++;
  return linea;
}

function buscar(texto: string, desde: number, hasta: number, regex: RegExp, salida: [number, string][]) {
  for (const m of texto.slice(desde, hasta).matchAll(regex)) salida.push([desde + (m.index ?? 0), m[0]]);
}

/** Recorre las declaraciones `propiedad: valor` del CSS; los selectores y preludios de @media se saltean. */
function valoresDeDeclaraciones(css: string): { desde: number; hasta: number }[] {
  const valores: { desde: number; hasta: number }[] = [];
  let inicio = 0;
  for (let i = 0; i < css.length; i++) {
    const c = css[i];
    if (c === "{") inicio = i + 1;
    else if (c === ";" || c === "}") {
      const dosPuntos = css.indexOf(":", inicio);
      if (dosPuntos !== -1 && dosPuntos < i) valores.push({ desde: dosPuntos + 1, hasta: i });
      inicio = i + 1;
    }
  }
  return valores;
}

export function infraccionesDeEstilo(codigo: string, tipo: "css" | "tsx"): Infraccion[] {
  const encontradas: [number, string][] = [];
  if (tipo === "css") {
    const limpio = sinStringsNiUrlsCss(sinComentariosCss(codigo));
    // Los nombres de variables no cuentan como colores ni como tamaños (--esp-3, --alerta-tinta).
    const sinVariables = limpio.replace(/--[\w-]+/g, enBlanco);
    for (const { desde, hasta } of valoresDeDeclaraciones(limpio)) {
      for (const regex of [HEX, FUNCION_COLOR, COLOR_CON_NOMBRE, LARGO]) {
        buscar(sinVariables, desde, hasta, regex, encontradas);
      }
    }
  } else {
    const limpio = sinComentariosTs(codigo);
    for (const regex of [ESTILO_EN_LINEA, TAMANO_EN_PROP, HEX, FUNCION_COLOR, LARGO, UNIDAD_DINAMICA]) {
      buscar(limpio, 0, limpio.length, regex, encontradas);
    }
  }
  return encontradas.sort((a, b) => a[0] - b[0]).map(([indice, valor]) => ({ linea: lineaDe(codigo, indice), valor }));
}

/** Tokens que define un archivo (`--nombre:`). */
export function nombresDeTokens(css: string): Set<string> {
  return new Set([...sinComentariosCss(css).matchAll(/(--[\w-]+)\s*:/g)].map((m) => m[1] ?? ""));
}

/** Tokens que usa un archivo: los nombres que aparecen dentro de un var(). */
export function usosDeTokens(codigo: string): Set<string> {
  return new Set([...codigo.matchAll(/var\(\s*(--[\w-]+)/g)].map((m) => m[1] ?? ""));
}
