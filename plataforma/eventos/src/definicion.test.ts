import { readFile } from "node:fs/promises";
import path from "node:path";
import { eventoExterno } from "@crm/eventos/definicion";
import { describe, expect, it } from "vitest";
import { DEFINICIONES, problemasDeDeclaracion, problemasDelRepo } from "./declaraciones.test-utils.ts";
import { motivoDeExterno } from "./definicion.ts";

describe("eventoExterno", () => {
  it("REQ-PLA-004: devuelve solo el tipo y la versión, inalterables, y guarda el motivo aparte", () => {
    const definicion = eventoExterno({ tipo: "a.presentado", version: 2, motivo: "  Lo pide el pliego  " });
    expect(definicion).toEqual({ tipo: "a.presentado", version: 2 });
    expect(Object.isFrozen(definicion)).toBe(true);
    expect(motivoDeExterno("a.presentado", 2)).toBe("Lo pide el pliego");
    expect(motivoDeExterno("a.presentado", 1)).toBeUndefined();
    expect(motivoDeExterno("a.otro", 2)).toBeUndefined();
  });

  it.each([
    ["sin motivo", { tipo: "a.b", version: 1, motivo: "  " }],
    ["con el motivo ausente", { tipo: "a.b", version: 1 }],
    ["con un filtro en lugar de un tipo", { tipo: "a.*", version: 1, motivo: "x" }],
    ["con una versión inválida", { tipo: "a.b", version: 0, motivo: "x" }],
    ["con una versión con decimales", { tipo: "a.b", version: 1.5, motivo: "x" }],
    ["con una versión que no es un número", { tipo: "a.b", version: Number.NaN, motivo: "x" }],
  ])("REQ-PLA-004: %s no se puede declarar", (_caso, declaracion) => {
    expect(() => eventoExterno(declaracion as Parameters<typeof eventoExterno>[0])).toThrow(/externo/);
    expect(motivoDeExterno("a.b", 1)).toBeUndefined();
  });

  it("REQ-PLA-004: declarar dos veces lo mismo no cambia nada; con otro motivo, falla", () => {
    eventoExterno({ tipo: "a.repetido", version: 1, motivo: "uno" });
    eventoExterno({ tipo: "a.repetido", version: 1, motivo: "uno" });
    expect(() => eventoExterno({ tipo: "a.repetido", version: 1, motivo: "otro" })).toThrow(/ya está declarado/);
    expect(motivoDeExterno("a.repetido", 1)).toBe("uno");
  });
});

