// Contrato 7.2.10.2 y CLAUDE.md (un módulo no lee datos de otro): `historialDelModulo` se exporta desde
// `@crm/auditoria`, que todo módulo importa, y solo valida el formato del nombre. Para que `modulos/sucesos` no arme
// `historialDelModulo("bienes")` y lea el historial de otro esquema, este test recorre `modulos/*/src` y exige que
// cada uso sea una llamada con el literal del propio módulo (el nombre de su carpeta, el mismo con el que audita).
// `pnpm limites` no lo controla (es `herramientas/`); así lo frena `pnpm verificar`.
import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const raiz = fileURLToPath(new URL("../../..", import.meta.url));

/** Los usos de `historialDelModulo` en el código de `modulo` que no son una llamada con su propio nombre. */
function usosAjenos(modulo: string, texto: string): string[] {
  const sinComentarios = texto.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:])\/\/.*$/gm, "$1");
  const ajenos: string[] = [];
  for (const uso of sinComentarios.matchAll(/\bhistorialDelModulo\b(\s*\(([^)]*)\))?/g)) {
    const [entero, llamada, argumento] = uso;
    if (llamada === undefined) {
      // En un import, sin alias, se acepta; renombrarlo o pasarlo como valor esquiva el chequeo.
      const resto = sinComentarios.slice((uso.index ?? 0) + entero.length);
      if (/^\s*[,}]/.test(resto) && !/^\s*as\b/.test(resto)) continue;
      ajenos.push(`${entero}${resto.slice(0, 20)}`.trim());
      continue;
    }
    const literal = /^\s*(["'`])([^"'`]*)\1\s*$/.exec(argumento ?? "");
    if (literal?.[2] !== modulo) ajenos.push(entero.trim());
  }
  return ajenos;
}

function archivosTs(carpeta: string): string[] {
  let entradas: string[];
  try {
    entradas = readdirSync(carpeta, { recursive: true, encoding: "utf8" });
  } catch {
    return [];
  }
  return entradas.filter((ruta) => ruta.endsWith(".ts")).map((ruta) => join(carpeta, ruta));
}

describe("historialDelModulo: cada módulo lo arma solo con su propio nombre", () => {
  it("REQ-PLA-003: un uso con el nombre de otro módulo, una variable o un alias se detecta", () => {
    expect(usosAjenos("sucesos", 'const h = historialDelModulo("sucesos");')).toEqual([]);
    expect(usosAjenos("sucesos", 'import { auditar, historialDelModulo } from "@crm/auditoria";')).toEqual([]);
    expect(usosAjenos("sucesos", '// historialDelModulo("bienes") en un comentario')).toEqual([]);
    expect(usosAjenos("sucesos", 'const h = historialDelModulo("bienes");')).toHaveLength(1);
    expect(usosAjenos("sucesos", "const h = historialDelModulo(nombre);")).toHaveLength(1);
    expect(usosAjenos("sucesos", "const h = historialDelModulo(`bienes`);")).toHaveLength(1);
    expect(usosAjenos("sucesos", 'const h = historialDelModulo("sucesos", "bienes");')).toHaveLength(1);
    expect(usosAjenos("sucesos", 'import { historialDelModulo as h } from "@crm/auditoria";')).toHaveLength(1);
    expect(usosAjenos("sucesos", "const fabrica = historialDelModulo; fabrica('bienes');")).toHaveLength(1);
  });

  it("REQ-PLA-003: ningún módulo arma el historial de otro esquema", () => {
    const modulos = readdirSync(join(raiz, "modulos"), { withFileTypes: true }).filter((d) => d.isDirectory());
    expect(modulos.length).toBeGreaterThan(0);
    const ajenos: string[] = [];
    for (const { name: modulo } of modulos) {
      for (const archivo of archivosTs(join(raiz, "modulos", modulo, "src"))) {
        for (const uso of usosAjenos(modulo, readFileSync(archivo, "utf8"))) {
          ajenos.push(`${relative(raiz, archivo)}: ${uso}`);
        }
      }
    }
    expect(ajenos).toEqual([]);
  });
});
