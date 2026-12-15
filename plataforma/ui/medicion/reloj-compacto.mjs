// T1-247: mide el reloj compacto en Chromium, Firefox y WebKit con la página de T1-215 (`pagina.tsx`): a 375 y
// 1280 px, en tema claro y oscuro, con el texto normal, el texto al 200 % y el zoom al 200 % (WCAG 2.2, 1.4.4 y
// 1.4.10). En cada caso: ninguna cifra ni leyenda desborda su columna ni pisa la cinta, ningún grupo de la cifra
// queda partido (el número con su unidad; la fecha y la hora: cada tramo en un renglón), no hay scroll horizontal
// y axe (wcag2a, wcag2aa, wcag22aa) no da violaciones.
//
// No es un test de Vitest ni un proyecto de Playwright (`apps/web/playwright.config.ts` y CI son de control y solo
// tienen Chromium): se corre a mano, desde la raíz del repo, después de instalar los navegadores:
//
//   pnpm --filter @crm/web exec playwright install chromium firefox webkit
//   node plataforma/ui/medicion/reloj-compacto.mjs                     # los tres navegadores
//   node plataforma/ui/medicion/reloj-compacto.mjs firefox webkit      # solo esos
//
// Imprime la tabla de resultados en Markdown (la que va en las Notas de la tarea). Sale con 1 si algún caso falla
// y con 2 si algún navegador no está instalado.
import { createRequire, register } from "node:module";
import { fileURLToPath } from "node:url";
import { chromium, firefox, webkit } from "@playwright/test";
import { register as registrarTsx } from "tsx/esm/api";

// La página se arma con el componente real (TSX), con el tsconfig de este paquete (JSX automático de React).
registrarTsx({ tsconfig: fileURLToPath(new URL("../tsconfig.json", import.meta.url)) });

// El componente importa su CSS (lo resuelve Vite en la app): acá la página ya lleva los estilos en línea.
register(
  `data:text/javascript,${encodeURIComponent(
    `export async function load(url, context, next) {
      if (url.endsWith(".css")) return { format: "module", source: "", shortCircuit: true };
      return next(url, context);
    }`,
  )}`,
);
const { paginaDeMedicion } = await import("./pagina.tsx");
const axe = createRequire(import.meta.url).resolve("axe-core/axe.min.js");

const NAVEGADORES = { chromium, firefox, webkit };
const ANCHOS = [375, 1280];
const ALTO = 800;
const TEMAS = ["claro", "oscuro"];
const MODOS = ["texto normal", "texto al 200 %", "zoom al 200 %"];

/** Corre en la página: devuelve los problemas encontrados y cuántos renglones ocupa cada cifra. */
function medir() {
  const TOLERANCIA = 0.5;
  const problemas = [];
  const raiz = document.documentElement;
  if (raiz.scrollWidth > raiz.clientWidth) {
    problemas.push(`scroll horizontal (${raiz.scrollWidth} > ${raiz.clientWidth})`);
  }
  const rectsDe = (nodo) => {
    const rango = document.createRange();
    rango.selectNodeContents(nodo);
    return [...rango.getClientRects()].filter((r) => r.width > 0 && r.height > 0);
  };
  const textos = (elemento) => {
    const recorrido = document.createTreeWalker(elemento, NodeFilter.SHOW_TEXT);
    const nodos = [];
    while (recorrido.nextNode()) if (recorrido.currentNode.textContent.trim()) nodos.push(recorrido.currentNode);
    return nodos;
  };
  // Renglones distintos de un conjunto de cajas. La caja de un tramo de texto mide la altura de la fuente, que
  // puede pasar el interlineado y montarse sobre el renglón de abajo: van en el mismo renglón las cajas cuyo centro
  // cae dentro de la franja del renglón anterior, no las que apenas se tocan.
  const renglones = (rects) => {
    const franjas = [];
    for (const r of [...rects].sort((a, b) => a.top - b.top)) {
      const ultima = franjas.at(-1);
      const centro = (r.top + r.bottom) / 2;
      if (ultima && centro >= ultima.top && centro <= ultima.bottom) ultima.bottom = Math.max(ultima.bottom, r.bottom);
      else franjas.push({ top: r.top, bottom: r.bottom });
    }
    return franjas.length;
  };
  const pisa = (a, b) =>
    a.left < b.right - TOLERANCIA &&
    b.left < a.right - TOLERANCIA &&
    a.top < b.bottom - TOLERANCIA &&
    b.top < a.bottom - TOLERANCIA;

  const renglonesDeCifra = [];
  for (const reloj of document.querySelectorAll(".reloj")) {
    const nombre = reloj.getAttribute("aria-label");
    const cifra = reloj.querySelector(".reloj__cifra");
    const tiempo = cifra.querySelector("time");
    const leyenda = cifra.querySelector("small");
    const cinta = reloj.querySelector(".reloj__cinta").getBoundingClientRect();
    // La columna es la celda de la grilla: el <p> de la cifra la ocupa entera (se estira en la pista).
    const columna = cifra.getBoundingClientRect();
    if (cifra.scrollWidth > cifra.clientWidth) {
      problemas.push(`${nombre}: el contenido de la cifra desborda (${cifra.scrollWidth} > ${cifra.clientWidth})`);
    }
    for (const [parte, elemento] of [
      ["cifra", tiempo],
      ["leyenda", leyenda],
    ]) {
      for (const nodo of textos(elemento)) {
        for (const r of rectsDe(nodo)) {
          if (r.left < columna.left - TOLERANCIA || r.right > columna.right + TOLERANCIA) {
            problemas.push(
              `${nombre}: la ${parte} «${nodo.textContent.trim()}» desborda su columna ` +
                `(${r.left.toFixed(1)}–${r.right.toFixed(1)} fuera de ${columna.left.toFixed(1)}–${columna.right.toFixed(1)})`,
            );
          }
          if (pisa(r, cinta)) problemas.push(`${nombre}: la ${parte} «${nodo.textContent.trim()}» pisa la cinta`);
        }
      }
    }
    // Cada tramo de la cifra (un nodo de texto directo de <time>: «2 h», « 15 min») es un grupo entero.
    for (const nodo of textos(tiempo)) {
      const n = renglones(rectsDe(nodo));
      if (n !== 1) problemas.push(`${nombre}: el grupo «${nodo.textContent.trim()}» queda partido en ${n} renglones`);
    }
    renglonesDeCifra.push(renglones(textos(tiempo).flatMap(rectsDe)));
  }
  return { problemas, renglonesDeCifra };
}

