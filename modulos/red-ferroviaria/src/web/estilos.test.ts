// Lo que se puede comprobar de red.css sin navegador (T1-101; WCAG 1.4.1 y 2.5.8): que cada situación de la tira se
// distinga por algo más que el color y que los botones de la tira tomen el área táctil del design system. Lo visual (que
// los tramos no se pisen y que no haya scroll horizontal a 375 px) lo mide el e2e de la web.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { type ClaveDeSituacion, VISTA_DE_SITUACION } from "./modelo.ts";

const css = readFileSync(new URL("./red.css", import.meta.url), "utf8");

/** Las declaraciones de una regla con un selector exacto (sin agrupar), o `null` si no está. */
function regla(selector: string): string | null {
  const escapado = selector.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const coincidencia = new RegExp(`(?:^|\\})\\s*${escapado}\\s*\\{([^}]*)\\}`, "m").exec(css);
  return coincidencia?.[1]?.trim() ?? null;
}

/**
 * La regla sin los colores: los tokens de espaciado, borde y radio quedan (son la forma: rayas, bordes, puntos) y
 * cualquier otro token, que es un color, se vuelve «color».
 */
const forma = (declaraciones: string) =>
  declaraciones
    .replace(/var\(--(?!esp-|borde|r-)[a-z0-9-]+\)/g, "color")
    .replace(/\s+/g, " ")
    .trim();

describe("estilos de la tira del ramal", () => {
  const claves = Object.keys(VISTA_DE_SITUACION) as ClaveDeSituacion[];

  it("REQ-RED-005: cada situación tiene su regla propia y su forma (patrón o borde) no se repite: no depende solo del color", () => {
    const formas = claves.map((clave) => {
      const declaraciones = regla(`.red-tira__tramo--${clave}`);
      expect(declaraciones, clave).not.toBeNull();
      return forma(declaraciones ?? "");
    });
    const repetidas = formas.filter((f, i) => formas.indexOf(f) !== i);
    expect(repetidas).toEqual([]);
    expect(new Set(formas).size).toBe(claves.length);
  });

  it("los botones de tramo y de km llegan al área táctil del design system en pantallas táctiles", () => {
    const tactil = /@media \(pointer: coarse\), \(max-width: 959px\) \{([\s\S]*?)\n\}/.exec(css)?.[1] ?? "";
    expect(tactil).toMatch(/--red-tramo-minimo:\s*var\(--area-tactil\);/);
    expect(regla(".red-tira__km")).toContain("min-height: var(--red-tramo-minimo);");
    expect(regla(".red-tira__botones")).toContain("height: var(--red-tramo-minimo);");
    expect(regla(".red-tira__boton")).toContain("min-width: var(--red-tramo-minimo);");
  });
});
