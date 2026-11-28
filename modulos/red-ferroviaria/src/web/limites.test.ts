import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

// Las pantallas corren en el navegador: del resto del módulo solo importan tipos. Un valor de `../dominio/` o
// `../contratos.ts` arrastra `@crm/nucleo`, que usa `node:crypto` y rompe la página al cargarla (Vite lo externaliza).
// Los tests de componentes corren en Node y no lo verían: por eso este control.
const CARPETA = import.meta.dirname;
const PERMITIDOS = ["@crm/ui", "react", "react-dom", "@tanstack/react-query", "lucide-react"];

const deLaWeb = readdirSync(CARPETA).filter(
  (archivo) => /\.(ts|tsx)$/.test(archivo) && !/\.test\.(ts|tsx)$/.test(archivo) && !archivo.includes("test-utils"),
);

/** Los `import` y `export … from` que traen valores (no `import type`), con su origen. */
function importsDeValores(codigo: string): string[] {
  const origenes: string[] = [];
  for (const m of codigo.matchAll(/^(?:import|export)\s+(type\s+)?([\s\S]*?)\s*from\s+"([^"]+)";/gm)) {
    const [, soloTipos, lista = "", origen = ""] = m;
    if (soloTipos) continue;
    // `import { type A, type B }`: solo tipos aunque la palabra vaya adentro.
    const nombres = lista
      .replace(/[{}]/g, "")
      .split(",")
      .map((n) => n.trim())
      .filter(Boolean);
    if (lista.startsWith("{") && nombres.every((n) => n.startsWith("type "))) continue;
    origenes.push(origen);
  }
  for (const m of codigo.matchAll(/^import\s+"([^"]+)";/gm)) if (m[1]) origenes.push(m[1]);
  return origenes;
}

describe("las pantallas de la red se pueden cargar en el navegador", () => {
  it("solo importan valores de @crm/ui, React, TanStack Query y de la misma carpeta", () => {
    expect(deLaWeb.length).toBeGreaterThan(0);
    const prohibidos = deLaWeb.flatMap((archivo) =>
      importsDeValores(readFileSync(path.join(CARPETA, archivo), "utf8"))
        .filter((origen) => !origen.startsWith("./") && !PERMITIDOS.includes(origen))
        .map((origen) => `${archivo}: ${origen}`),
    );
    expect(prohibidos).toEqual([]);
  });

  it("el control ve un import de valores del dominio y deja pasar los de solo tipos", () => {
    expect(importsDeValores('import { normalizarKm } from "../dominio/km.ts";')).toEqual(["../dominio/km.ts"]);
    expect(importsDeValores('import type { Via } from "../dominio/capas.ts";')).toEqual([]);
    expect(importsDeValores('import { type A, type B } from "../contratos.ts";')).toEqual([]);
    expect(importsDeValores('import "./red.css";')).toEqual(["./red.css"]);
  });
});