async function medirCaso(navegador, { ancho, tema, modo }) {
  const zoom = modo === "zoom al 200 %";
  // Zoom del navegador al 200 %: la mitad de píxeles CSS en la misma ventana, a doble densidad (como T1-215).
  // Playwright pide enteros: 375 px al 200 % quedan en 187 px CSS (medio píxel más angosto, del lado exigente).
  const contexto = await navegador.newContext({
    viewport: { width: zoom ? Math.floor(ancho / 2) : ancho, height: zoom ? ALTO / 2 : ALTO },
    deviceScaleFactor: zoom ? 2 : 1,
  });
  try {
    const pagina = await contexto.newPage();
    await pagina.setContent(paginaDeMedicion({ tema, texto: modo === "texto al 200 %" ? "200" : "normal" }));
    await pagina.evaluate(() => document.fonts.ready);
    const { problemas, renglonesDeCifra } = await pagina.evaluate(medir);
    await pagina.addScriptTag({ path: axe });
    const violaciones = await pagina.evaluate(async () => {
      const resultado = await window.axe.run(document, {
        runOnly: { type: "tag", values: ["wcag2a", "wcag2aa", "wcag22aa"] },
      });
      return resultado.violations.map((v) => `${v.id} (${v.nodes.length})`);
    });
    return { problemas, renglonesDeCifra, violaciones };
  } finally {
    await contexto.close();
  }
}

const pedidos = process.argv.slice(2);
const elegidos = pedidos.length > 0 ? pedidos : Object.keys(NAVEGADORES);
const desconocidos = elegidos.filter((n) => !(n in NAVEGADORES));
if (desconocidos.length > 0) {
  console.error(`Navegadores desconocidos: ${desconocidos.join(", ")} (chromium, firefox o webkit).`);
  process.exit(2);
}

const filas = [];
let fallas = 0;
let faltantes = 0;
for (const nombre of elegidos) {
  let navegador;
  try {
    navegador = await NAVEGADORES[nombre].launch();
  } catch (error) {
    faltantes++;
    console.error(`${nombre}: no se pudo lanzar (${String(error.message).split("\n")[0]}).`);
    continue;
  }
  const version = navegador.version();
  try {
    for (const ancho of ANCHOS) {
      for (const tema of TEMAS) {
        for (const modo of MODOS) {
          const { problemas, renglonesDeCifra, violaciones } = await medirCaso(navegador, { ancho, tema, modo });
          if (problemas.length > 0 || violaciones.length > 0) fallas++;
          filas.push(
            `| ${nombre} ${version} | ${ancho} | ${tema} | ${modo} | ${renglonesDeCifra.join(" · ")} | ` +
              `${problemas.length === 0 ? "ninguno" : problemas.join("; ")} | ` +
              `${violaciones.length === 0 ? "0" : violaciones.join(", ")} |`,
          );
        }
      }
    }
  } finally {
    await navegador.close();
  }
}

console.log("| Navegador | Ancho (px) | Tema | Modo | Renglones de cada cifra | Problemas | Violaciones de axe |");
console.log("| --- | --- | --- | --- | --- | --- | --- |");
for (const fila of filas) console.log(fila);
console.log(`\n${filas.length} casos medidos, ${fallas} con problemas, ${faltantes} navegadores sin lanzar.`);
process.exit(fallas > 0 ? 1 : faltantes > 0 ? 2 : 0);