describe("dónde se declara", () => {
  const raiz = path.resolve(import.meta.dirname, "../../..");
  const IMPORT = 'import { eventoExterno } from "@crm/eventos/definicion";';
  const declara = (tipo: string) => `${IMPORT}
    export const EVENTOS = { uno: eventoExterno({ tipo: "${tipo}", version: 1, motivo: "Lo pide el pliego" }) } as const;`;
  const DEL_CONTRATO = "modulos/ambiente/src/contratos.ts";

  it("REQ-PLA-004: solo la definición de los eventos de un módulo puede declararlos externos, y solo los suyos", async () => {
    const { leidos, problemas } = await problemasDelRepo(raiz);
    expect(leidos.length).toBeGreaterThan(100);
    // Lee los contratos, el índice y lo que no está en src.
    expect(leidos).toEqual(
      expect.arrayContaining([DEL_CONTRATO, "plataforma/eventos/src/index.ts", "apps/web/vite.config.ts"]),
    );
    expect(problemas).toEqual([]);
  });

  it("REQ-PLA-004: el control anterior reconoce el import y los archivos donde se admite", () => {
    expect(problemasDeDeclaracion("apps/worker/src/worker.ts", IMPORT)).toHaveLength(1);
    expect(DEFINICIONES.test("modulos/sucesos/src/contratos.ts")).toBe(true);
    expect(DEFINICIONES.test("modulos/exportacion/src/dominio/eventos.ts")).toBe(true);
    expect(DEFINICIONES.test("modulos/sucesos/src/aplicacion/avisos.ts")).toBe(false);
    expect(DEFINICIONES.test("apps/worker/src/worker.ts")).toBe(false);
  });

  it("REQ-PLA-004: la declaración sale del paquete por una sola entrada", async () => {
    const { exports } = JSON.parse(await readFile(path.join(raiz, "plataforma/eventos/package.json"), "utf8")) as {
      exports: Record<string, string>;
    };
    const llegan = Object.entries(exports).filter(([entrada, destino]) =>
      /definicion|\*/.test(`${entrada} ${destino}`),
    );
    expect(llegan).toEqual([["./definicion", "./src/definicion.ts"]]);
  });

  it.each([
    [DEL_CONTRATO, "ambiente.licencia-presentada"],
    ["modulos/exportacion/src/dominio/eventos.ts", "exportacion.pedido-fallido"],
    ["modulos/red-ferroviaria/src/contratos.ts", "red-ferroviaria.acta-firmada"],
  ])("REQ-PLA-004: %s puede declarar %s, que es suyo", (archivo, tipo) => {
    expect(problemasDeDeclaracion(archivo, declara(tipo))).toEqual([]);
  });

  it.each([
    ["ambiente", "sucesos.suceso-actualizado"],
    ["bienes", "bienes-raices.alta"],
    ["bienes-raices", "bienes.alta"],
    ["ambiente", "ambiente"],
    ["ambiente", "Ambiente.alta"],
  ])("REQ-PLA-004: %s no puede declarar externo %s: el prefijo no es su carpeta", (modulo, tipo) => {
    expect(problemasDeDeclaracion(`modulos/${modulo}/src/contratos.ts`, declara(tipo))).toEqual([
      `modulos/${modulo}/src/contratos.ts: ${modulo} declara externo ${tipo}, y solo puede declarar los suyos (${modulo}.…)`,
    ]);
  });

  it.each([
    ["el tipo en una constante", 'const t = "sucesos.x"; eventoExterno({ tipo: t, version: 1, motivo: "x" });'],
    ["el tipo abreviado", 'const tipo = "sucesos.x"; eventoExterno({ tipo, version: 1, motivo: "x" });'],
    // biome-ignore lint/suspicious/noTemplateCurlyInString: es el código de ejemplo que se analiza
    ["una plantilla", 'const m = "sucesos"; eventoExterno({ tipo: `${m}.x`, version: 1, motivo: "x" });'],
    ["la definición de otro", 'eventoExterno({ tipo: "ambiente.x", ...EVENTOS_DE_SUCESOS.alta, motivo: "x" });'],
    ["el tipo repetido", 'eventoExterno({ tipo: "ambiente.x", tipo: "sucesos.x", version: 1, motivo: "x" });'],
    ["una clave calculada", 'eventoExterno({ tipo: "ambiente.x", ["tipo"]: "sucesos.x", version: 1, motivo: "x" });'],
    ["un objeto armado antes", "eventoExterno(declaracion);"],
    ["los argumentos desplegados", "eventoExterno(...declaraciones);"],
    ["otro nombre", 'const e = eventoExterno; e({ tipo: "sucesos.x", version: 1, motivo: "x" });'],
    ["call", 'eventoExterno.call(null, { tipo: "sucesos.x", version: 1, motivo: "x" });'],
    ["una reexportación", "export { eventoExterno };"],
  ])("REQ-PLA-004: un contrato no puede esconder el tipo que declara con %s", (_caso, codigo) => {
    expect(problemasDeDeclaracion(DEL_CONTRATO, `${IMPORT}\n${codigo}`)).toEqual([
      expect.stringContaining("texto fijo"),
    ]);
  });

  it.each([
    ["un alias", 'import { eventoExterno as e } from "@crm/eventos/definicion";'],
    ["todo el espacio de nombres", 'import * as d from "@crm/eventos/definicion";'],
    ["import() dinámico", 'const d = await import("@crm/eventos/definicion");'],
    ["export *", 'export * from "@crm/eventos/definicion";'],
    ["una reexportación", 'export { eventoExterno } from "@crm/eventos/definicion";'],
    ["la ruta del archivo", 'import { eventoExterno } from "../../../plataforma/eventos/src/definicion.ts";'],
    ["la ruta por node_modules", 'import { eventoExterno } from "../node_modules/@crm/eventos/src/definicion.ts";'],
  ])("REQ-PLA-004: un contrato importa la declaración solo por su nombre, no con %s", (_caso, codigo) => {
    expect(problemasDeDeclaracion(DEL_CONTRATO, codigo)).toEqual([expect.stringContaining("solo se admite import")]);
  });

  const DE_APLICACION = "modulos/ambiente/src/aplicacion/avisos.ts";
  it.each([
    ["comillas simples", DE_APLICACION, "import { eventoExterno } from '@crm/eventos/definicion';"],
    ["comillas invertidas en un import()", DE_APLICACION, "const d = await import(`@crm/eventos/definicion`);"],
    ["un import() con espacios y comentarios", DE_APLICACION, 'import( /* x */ "@crm/eventos/definicion" );'],
    ["require", "apps/worker/src/x.cjs", 'const d = require("@crm/eventos/definicion");'],
    ["require con comillas invertidas", "apps/worker/src/x.cts", "const d = require(`@crm/eventos/definicion`);"],
    ["import = require", "apps/worker/src/x.cts", 'import d = require("@crm/eventos/definicion");'],
    ["createRequire", DE_APLICACION, 'createRequire(import.meta.url)("@crm/eventos/definicion");'],
    ["un .mts", "modulos/ambiente/src/contratos.mts", IMPORT],
    ["un .cts", "modulos/ambiente/src/contratos.cts", IMPORT],
    ["un .tsx", "modulos/ambiente/src/web/Aviso.tsx", `${IMPORT} export const A = () => <p>hola</p>;`],
    ["un export * de otro archivo", DE_APLICACION, 'export * from "@crm/eventos/definicion";'],
    // biome-ignore lint/suspicious/noTemplateCurlyInString: es el código de ejemplo que se analiza
    ["una ruta armada con una plantilla", DE_APLICACION, "await import(`@crm/eventos/${nombre}`);"],
    ["una ruta armada sumando", DE_APLICACION, 'await import("@crm/eventos/" + nombre);'],
    ["una letra escapada", DE_APLICACION, 'await import("@crm/eventos/\\x64efinicion");'],
    [
      "una ruta relativa por node_modules",
      "modulos/ambiente/src/avisos.ts",
      'import { eventoExterno } from "../node_modules/@crm/eventos/src/definicion.ts";',
    ],
    ["un archivo de plataforma/eventos/src", "plataforma/eventos/src/otro.ts", 'export * from "./definicion.ts";'],
    ["uno de una subcarpeta, sin extensión", "plataforma/eventos/src/a/b.ts", 'import "../definicion";'],
    ["export * en el índice", "plataforma/eventos/src/index.ts", 'export * from "./definicion.ts";'],
    [
      "export con nombre en el índice",
      "plataforma/eventos/src/index.ts",
      'export { eventoExterno } from "./definicion";',
    ],
    ["export * en otra entrada", "plataforma/eventos/src/entradaDeFallas.ts", 'export * from "./definicion.js";'],
  ])("REQ-PLA-004: fuera de un contrato la declaración no se importa: %s", (_caso, archivo, codigo) => {
    expect(problemasDeDeclaracion(archivo, codigo)).toEqual([
      `${archivo}: un evento externo se declara solo en el contrato de su módulo`,
    ]);
  });

  it("REQ-PLA-004: publicar.ts consulta la declaración y no la pasa", () => {
    const publicar = "plataforma/eventos/src/publicar.ts";
    expect(problemasDeDeclaracion(publicar, 'import { motivoDeExterno } from "./definicion.ts";')).toEqual([]);
    for (const codigo of [
      'export * from "./definicion.ts";',
      'import { eventoExterno } from "./definicion.ts";',
      'import { eventoExterno, motivoDeExterno } from "./definicion.ts";',
    ]) {
      expect(problemasDeDeclaracion(publicar, codigo), codigo).toHaveLength(1);
    }
  });

  it.each([
    ["un comentario de línea", '// import { eventoExterno } from "@crm/eventos/definicion";'],
    [
      "un comentario de bloque",
      '/** Ver `@crm/eventos/definicion` y export * from "./definicion.ts" */ export const a = 1;',
    ],
    ["las otras entradas", 'import { publicar } from "@crm/eventos"; import { sinBytes } from "@crm/eventos/fallas";'],
    ["otro archivo que se llama igual", 'import { x } from "./definicion.ts"; import y from "../definicion.ts";'],
  ])("REQ-PLA-004: %s no hace fallar el control", (_caso, codigo) => {
    expect(problemasDeDeclaracion(DE_APLICACION, codigo)).toEqual([]);
  });
});
