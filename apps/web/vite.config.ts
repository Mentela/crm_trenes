import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import react from "@vitejs/plugin-react";
import { build, defineConfig, type Plugin } from "vite";
import { codigoDeLaVersion, rutasDePrecache, versionDe } from "./src/pwa/precache.ts";

const API = process.env.API_URL ?? "http://127.0.0.1:4100";
const raiz = import.meta.dirname;

/** Los archivos de public/ (se copian tal cual a dist/), relativos a esa carpeta y con «/». */
function archivosPublicos(carpeta: string): { nombre: string; contenido: Uint8Array }[] {
  return readdirSync(carpeta, { recursive: true, withFileTypes: true })
    .filter((e) => e.isFile())
    .map((e) => {
      const completo = path.join(e.parentPath, e.name);
      return { nombre: path.relative(carpeta, completo).split(path.sep).join("/"), contenido: readFileSync(completo) };
    });
}

/**
 * Service worker de la PWA (T1-68, ADR 0005): al construir, empaqueta src/pwa/sw.ts aparte (un script clásico que no
 * comparte chunks con la página) y le antepone la versión y la lista de la cáscara: lo que salió del build más
 * public/. En desarrollo no hay worker (main.tsx solo lo registra en el build).
 */
function serviceWorker(): Plugin {
  let publico = "";
  return {
    name: "crm:service-worker",
    apply: "build",
    // Después de los plugins de Vite: así index.html ya está en el bundle cuando se arma la lista.
    enforce: "post",
    configResolved(config) {
      publico = config.publicDir;
    },
    async generateBundle(_opciones, bundle) {
      const delBuild = Object.values(bundle).map((salida) => ({
        nombre: salida.fileName,
        contenido: salida.type === "chunk" ? salida.code : salida.source,
      }));
      const archivos = [...delBuild, ...(publico ? archivosPublicos(publico) : [])];
      const version = versionDe(archivos);
      const resultado = await build({
        configFile: false,
        logLevel: "warn",
        build: {
          write: false,
          emptyOutDir: false,
          copyPublicDir: false,
          minify: true,
          rollupOptions: {
            input: path.resolve(raiz, "src/pwa/sw.ts"),
            output: { format: "iife", entryFileNames: "sw.js" },
          },
        },
      });
      const salidas = (Array.isArray(resultado) ? resultado : [resultado]).flatMap((r) =>
        "output" in r ? r.output : [],
      );
      const sw = salidas.find((s) => s.type === "chunk" && s.fileName === "sw.js");
      if (sw?.type !== "chunk") throw new Error("No se pudo construir el service worker (src/pwa/sw.ts)");
      const lista = rutasDePrecache(archivos.map((a) => a.nombre));
      this.emitFile({ type: "asset", fileName: "sw.js", source: codigoDeLaVersion(version, lista) + sw.code });
    },
  };
}

export default defineConfig({
  plugins: [react(), serviceWorker()],
  server: {
    port: 5173,
    // La API monta sus rutas en la raíz (/salud); la web las pide bajo /api para no chocar con sus rutas.
    proxy: { "/api": { target: API, rewrite: (ruta) => ruta.replace(/^\/api/, "") } },
  },
});
