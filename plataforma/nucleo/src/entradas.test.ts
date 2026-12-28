// Las pantallas no importan `@crm/nucleo`: su entrada principal ya lleva `node:crypto`, por los ids, y la página falla al
// cargar (ADR 0010). Este control evita que sume otros módulos de Node: lo que los necesita va en una entrada aparte
// (T1-537).
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import paquete from "../package.json" with { type: "json" };

const IMPORTACION =
  /^\s*(?:import|export)\s+(?:[^"'=(;]*?\sfrom\s+)?["']([^"']+)["']|import\(\s*["']([^"']+)["']\s*\)/gm;

/** Los módulos de afuera del paquete que alcanza una entrada, siguiendo las rutas relativas. */
function externosDe(entrada: string): string[] {
  const pendientes = [path.resolve(import.meta.dirname, "..", entrada)];
  const vistos = new Set<string>();
  const externos = new Set<string>();
  for (let archivo = pendientes.pop(); archivo; archivo = pendientes.pop()) {
    if (vistos.has(archivo)) continue;
    vistos.add(archivo);
    for (const m of readFileSync(archivo, "utf8").matchAll(IMPORTACION)) {
      const destino = m[1] ?? m[2] ?? "";
      if (destino.startsWith(".")) pendientes.push(path.resolve(path.dirname(archivo), destino));
      else externos.add(destino);
    }
  }
  return [...externos].sort();
}

describe("entradas de @crm/nucleo", () => {
  it("la principal no suma módulos de Node: solo node:crypto, que ya usan los ids", () => {
    expect(externosDe(paquete.exports["."])).toEqual(["node:crypto"]);
  });

  it("la de los errores en registros lleva los suyos, aparte", () => {
    expect(externosDe(paquete.exports["./errores-en-registros"])).toEqual(["node:dns", "node:util"]);
  });
});
