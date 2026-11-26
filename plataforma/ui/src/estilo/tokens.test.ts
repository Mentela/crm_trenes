import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { infraccionesDeEstilo, nombresDeTokens, usosDeTokens } from "./reglas.ts";

const carpetaSrc = path.resolve(import.meta.dirname, "..");
const rutaTokens = path.join(carpetaSrc, "estilo", "tokens.css");

const sinComentarios = (css: string) => css.replace(/\/\*[\s\S]*?\*\//g, "");

function archivosFuente(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const ruta = path.join(dir, e.name);
    if (e.isDirectory()) return archivosFuente(ruta);
    return /\.(css|tsx?)$/.test(e.name) && !/\.test\.tsx?$/.test(e.name) ? [ruta] : [];
  });
}

describe("reglas de estilo: colores y tamaños solo desde tokens (ADR 0005)", () => {
  it("detecta colores sueltos en CSS", () => {
    const css = ".a { color: #fff; background: rgb(0 0 0 / 50%); border-color: white; fill: hsl(10 20% 30%); }";
    expect(infraccionesDeEstilo(css, "css").map((i) => i.valor)).toEqual(["#fff", "rgb(", "white", "hsl("]);
  });

  it("detecta tamaños y duraciones sueltos en CSS, también dentro de shorthands y calc", () => {
    const css =
      ".a { padding: 0 13px; font: 500 14px/1.5 var(--fuente); width: calc(100% - 2rem); transition: opacity 150ms; letter-spacing: -0.02em; max-width: 72ch; }";
    expect(infraccionesDeEstilo(css, "css").map((i) => i.valor)).toEqual([
      "13px",
      "14px",
      "2rem",
      "150ms",
      "0.02em",
      "72ch",
    ]);
  });

  it("acepta tokens, cero, porcentajes, fracciones, color-mix de tokens y palabras clave", () => {
    const css = `
      .a { padding: var(--esp-3) var(--esp-4); margin: 0; width: 100%; grid-template-columns: minmax(0, 1fr) 2fr;
           color: currentColor; background: transparent; border: var(--borde) solid var(--filete);
           background: color-mix(in srgb, var(--superficie) 92%, transparent); z-index: 10; opacity: 0.5;
           transform: scaleX(var(--avance)) rotate(45deg); min-height: 100dvh; }
      .b::before { content: "12px #fff"; }
    `;
    expect(infraccionesDeEstilo(css, "css")).toEqual([]);
  });

  it("permite px en el preludio de @media (ahí no se pueden usar variables) pero no en sus reglas", () => {
    const css = "@media (max-width: 959px) { .a { gap: 8px; } .b { gap: var(--esp-2); } }";
    expect(infraccionesDeEstilo(css, "css").map((i) => i.valor)).toEqual(["8px"]);
  });

  it("ignora comentarios", () => {
    expect(infraccionesDeEstilo("/* #fff 12px */ .a { color: var(--tinta); }", "css")).toEqual([]);
  });

  it("detecta colores, tamaños y estilos en línea en componentes", () => {
    const tsx = `
      const a = <div style={{ color: "red" }} />;
      const b = <Icono size={16} strokeWidth={1.6} />;
      const c = "#0b4395";
      const d = { gap: "12px" };
      const e = <div style={{ "--avance": 0.4 } as Estilo} />;
    `;
    expect(infraccionesDeEstilo(tsx, "tsx").map((i) => i.valor)).toEqual([
      "style={{",
      "size={16}",
      "strokeWidth={1.6}",
      "#0b4395",
      "12px",
    ]);
  });

  it("ningún archivo de plataforma/ui/src usa colores, tamaños o duraciones fuera de tokens.css", () => {
    const archivos = archivosFuente(carpetaSrc).filter((r) => r !== rutaTokens);
    expect(archivos.length).toBeGreaterThan(10);
    const infracciones = archivos.flatMap((ruta) =>
      infraccionesDeEstilo(readFileSync(ruta, "utf8"), ruta.endsWith(".css") ? "css" : "tsx").map(
        (i) => `${path.relative(carpetaSrc, ruta)}:${i.linea} ${i.valor}`,
      ),
    );
    expect(infracciones).toEqual([]);
  });

  it("todo token que usan los componentes está definido en tokens.css", () => {
    const definidos = nombresDeTokens(readFileSync(rutaTokens, "utf8"));
    expect(definidos.size).toBeGreaterThan(40);
    // Variables de componente (no son tokens): las define el propio componente o el estilo en línea.
    const locales = new Set(["--avance"]);
    const faltantes = archivosFuente(carpetaSrc)
      .filter((r) => r !== rutaTokens)
      .flatMap((ruta) =>
        [...usosDeTokens(readFileSync(ruta, "utf8"))]
          .filter((t) => !definidos.has(t) && !locales.has(t))
          .map((t) => `${path.relative(carpetaSrc, ruta)} ${t}`),
      );
    expect(faltantes).toEqual([]);
  });

  it("en pantallas táctiles los altos de botón, botón chico y campo pasan al área táctil de 44 px (T0-19)", () => {
    const css = sinComentarios(readFileSync(rutaTokens, "utf8"));
    expect(css).toMatch(/--area-tactil:\s*44px;/);
    const inicio = css.indexOf("@media (pointer: coarse), (max-width: 959px)");
    expect(inicio).toBeGreaterThan(-1);
    const resto = css.slice(inicio);
    const bloque = resto.slice(0, resto.search(/\}\s*\}/));
    for (const alto of ["--alto-control", "--alto-control-chico", "--alto-campo"]) {
      expect(bloque).toContain(`${alto}: var(--area-tactil);`);
    }
  });

  it("el tema oscuro redefine los colores del tema claro", () => {
    const css = readFileSync(rutaTokens, "utf8");
    const oscuro = css.slice(css.indexOf('[data-tema="oscuro"]'));
    for (const color of [
      "--fondo",
      "--superficie",
      "--tinta",
      "--tenue",
      "--accion",
      "--alerta-tinta",
      "--regla-tinta",
    ]) {
      expect(oscuro).toContain(`${color}:`);
    }
  });
});
