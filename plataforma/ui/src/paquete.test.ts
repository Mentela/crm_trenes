// Lo que el paquete promete hacia afuera (ADR 0010) y que `pnpm limites` no ve: no conoce el cliente OIDC, la entrada
// pública no expone el token y comparte React con la web.

import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const carpetaSrc = import.meta.dirname;
const carpetaPaquete = path.resolve(carpetaSrc, "..");

function archivosDeCodigo(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const ruta = path.join(dir, e.name);
    if (e.isDirectory()) return archivosDeCodigo(ruta);
    return /\.(tsx?|mts|cts|jsx?|mjs|cjs)$/.test(e.name) ? [ruta] : [];
  });
}

// El nombre se arma para que este mismo archivo no lo contenga como especificador.
const OIDC = ["oidc", "client", "ts"].join("-");
/** Un especificador de módulo entre comillas: import, export … from, import() o require(). */
const IMPORTA_OIDC = new RegExp(String.raw`(?:from|import|require)\s*\(?\s*["'\`]${OIDC}(?:/[^"'\`]*)?["'\`]`);

const leerJson = (ruta: string) => JSON.parse(readFileSync(ruta, "utf8")) as Record<string, Record<string, string>>;

describe("límites de @crm/ui", () => {
  it("ningún archivo de src importa oidc-client-ts: la sesión OIDC con Keycloak es de apps/web", () => {
    const archivos = archivosDeCodigo(carpetaSrc);
    expect(archivos.length).toBeGreaterThan(20);
    const infractores = archivos.filter((ruta) => IMPORTA_OIDC.test(readFileSync(ruta, "utf8")));
    expect(infractores.map((r) => path.relative(carpetaSrc, r))).toEqual([]);
  });

  it("el control de oidc-client-ts reconoce todas las formas de importar", () => {
    for (const codigo of [
      `import { UserManager } from "${OIDC}";`,
      `import type { User } from '${OIDC}';`,
      `export * from "${OIDC}";`,
      `import "${OIDC}";`,
      `const m = await import("${OIDC}/dist");`,
      `const m = require("${OIDC}");`,
    ]) {
      expect(IMPORTA_OIDC.test(codigo), codigo).toBe(true);
    }
    expect(IMPORTA_OIDC.test(`// la sesión de apps/web usa ${OIDC}`)).toBe(false);
  });

  it("la entrada pública no expone el token ni cómo conectar la sesión; eso es de @crm/ui/sesion", async () => {
    const publico = await import("./index.ts");
    for (const nombre of ["conectarSesion", "crearClienteHttp", "esRutaDeLaApi", "token", "tokenDeAcceso"]) {
      expect(Object.keys(publico), nombre).not.toContain(nombre);
    }
    expect(typeof publico.pedir).toBe("function");
    // Los tipos no existen en ejecución: el índice tampoco nombra el tipo de la sesión con token.
    expect(readFileSync(path.join(carpetaSrc, "index.ts"), "utf8")).not.toMatch(/SesionDelCliente|token\(/);

    const sesion = await import("./sesion.ts");
    expect(Object.keys(sesion).sort()).toEqual(["conectarSesion", "crearClienteHttp", "esRutaDeLaApi"]);
  });

  it("dos entradas: . (pantallas) y ./sesion (solo apps/web)", () => {
    expect(leerJson(path.join(carpetaPaquete, "package.json")).exports).toEqual({
      ".": "./src/index.ts",
      "./sesion": "./src/sesion.ts",
    });
  });

  it("React, React DOM y TanStack Query son peerDependencies con la misma versión que apps/web", () => {
    const ui = leerJson(path.join(carpetaPaquete, "package.json"));
    const web = leerJson(path.resolve(carpetaPaquete, "../../apps/web/package.json"));
    for (const nombre of ["react", "react-dom", "@tanstack/react-query"]) {
      expect(ui.peerDependencies?.[nombre], nombre).toBe(web.dependencies?.[nombre]);
      expect(ui.dependencies?.[nombre], nombre).toBeUndefined();
    }
  });
});
