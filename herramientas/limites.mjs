// Verifica los límites entre módulos (ADR 0001): imports permitidos, tablas de otro esquema y que cada
// paquete tenga su script de typecheck. Sale con código 1 si encuentra violaciones.
import { readFileSync } from "node:fs";
import path from "node:path";
import {
  EXTENSIONES_CODIGO,
  importsDe,
  listarArchivos,
  paquetesDelWorkspace,
  raiz,
  violacionesDeEsquema,
  violacionesDeImport,
} from "./lib.mjs";

const paquetes = paquetesDelWorkspace();
const violaciones = [];

// pnpm también acepta package.yaml y package.json5: un paquete con esos manifiestos quedaría fuera de estos
// controles. El repo solo usa package.json.
for (const carpeta of ["apps", "plataforma", "modulos"]) {
  for (const ruta of listarArchivos(path.join(raiz, carpeta), (r) => /[\\/]package\.(yaml|yml|json5)$/i.test(r))) {
    violaciones.push(
      `${path.relative(raiz, ruta).split(path.sep).join("/")}: usá package.json, no otro formato de manifiesto`,
    );
  }
}

for (const paquete of paquetes) {
  if (!paquete.scripts.typecheck) violaciones.push(`${paquete.carpeta}/package.json: falta el script "typecheck"`);
  const archivos = listarArchivos(
    path.join(raiz, paquete.carpeta),
    (r) => EXTENSIONES_CODIGO.test(r) || r.endsWith(".sql"),
  );
  for (const ruta of archivos) {
    const archivo = path.relative(raiz, ruta).split(path.sep).join("/");
    const codigo = readFileSync(ruta, "utf8");
    violaciones.push(...violacionesDeEsquema({ archivo, codigo, paquete, paquetes }));
    if (archivo.endsWith(".sql")) continue;
    for (const especificador of importsDe(codigo)) {
      violaciones.push(...violacionesDeImport({ archivo, especificador, paquete, paquetes }));
    }
  }
}

if (violaciones.length) {
  console.error(`límites: ${violaciones.length} violación(es)\n${violaciones.map((v) => `  - ${v}`).join("\n")}`);
  process.exit(1);
}
console.log(`límites: ok (${paquetes.length} paquetes)`);
