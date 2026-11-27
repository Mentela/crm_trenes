// Verifica los límites entre módulos (ADR 0001): imports permitidos, tablas de otro esquema y que cada
// paquete tenga su script de typecheck. Sale con código 1 si encuentra violaciones.
import { readFileSync } from "node:fs";
import path from "node:path";
import {
  ciclosEntrePaquetes,
  EXTENSIONES_CODIGO,
  importsDe,
  listarArchivos,
  paquetesDelWorkspace,
  raiz,
  violacionesDeContratos,
  violacionesDeEsquema,
  violacionesDeImport,
} from "./lib.mjs";

const paquetes = paquetesDelWorkspace();
const violaciones = [];
const aristas = new Map(paquetes.map((p) => [p.nombre, new Set()]));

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
      // ADR 0010: la sesión (cliente global, token, cierre) solo la arma apps/web; un módulo que la importe
      // podría reemplazar el cliente de toda la web.
      if (/^@crm\/ui\/sesion(\/|$)/.test(especificador) && !["apps/web", "plataforma/ui"].includes(paquete.carpeta)) {
        violaciones.push(`${archivo}: importa ${especificador}, que solo puede usar apps/web (ADR 0010)`);
      }
      violaciones.push(...violacionesDeContratos({ archivo, especificador, paquete }));
      const destino = especificador.startsWith("@crm/") ? `@crm/${especificador.split("/")[1]}` : null;
      if (destino && destino !== paquete.nombre && aristas.has(destino)) aristas.get(paquete.nombre).add(destino);
    }
  }
}

for (const ciclo of ciclosEntrePaquetes(aristas)) violaciones.push(`ciclo entre paquetes: ${ciclo} (ADR 0009)`);

if (violaciones.length) {
  console.error(`límites: ${violaciones.length} violación(es)\n${violaciones.map((v) => `  - ${v}`).join("\n")}`);
  process.exit(1);
}
console.log(`límites: ok (${paquetes.length} paquetes)`);
