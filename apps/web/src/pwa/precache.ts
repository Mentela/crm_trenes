// Lo que arma el build para el service worker (T1-68): la lista de la cáscara y su versión. Lo usa el plugin de
// vite.config.ts; corre en Node al construir, nunca en el navegador.

import { createHash } from "node:crypto";

/** El worker no se guarda a sí mismo; los mapas de fuente no hacen falta para abrir sin conexión. */
const FUERA_DE_LA_CASCARA = [/^sw\.js$/, /\.map$/];

/**
 * De los archivos que salen del build (rutas relativas a dist/, con los de public/) a las rutas que guarda el worker.
 * index.html se guarda como «/»: es la cáscara que abre cualquier navegación.
 */
export function rutasDePrecache(archivos: readonly string[]): string[] {
  return archivos
    .filter((a) => !FUERA_DE_LA_CASCARA.some((re) => re.test(a)))
    .map((a) => (a === "index.html" ? "/" : `/${a}`))
    .sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
}

/** Huella del contenido de la versión: otra versión si cambia cualquier archivo, sin importar el orden. */
export function versionDe(archivos: readonly { nombre: string; contenido: string | Uint8Array }[]): string {
  const hash = createHash("sha256");
  for (const { nombre, contenido } of [...archivos].sort((a, b) => (a.nombre < b.nombre ? -1 : 1))) {
    const datos = typeof contenido === "string" ? Buffer.from(contenido) : Buffer.from(contenido);
    // Nombre y largo delante del contenido: mover bytes de un archivo a otro también cambia la huella.
    hash.update(`${nombre}\0${datos.length}\0`);
    hash.update(datos);
  }
  return hash.digest("hex").slice(0, 16);
}

/**
 * La línea que se antepone a sw.js: declara la versión y la lista como JSON. Cambia con cada versión, y por eso el
 * navegador ve un sw.js distinto y baja la versión nueva.
 */
export function codigoDeLaVersion(version: string, archivos: readonly string[]): string {
  return `self.__CRM_PWA__=${JSON.stringify({ version, archivos })};\n`;
}
