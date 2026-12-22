// El paquete queda fuera de producción (T1-375): ningún otro lo tiene de dependencia, y el SQL está solo en base.ts.
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const RAIZ = path.resolve(import.meta.dirname, "../../..");
const leerJson = (ruta: string) => JSON.parse(readFileSync(path.join(RAIZ, ruta), "utf8"));

/** Los manifiestos de `apps/`, `plataforma/` y `modulos/`, salvo el de este paquete. */
const manifiestos = ["apps", "plataforma", "modulos"].flatMap((grupo) =>
  readdirSync(path.join(RAIZ, grupo), { withFileTypes: true })
    .filter((e) => e.isDirectory() && e.name !== "datos-de-prueba")
    .map((e) => `${grupo}/${e.name}/package.json`),
);

describe("el paquete de datos de prueba", () => {
  it.each(["apps/api/package.json", "apps/worker/package.json"])("%s no depende de él", (ruta) => {
    expect(readFileSync(path.join(RAIZ, ruta), "utf8")).not.toContain("datos-de-prueba");
  });

  it("ningún otro paquete lo arrastra a la imagen de producción", () => {
    expect(manifiestos).toContain("apps/api/package.json");
    for (const ruta of ["package.json", ...manifiestos]) {
      const { dependencies, devDependencies, optionalDependencies, peerDependencies } = leerJson(ruta);
      const todas = { ...dependencies, ...devDependencies, ...optionalDependencies, ...peerDependencies };
      expect(Object.keys(todas), ruta).not.toContain("@crm/datos-de-prueba");
    }
  });

  it("carga por las rutas: fuera de base.ts, que solo escribe la marca, ningún archivo tiene SQL ni usa la red directo", () => {
    const fuentes = readdirSync(import.meta.dirname).filter((f) => f.endsWith(".ts") && !f.endsWith(".test.ts"));
    expect(fuentes).toContain("sucesos.ts");
    for (const fuente of fuentes.filter((f) => f !== "base.ts")) {
      const codigo = readFileSync(path.join(import.meta.dirname, fuente), "utf8");
      expect(codigo, fuente).not.toMatch(/\.query\(|\bsql\b\s*[`<]|insertInto|updateTable|deleteFrom|@crm\/red"/);
    }
    const base = readFileSync(path.join(import.meta.dirname, "base.ts"), "utf8");
    const escrituras = base.match(/\b(insert into|update|delete from|truncate) [a-z_]+\.[a-z_]+/g);
    expect(escrituras).toEqual(["insert into datos_de_prueba.marca"]);
  });
});
