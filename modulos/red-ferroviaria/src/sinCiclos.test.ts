// ADR 0009 §3: red ferroviaria es maestro y nunca importa a los módulos transaccionales que la consultan. A los hechos
// de sucesos (el cierre de un cruce irregular, REQ-RED-014) se suscribe por el nombre del evento, sin sus contratos.
// Hasta que `herramientas/limites.mjs` controle los ciclos, lo controla este test.
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { describe, expect, it } from "vitest";

const MODULO = path.resolve(import.meta.dirname, "..");
/** Los paquetes que importan `@crm/red-ferroviaria/contratos`: importarlos de vuelta cerraría un ciclo. */
const CONSUMIDORES = ["sucesos", "bienes", "ambiente", "peaje", "trafico"];

async function archivosDe(carpeta: string): Promise<string[]> {
  const entradas = await readdir(carpeta, { withFileTypes: true });
  const anidados = await Promise.all(
    entradas
      .filter((e) => e.name !== "node_modules")
      .map((e) => (e.isDirectory() ? archivosDe(path.join(carpeta, e.name)) : [path.join(carpeta, e.name)])),
  );
  return anidados.flat();
}

describe("red ferroviaria sin ciclos", () => {
  it("REQ-RED-014: el paquete no importa @crm/sucesos ni a ningún consumidor, en ninguna forma", async () => {
    const paquete = JSON.parse(await readFile(path.join(MODULO, "package.json"), "utf8")) as Record<string, unknown>;
    const dependencias = ["dependencies", "devDependencies", "peerDependencies"].flatMap((clave) =>
      Object.keys((paquete[clave] as Record<string, string> | undefined) ?? {}),
    );
    const prohibidos = CONSUMIDORES.map((m) => ["@crm", m].join("/"));
    expect(dependencias.filter((d) => prohibidos.includes(d))).toEqual([]);

    // Un especificador entre comillas: `import`, `import type`, `export … from`, `import()` y `require()`.
    const especificador = new RegExp(`["'\`](${prohibidos.join("|")})(/[^"'\`]*)?["'\`]`);
    const fuentes = (await archivosDe(path.join(MODULO, "src"))).filter((f) => /\.(ts|tsx|js|mjs)$/.test(f));
    expect(fuentes.length).toBeGreaterThan(10);
    const conImport: string[] = [];
    for (const archivo of fuentes) {
      if (especificador.test(await readFile(archivo, "utf8"))) conImport.push(path.relative(MODULO, archivo));
    }
    expect(conImport).toEqual([]);
  });
});
