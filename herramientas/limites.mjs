// Verifica los límites entre módulos (ADR 0001). Sale con código 1 si encuentra violaciones.
import { readFileSync } from "node:fs";
import path from "node:path";
import { importsDe, listarArchivos, paquetesDelWorkspace, raiz, violacionesDeImport } from "./lib.mjs";

const paquetes = paquetesDelWorkspace();
const violaciones = [];

for (const paquete of paquetes) {
  const archivos = listarArchivos(path.join(raiz, paquete.carpeta), (r) => /\.(ts|tsx|mts|js|mjs)$/.test(r));
  for (const ruta of archivos) {
    const archivo = path.relative(raiz, ruta).split(path.sep).join("/");
    for (const especificador of importsDe(readFileSync(ruta, "utf8"))) {
      violaciones.push(...violacionesDeImport({ archivo, especificador, paquete, paquetes }));
    }
  }
}

if (violaciones.length) {
  console.error(`límites: ${violaciones.length} violación(es)\n${violaciones.map((v) => `  - ${v}`).join("\n")}`);
  process.exit(1);
}
console.log(`límites: ok (${paquetes.length} paquetes)`);
