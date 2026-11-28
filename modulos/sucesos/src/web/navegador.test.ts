// Las pantallas corren en el navegador: lo que importan (y lo que importa eso, dentro del módulo) no puede arrastrar
// módulos de Node ni paquetes del servidor. `@crm/nucleo`, por ejemplo, genera ids con `node:crypto`, y Vite lo deja
// afuera del bundle: la pantalla falla al cargar (ADR 0010). De otros paquetes, solo `@crm/ui`.
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const WEB = import.meta.dirname;
const IMPORTACION =
  /^\s*(?:import|export)\s[^"']*?from\s+["']([^"']+)["']|^\s*import\s+["']([^"']+)["']|import\(\s*["']([^"']+)["']\s*\)/gm;
const PERMITIDOS = /^(?:@crm\/ui|react|react-dom|react\/jsx-runtime|@tanstack\/react-query)$/;

/** Lo que importa cada archivo alcanzable desde las pantallas (sin los tests), siguiendo las rutas relativas. */
function importacionesExternas(): { archivo: string; importa: string }[] {
  const pendientes = readdirSync(WEB)
    .filter((n) => /\.tsx?$/.test(n) && !/\.test(?:-utils)?\.tsx?$/.test(n))
    .map((n) => path.join(WEB, n));
  const vistos = new Set<string>();
  const externas: { archivo: string; importa: string }[] = [];
  while (pendientes.length > 0) {
    const archivo = pendientes.pop() as string;
    if (vistos.has(archivo)) continue;
    vistos.add(archivo);
    for (const m of readFileSync(archivo, "utf8").matchAll(IMPORTACION)) {
      const destino = m[1] ?? m[2] ?? m[3] ?? "";
      if (destino.startsWith(".")) {
        if (!destino.endsWith(".css")) pendientes.push(path.resolve(path.dirname(archivo), destino));
      } else {
        externas.push({ archivo: path.relative(WEB, archivo), importa: destino });
      }
    }
  }
  return externas;
}

describe("el código de las pantallas corre en el navegador", () => {
  it("no arrastra módulos de Node ni paquetes del servidor (solo @crm/ui, React y TanStack Query)", () => {
    const externas = importacionesExternas();
    expect(externas.length).toBeGreaterThan(0);
    expect(externas.filter((e) => !PERMITIDOS.test(e.importa))).toEqual([]);
  });
});
