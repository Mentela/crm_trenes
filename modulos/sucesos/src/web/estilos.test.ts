// Lo que se puede comprobar de sucesos.css sin navegador (T1-105; WCAG 2.4.11): que la barra de acciones del aviso
// nuevo no quede pegada sobre el formulario, porque taparía el campo con foco en el teléfono.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const css = readFileSync(new URL("./sucesos.css", import.meta.url), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");

/** Las declaraciones de cada regla cuyo selector nombra la clase, en cualquier media query. */
function reglasDe(clase: string): string[] {
  const reglas: string[] = [];
  for (const m of css.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    const [, selector = "", declaraciones = ""] = m;
    if (selector.split(",").some((s) => new RegExp(`\\.${clase}(?![\\w-])`).test(s))) reglas.push(declaraciones);
  }
  return reglas;
}

describe("estilos del aviso nuevo", () => {
  it("REQ-SUC-001: la barra de acciones no es sticky ni fija en ningún ancho: no tapa el campo con foco (WCAG 2.4.11)", () => {
    const reglas = reglasDe("sucesos-aviso__acciones");
    expect(reglas.length).toBeGreaterThan(0);
    for (const r of reglas) expect(r).not.toMatch(/position\s*:\s*(sticky|fixed)/);
  });
});
