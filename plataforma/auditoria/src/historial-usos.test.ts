// Contrato 7.2.10.2 y CLAUDE.md (un módulo no lee datos de otro): `historialDelModulo` se exporta desde
// `@crm/auditoria`, que todo módulo importa, y solo valida el formato del nombre. Para que `modulos/sucesos` no arme
// `historialDelModulo("bienes")` y lea el historial de otro esquema, este test recorre `modulos/*/src` y exige que
// cada uso sea una llamada con el literal del propio módulo (el nombre de su carpeta, el mismo con el que audita).
// `pnpm limites` no lo controla (es `herramientas/`); así lo frena `pnpm verificar`.
//
// Analiza el AST de TypeScript, no el texto (revisión de la PR #214): un `//` o un `/*` dentro de un string no lo
// saltean. `typescript` 7 no trae `createSourceFile` en JS: se usa su API (`typescript/unstable/sync`) sobre un
// sistema de archivos virtual, con un proyecto que solo parsea (sin lib ni resolución de imports).
import { readdirSync, readFileSync } from "node:fs";
import { extname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import {
  isCallExpression,
  isIdentifier,
  isImportSpecifier,
  isNoSubstitutionTemplateLiteral,
  isPropertyAccessExpression,
  isStringLiteral,
  type Node,
  type SourceFile,
} from "typescript/unstable/ast";
import { createVirtualFileSystem } from "typescript/unstable/fs";
import { API } from "typescript/unstable/sync";
import { describe, expect, it } from "vitest";

const raiz = fileURLToPath(new URL("../../..", import.meta.url));
const NOMBRE = "historialDelModulo";
const EXTENSIONES = new Set([".ts", ".tsx", ".mts", ".cts"]);

type Archivo = { ruta: string; modulo: string; texto: string };

/** Un literal de texto sin sustituciones (`"x"`, `'x'` o `` `x` ``). */
const esLiteral = (nodo: Node | undefined): nodo is Node & { text: string } =>
  nodo !== undefined && (isStringLiteral(nodo) || isNoSubstitutionTemplateLiteral(nodo));

/** Si `nodo` es el `historialDelModulo` llamado (solo o como `x.historialDelModulo`) con el literal de `modulo`. */
function esLlamadaPropia(nodo: Node, modulo: string): boolean {
  const { parent } = nodo;
  const llamado = isPropertyAccessExpression(parent) && parent.name === nodo ? parent : nodo;
  const llamada = llamado.parent;
  if (!isCallExpression(llamada) || llamada.expression !== llamado || llamada.arguments.length !== 1) return false;
  const [argumento] = llamada.arguments;
  return esLiteral(argumento) && argumento.text === modulo;
}

/** Los usos de `historialDelModulo` en `arbol` que no son una llamada con el nombre de `modulo`. */
function usosAjenosDelArbol(arbol: SourceFile, modulo: string): string[] {
  const ajenos: string[] = [];
  const visitar = (nodo: Node): void => {
    // Cualquier mención: identificador (llamada, alias, valor, desestructuración, propiedad) o literal con el
    // nombre (acceso computado `x["historialDelModulo"]`, una clave armada aparte).
    if ((isIdentifier(nodo) || esLiteral(nodo)) && nodo.text === NOMBRE) {
      const { parent } = nodo;
      // `import { historialDelModulo } from "@crm/auditoria"`, sin alias, se acepta: lo que se controla es la llamada.
      const importSinAlias = isIdentifier(nodo) && isImportSpecifier(parent) && !parent.propertyName;
      if (!importSinAlias && !(isIdentifier(nodo) && esLlamadaPropia(nodo, modulo))) {
        const { line } = arbol.getLineAndCharacterOfPosition(nodo.getStart(arbol));
        ajenos.push(`línea ${line + 1}: ${arbol.text.slice(parent.getStart(arbol), parent.end).slice(0, 80)}`);
      }
    }
    nodo.forEachChild(visitar);
  };
  visitar(arbol);
  return ajenos;
}

/** Parsea `archivos` con la API de TypeScript y devuelve, por ruta, sus usos ajenos de `historialDelModulo`. */
function usosAjenos(archivos: readonly Archivo[]): Map<string, string[]> {
  const virtuales = archivos.map((archivo, i) => `/historial-usos/${i}${extname(archivo.ruta)}`);
  const tsconfig = "/historial-usos/tsconfig.json";
  const fs = createVirtualFileSystem({
    [tsconfig]: JSON.stringify({
      compilerOptions: { noLib: true, noResolve: true, types: [], jsx: "preserve" },
      files: virtuales,
    }),
    ...Object.fromEntries(archivos.map((archivo, i) => [virtuales[i], archivo.texto])),
  });
  const api = new API({ cwd: "/historial-usos", fs });
  try {
    const programa = api.updateSnapshot({ openProjects: [tsconfig] }).getProject(tsconfig)?.program;
    if (!programa) throw new Error("la API de TypeScript no abrió el proyecto virtual");
    const resultado = new Map<string, string[]>();
    archivos.forEach((archivo, i) => {
      const arbol = programa.getSourceFile(virtuales[i] ?? "");
      // Un archivo sin árbol haría pasar el test sin revisarlo: falla.
      if (!arbol) throw new Error(`TypeScript no parseó ${archivo.ruta}`);
      resultado.set(archivo.ruta, usosAjenosDelArbol(arbol, archivo.modulo));
    });
    return resultado;
  } finally {
    api.close();
  }
}

/** Atajo para los casos sueltos: los usos ajenos de un fragmento de `modulo`. */
function usosAjenosDe(modulo: string, texto: string, extension = ".ts"): string[] {
  return usosAjenos([{ ruta: `caso${extension}`, modulo, texto }]).get(`caso${extension}`) ?? [];
}

function archivosFuente(carpeta: string): string[] {
  let entradas: string[];
  try {
    entradas = readdirSync(carpeta, { recursive: true, encoding: "utf8" });
  } catch {
    return [];
  }
  return entradas.filter((ruta) => EXTENSIONES.has(extname(ruta))).map((ruta) => join(carpeta, ruta));
}

describe("historialDelModulo: cada módulo lo arma solo con su propio nombre", () => {
  it("REQ-PLA-003: un uso con el nombre de otro módulo, una variable o un alias se detecta", () => {
    expect(usosAjenosDe("sucesos", 'const h = historialDelModulo("sucesos");')).toEqual([]);
    expect(usosAjenosDe("sucesos", "const h = historialDelModulo(`sucesos`);")).toEqual([]);
    expect(usosAjenosDe("sucesos", 'import { auditar, historialDelModulo } from "@crm/auditoria";')).toEqual([]);
    expect(usosAjenosDe("sucesos", 'import * as a from "@crm/auditoria"; a.historialDelModulo("sucesos");')).toEqual(
      [],
    );
    expect(usosAjenosDe("sucesos", '// historialDelModulo("bienes") en un comentario')).toEqual([]);
    expect(usosAjenosDe("sucesos", '/* historialDelModulo("bienes") */ const x = 1;')).toEqual([]);
    expect(usosAjenosDe("sucesos", 'const s = "texto con historialDelModulo(\\"bienes\\") adentro";')).toEqual([]);
    expect(usosAjenosDe("sucesos", 'const h = historialDelModulo("bienes");')).toHaveLength(1);
    expect(usosAjenosDe("sucesos", "const h = historialDelModulo(nombre);")).toHaveLength(1);
    expect(usosAjenosDe("sucesos", "const h = historialDelModulo(`bienes`);")).toHaveLength(1);
    // Una plantilla con sustitución no es un literal, aunque dé el nombre propio.
    expect(usosAjenosDe("sucesos", "const h = historialDelModulo(`$" + "{'suc'}esos`);")).toHaveLength(1);
    expect(usosAjenosDe("sucesos", 'const h = historialDelModulo("sucesos", "bienes");')).toHaveLength(1);
    expect(usosAjenosDe("sucesos", 'import { historialDelModulo as h } from "@crm/auditoria";')).toHaveLength(1);
    expect(usosAjenosDe("sucesos", "const fabrica = historialDelModulo; fabrica('bienes');")).toHaveLength(1);
    expect(usosAjenosDe("sucesos", 'export { historialDelModulo } from "@crm/auditoria";')).toHaveLength(1);
  });

  it("REQ-PLA-003: un // o un /* dentro de un string no saltea el análisis (AST, no regex)", () => {
    expect(usosAjenosDe("sucesos", 'const url = "http://x"; const h = historialDelModulo("bienes");')).toHaveLength(1);
    const comentarioEnString = 'const a = "/*"; const h = historialDelModulo("bienes"); const b = "*/";';
    expect(usosAjenosDe("sucesos", comentarioEnString)).toHaveLength(1);
    expect(usosAjenosDe("sucesos", "const a = `//`; const h = historialDelModulo('bienes');")).toHaveLength(1);
  });

  it("REQ-PLA-003: la desestructuración y el acceso computado se detectan", () => {
    expect(usosAjenosDe("sucesos", 'const { historialDelModulo } = await import("@crm/auditoria");')).toHaveLength(1);
    expect(usosAjenosDe("sucesos", "const { historialDelModulo: h } = auditoria; h('bienes');")).toHaveLength(1);
    expect(usosAjenosDe("sucesos", 'const h = auditoria["historialDelModulo"]("bienes");')).toHaveLength(1);
    expect(usosAjenosDe("sucesos", 'const h = auditoria["historialDelModulo"]("sucesos");')).toHaveLength(1);
    expect(usosAjenosDe("sucesos", "const h = auditoria[`historialDelModulo`];")).toHaveLength(1);
  });

  it("REQ-PLA-003: revisa .tsx, .mts y .cts además de .ts", () => {
    const enJsx = 'const e = <div>{String(historialDelModulo("bienes"))}</div>;';
    expect(usosAjenosDe("sucesos", enJsx, ".tsx")).toHaveLength(1);
    expect(usosAjenosDe("sucesos", 'export const h = historialDelModulo("bienes");', ".mts")).toHaveLength(1);
    expect(usosAjenosDe("sucesos", 'export const h = historialDelModulo("bienes");', ".cts")).toHaveLength(1);
    expect(usosAjenosDe("sucesos", 'export const h = historialDelModulo("sucesos");', ".tsx")).toEqual([]);
  });

  it("REQ-PLA-003: ningún módulo arma el historial de otro esquema", () => {
    const modulos = readdirSync(join(raiz, "modulos"), { withFileTypes: true }).filter((d) => d.isDirectory());
    expect(modulos.length).toBeGreaterThan(0);
    const archivos = modulos.flatMap(({ name: modulo }) =>
      archivosFuente(join(raiz, "modulos", modulo, "src")).map((ruta) => ({
        ruta: relative(raiz, ruta),
        modulo,
        texto: readFileSync(ruta, "utf8"),
      })),
    );
    expect(archivos.length).toBeGreaterThan(0);
    const ajenos = [...usosAjenos(archivos)].flatMap(([ruta, usos]) => usos.map((uso) => `${ruta}: ${uso}`));
    expect(ajenos).toEqual([]);
  });
});
