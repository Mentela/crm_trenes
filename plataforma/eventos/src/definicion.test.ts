import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { eventoExterno } from "@crm/eventos/definicion";
import { describe, expect, it } from "vitest";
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
  /** El contrato de un módulo, o el archivo de su dominio que el contrato reexporta (como exportación). */
  const DEFINICIONES = /^modulos\/[a-z-]+\/src\/(contratos|dominio\/eventos)\.ts$/;
  const IMPORTA = /["']@crm\/eventos\/definicion["']/;

  it("REQ-PLA-004: solo la definición de los eventos de un módulo puede declararlos externos, no quien publica", async () => {
    const raiz = path.resolve(import.meta.dirname, "../../..");
    const fuera: string[] = [];
    let leidos = 0;
    for (const grupo of ["apps", "plataforma", "modulos"]) {
      for (const paquete of await readdir(path.join(raiz, grupo))) {
        const archivos = await readdir(path.join(raiz, grupo, paquete, "src"), { recursive: true }).catch(() => []);
        for (const archivo of archivos) {
          if (!/\.tsx?$/.test(archivo) || /\.test(-utils)?\.tsx?$/.test(archivo)) continue;
          const ruta = [grupo, paquete, "src", ...archivo.split(path.sep)].join("/");
          leidos++;
          if (IMPORTA.test(await readFile(path.join(raiz, ruta), "utf8")) && !DEFINICIONES.test(ruta)) fuera.push(ruta);
        }
      }
    }
    expect(leidos).toBeGreaterThan(100);
    expect(fuera).toEqual([]);
  });

  it("REQ-PLA-004: el control anterior reconoce el import y los archivos donde se admite", () => {
    expect(IMPORTA.test('import { eventoExterno } from "@crm/eventos/definicion";')).toBe(true);
    expect(DEFINICIONES.test("modulos/sucesos/src/contratos.ts")).toBe(true);
    expect(DEFINICIONES.test("modulos/exportacion/src/dominio/eventos.ts")).toBe(true);
    expect(DEFINICIONES.test("modulos/sucesos/src/aplicacion/avisos.ts")).toBe(false);
    expect(DEFINICIONES.test("apps/worker/src/worker.ts")).toBe(false);
  });
});
