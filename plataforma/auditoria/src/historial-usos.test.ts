// Contrato 7.2.10.2 y CLAUDE.md (un módulo no lee datos de otro): `historialDelModulo` se exporta desde
// `@crm/auditoria`, que todo módulo importa, y solo valida el formato del nombre. Para que `modulos/sucesos` no arme
// `historialDelModulo("bienes")` y lea el historial de otro esquema, este test recorre `modulos/*/src` y exige que
// cada uso sea una llamada con el literal del propio módulo (el nombre de su carpeta, el mismo con el que audita).
// También recorre `apps/`, que no tiene módulo propio: ahí no se admite ningún uso (T1-213). Y, como el nombre de la
// función se puede alcanzar sin escribirlo, falla ante un `export *` de `@crm/auditoria` y ante cualquier uso de su
// espacio de nombres (`import * as a`, `await import(...)`) que no sea `a.<nombre>`: `Object.values(a)`, `a[k]`,
// pasarlo como valor o desestructurarlo con una clave computada o con resto (T1-213).
// `pnpm limites` no lo controla (es `herramientas/`); así lo frena `pnpm verificar`.
//
// Analiza el AST de TypeScript, no el texto (revisión de la PR #214): un `//` o un `/*` dentro de un string no lo
// saltean. `typescript` 7 no trae `createSourceFile` en JS: se usa su API (`typescript/unstable/sync`) sobre un
// sistema de archivos virtual, con un proyecto que solo parsea (sin lib ni resolución de imports).
import { readdirSync, readFileSync } from "node:fs";
import { extname, join, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";
import {
  isAwaitExpression,
  isBindingElement,
  isCallExpression,
  isExportDeclaration,
  isIdentifier,
  isImportSpecifier,
  isNamespaceImport,
  isNoSubstitutionTemplateLiteral,
  isObjectBindingPattern,
  isParenthesizedExpression,
  isPropertyAccessExpression,
  isQualifiedName,
  isStringLiteral,
  isVariableDeclaration,
  type Node,
  type SourceFile,
  SyntaxKind,
} from "typescript/unstable/ast";
import { createVirtualFileSystem } from "typescript/unstable/fs";
import { API } from "typescript/unstable/sync";
import { describe, expect, it } from "vitest";

const raiz = fileURLToPath(new URL("../../..", import.meta.url));
const NOMBRE = "historialDelModulo";
const PAQUETE = "@crm/auditoria";
const EXTENSIONES = new Set([".ts", ".tsx", ".mts", ".cts"]);
/** Carpetas que no son fuente: dependencias instaladas y salidas de build o de Playwright. */
const IGNORADAS = new Set(["node_modules", "dist", "build", "coverage", "test-results", "playwright-report"]);

/** `modulo: null` es un archivo de `apps/`: no tiene módulo propio y no se le admite ningún uso. */
type Archivo = { ruta: string; modulo: string | null; texto: string };

/** Un literal de texto sin sustituciones (`"x"`, `'x'` o `` `x` ``). */
const esLiteral = (nodo: Node | undefined): nodo is Node & { text: string } =>
  nodo !== undefined && (isStringLiteral(nodo) || isNoSubstitutionTemplateLiteral(nodo));

/** Si `nodo` es el `historialDelModulo` llamado (solo o como `x.historialDelModulo`) con el literal de `modulo`. */
function esLlamadaPropia(nodo: Node, modulo: string | null): boolean {
  if (modulo === null) return false;
  const { parent } = nodo;
  const llamado = isPropertyAccessExpression(parent) && parent.name === nodo ? parent : nodo;
  const llamada = llamado.parent;
  if (!isCallExpression(llamada) || llamada.expression !== llamado || llamada.arguments.length !== 1) return false;
  const [argumento] = llamada.arguments;
  return esLiteral(argumento) && argumento.text === modulo;
}

/** `import("@crm/auditoria")` o `require("@crm/auditoria")`: devuelve el espacio de nombres entero. */
function esImportDinamico(nodo: Node): boolean {
  if (!isCallExpression(nodo)) return false;
  const { expression } = nodo;
  const importa =
    expression.kind === SyntaxKind.ImportKeyword || (isIdentifier(expression) && expression.text === "require");
  const [especificador] = nodo.arguments;
  return importa && esLiteral(especificador) && especificador.text === PAQUETE;
}

/** Sube por paréntesis y `await`: `(await import("@crm/auditoria"))` es el mismo espacio de nombres. */
function envoltorio(nodo: Node): Node {
  let actual = nodo;
  while (isParenthesizedExpression(actual.parent) || isAwaitExpression(actual.parent)) actual = actual.parent;
  return actual;
}

/** Los identificadores ligados al espacio de nombres de `@crm/auditoria` (`import * as a`, `const a = await import`). */
function espaciosDeNombres(arbol: SourceFile): Set<string> {
  const nombres = new Set<string>();
  const visitar = (nodo: Node): void => {
    if (isNamespaceImport(nodo)) {
      const declaracion = nodo.parent.parent;
      const { moduleSpecifier } = declaracion as { moduleSpecifier?: Node };
      if (esLiteral(moduleSpecifier) && moduleSpecifier.text === PAQUETE) nombres.add(nodo.name.text);
    }
    if (esImportDinamico(nodo)) {
      const { parent } = envoltorio(nodo);
      if (isVariableDeclaration(parent) && isIdentifier(parent.name)) nombres.add(parent.name.text);
    }
    nodo.forEachChild(visitar);
  };
  visitar(arbol);
  return nombres;
}

/**
 * Si `nodo` es un uso del espacio de nombres de `@crm/auditoria` que no es leer una propiedad por su nombre: sin el
 * nombre escrito, `Object.values(a)`, `a[k]` o una copia llegan a `historialDelModulo` sin que el test lo vea.
 */
function esUsoOpacoDelEspacio(nodo: Node, espacios: Set<string>): boolean {
  if (esImportDinamico(nodo)) {
    const externo = envoltorio(nodo);
    const { parent } = externo;
    // `import(...).then((m) => …)` entrega el espacio de nombres entero a una función: se trata como opaco.
    if (isPropertyAccessExpression(parent) && parent.expression === externo) return parent.name.text === "then";
    if (isVariableDeclaration(parent) && isIdentifier(parent.name)) return false;
    // `const { auditar } = await import(...)`: se admite sin claves computadas ni resto (el nombre queda escrito).
    if (isVariableDeclaration(parent) && isObjectBindingPattern(parent.name)) {
      return parent.name.elements.some(
        (e) =>
          !isBindingElement(e) || e.dotDotDotToken !== undefined || (e.propertyName && !isIdentifier(e.propertyName)),
      );
    }
    return true;
  }
  if (!isIdentifier(nodo) || !espacios.has(nodo.text)) return false;
  const { parent } = nodo;
  if (isNamespaceImport(parent)) return false;
  if (isVariableDeclaration(parent) && parent.name === nodo) return false;
  if (isPropertyAccessExpression(parent) && parent.expression === nodo) return false;
  if (isQualifiedName(parent) && parent.left === nodo) return false;
  // Un `.x` de otro objeto que se llama igual (`otro.a`) no es el espacio de nombres.
  if (isPropertyAccessExpression(parent) && parent.name === nodo) return false;
  return true;
}

/** `export * from "@crm/auditoria"` (o `export * as x`): reexporta `historialDelModulo` sin nombrarlo. */
function esExportTodo(nodo: Node): boolean {
  if (!isExportDeclaration(nodo)) return false;
  const { exportClause, moduleSpecifier } = nodo;
  const todo = exportClause === undefined || exportClause.kind === SyntaxKind.NamespaceExport;
  return todo && esLiteral(moduleSpecifier) && moduleSpecifier.text === PAQUETE;
}

/** Los usos de `historialDelModulo` en `arbol` que no son una llamada con el nombre de `modulo`. */
function usosAjenosDelArbol(arbol: SourceFile, modulo: string | null): string[] {
  const ajenos: string[] = [];
  const espacios = espaciosDeNombres(arbol);
  const anotar = (nodo: Node, contexto: Node) => {
    const { line } = arbol.getLineAndCharacterOfPosition(nodo.getStart(arbol));
    ajenos.push(`línea ${line + 1}: ${arbol.text.slice(contexto.getStart(arbol), contexto.end).slice(0, 80)}`);
  };
  const visitar = (nodo: Node): void => {
    // Cualquier mención: identificador (llamada, alias, valor, desestructuración, propiedad) o literal con el
    // nombre (acceso computado `x["historialDelModulo"]`, una clave armada aparte).
    if ((isIdentifier(nodo) || esLiteral(nodo)) && nodo.text === NOMBRE) {
      const { parent } = nodo;
      // `import { historialDelModulo } from "@crm/auditoria"`, sin alias, se acepta en un módulo: lo que se
      // controla es la llamada. En `apps/` (sin módulo) no.
      const importSinAlias = modulo !== null && isIdentifier(nodo) && isImportSpecifier(parent) && !parent.propertyName;
      if (!importSinAlias && !(isIdentifier(nodo) && esLlamadaPropia(nodo, modulo))) anotar(nodo, parent);
    } else if (esExportTodo(nodo)) {
      anotar(nodo, nodo);
    } else if (esUsoOpacoDelEspacio(nodo, espacios)) {
      anotar(nodo, envoltorio(nodo).parent);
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
function usosAjenosDe(modulo: string | null, texto: string, extension = ".ts"): string[] {
  return usosAjenos([{ ruta: `caso${extension}`, modulo, texto }]).get(`caso${extension}`) ?? [];
}

function archivosFuente(carpeta: string): string[] {
  let entradas: string[];
  try {
    entradas = readdirSync(carpeta, { recursive: true, encoding: "utf8" });
  } catch {
    return [];
  }
  return entradas
    .filter((ruta) => EXTENSIONES.has(extname(ruta)) && !ruta.split(sep).some((parte) => IGNORADAS.has(parte)))
    .map((ruta) => join(carpeta, ruta));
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

  it("REQ-PLA-003: un nombre armado en tiempo de ejecución (variable, plantilla, concatenación) se detecta", () => {
    expect(usosAjenosDe("sucesos", 'const m = "sucesos"; const h = historialDelModulo(m);')).toHaveLength(1);
    expect(usosAjenosDe("sucesos", "const h = historialDelModulo(`$" + "{modulo}`);")).toHaveLength(1);
    expect(usosAjenosDe("sucesos", 'const h = historialDelModulo("suc" + "esos");')).toHaveLength(1);
    expect(usosAjenosDe("sucesos", 'const h = historialDelModulo(("sucesos"));')).toHaveLength(1);
    expect(usosAjenosDe("sucesos", 'const h = historialDelModulo(...["sucesos"]);')).toHaveLength(1);
    expect(usosAjenosDe("sucesos", "const h = historialDelModulo(String.raw`bienes`);")).toHaveLength(1);
    // El nombre de la función armado aparte, sobre un espacio de nombres o sobre el import dinámico.
    const armado = 'import * as a from "@crm/auditoria"; const h = a["historial" + "DelModulo"]("bienes");';
    expect(usosAjenosDe("sucesos", armado)).toHaveLength(1);
    const dinamico = 'const h = (await import("@crm/auditoria"))[`historial$' + '{"Del"}Modulo`]("bienes");';
    expect(usosAjenosDe("sucesos", dinamico)).toHaveLength(1);
  });

  it("REQ-PLA-003: un export * de @crm/auditoria desde un módulo se detecta", () => {
    expect(usosAjenosDe("sucesos", 'export * from "@crm/auditoria";')).toHaveLength(1);
    expect(usosAjenosDe("sucesos", "export * from '@crm/auditoria';")).toHaveLength(1);
    expect(usosAjenosDe("sucesos", 'export * as auditoria from "@crm/auditoria";')).toHaveLength(1);
    expect(usosAjenosDe("sucesos", 'export * from "./dominio/index.ts";')).toEqual([]);
    expect(usosAjenosDe("sucesos", 'export { auditar } from "@crm/auditoria";')).toEqual([]);
  });

  it("REQ-PLA-003: Object.values, Object.entries o un índice sobre el espacio de nombres de @crm/auditoria se detectan", () => {
    const ns = 'import * as a from "@crm/auditoria";';
    expect(usosAjenosDe("sucesos", `${ns} const fs = Object.values(a);`)).toHaveLength(1);
    expect(usosAjenosDe("sucesos", `${ns} for (const [k, f] of Object.entries(a)) f;`)).toHaveLength(1);
    expect(usosAjenosDe("sucesos", `${ns} const k = "x"; const f = a[k];`)).toHaveLength(1);
    expect(usosAjenosDe("sucesos", `${ns} const f = a["auditar"];`)).toHaveLength(1);
    expect(usosAjenosDe("sucesos", `${ns} const copia = { ...a };`)).toHaveLength(1);
    expect(usosAjenosDe("sucesos", `${ns} usar(a);`)).toHaveLength(1);
    expect(usosAjenosDe("sucesos", `${ns} const b = a; b.historialDelModulo;`)).toHaveLength(2);
    // Lo mismo con el import dinámico, asignado o directo, y con su desestructuración computada o con resto.
    const dinamico = 'const a = await import("@crm/auditoria");';
    expect(usosAjenosDe("sucesos", `${dinamico} Object.values(a);`)).toHaveLength(1);
    expect(usosAjenosDe("sucesos", 'Object.values(await import("@crm/auditoria"));')).toHaveLength(1);
    expect(usosAjenosDe("sucesos", 'import("@crm/auditoria").then((m) => Object.values(m));')).toHaveLength(1);
    expect(
      usosAjenosDe("sucesos", 'const { auditar } = require("@crm/auditoria"); const t = require("@crm/auditoria");'),
    ).toEqual([]);
    expect(usosAjenosDe("sucesos", 'Object.values(require("@crm/auditoria"));')).toHaveLength(1);
    expect(usosAjenosDe("sucesos", 'const { [k]: f } = await import("@crm/auditoria");')).toHaveLength(1);
    expect(usosAjenosDe("sucesos", 'const { auditar, ...resto } = await import("@crm/auditoria");')).toHaveLength(1);
    // El uso normal del espacio de nombres sigue permitido: propiedades por nombre y tipos.
    expect(
      usosAjenosDe("sucesos", `${ns} a.auditar(trx, entrada); const h = a.historialDelModulo("sucesos");`),
    ).toEqual([]);
    expect(usosAjenosDe("sucesos", `${ns} let x: a.Anclaje;`)).toEqual([]);
    expect(usosAjenosDe("sucesos", `${dinamico} await a.auditar(trx, entrada);`)).toEqual([]);
    expect(usosAjenosDe("sucesos", 'const { auditar } = await import("@crm/auditoria");')).toEqual([]);
    // Otro paquete no es @crm/auditoria.
    expect(usosAjenosDe("sucesos", 'import * as n from "@crm/nucleo"; Object.values(n);')).toEqual([]);
  });

  it("REQ-PLA-003: en apps/ (sin módulo propio) no se admite ningún uso", () => {
    expect(usosAjenosDe(null, 'const h = historialDelModulo("sucesos");')).toHaveLength(1);
    expect(usosAjenosDe(null, 'import { historialDelModulo } from "@crm/auditoria";')).toHaveLength(1);
    expect(usosAjenosDe(null, 'import * as a from "@crm/auditoria"; a.historialDelModulo("api");')).toHaveLength(1);
    expect(usosAjenosDe(null, 'export * from "@crm/auditoria";')).toHaveLength(1);
    expect(usosAjenosDe(null, 'import { auditar } from "@crm/auditoria"; auditar(trx, entrada);')).toEqual([]);
  });

  it("REQ-PLA-003: ningún archivo de apps/ arma el historial", () => {
    const archivos = readdirSync(join(raiz, "apps"), { withFileTypes: true })
      .filter((d) => d.isDirectory())
      .flatMap(({ name }) =>
        archivosFuente(join(raiz, "apps", name)).map((ruta) => ({
          ruta: relative(raiz, ruta),
          modulo: null,
          texto: readFileSync(ruta, "utf8"),
        })),
      );
    expect(archivos.length).toBeGreaterThan(0);
    expect(archivos.some((a) => a.ruta.includes("node_modules"))).toBe(false);
    const ajenos = [...usosAjenos(archivos)].flatMap(([ruta, usos]) => usos.map((uso) => `${ruta}: ${uso}`));
    expect(ajenos).toEqual([]);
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
