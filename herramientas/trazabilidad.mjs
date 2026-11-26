// Trazabilidad requisito → test (ADR 0006). Falla si un requisito en "hecho" no tiene un test que lo nombre
// en su título, si un test nombra un requisito que no existe, o si un requisito tiene un estado inválido.
// Cuenta solo archivos que corre un runner: *.test.{ts,tsx} (Vitest) y e2e/**/*.spec.ts (Playwright).
import { readFileSync } from "node:fs";
import path from "node:path";
import {
  ESTADOS_REQUISITO,
  esArchivoDeRequisitos,
  listarArchivos,
  parsearRequisitos,
  raiz,
  requisitosEnTests,
} from "./lib.mjs";

const requisitos = listarArchivos(path.join(raiz, "plan", "requisitos"), esArchivoDeRequisitos).flatMap((r) =>
  parsearRequisitos(readFileSync(r, "utf8"), path.relative(raiz, r)),
);
const existentes = new Set(requisitos.map((r) => r.id));

const esTestQueCorre = (r) => {
  const p = r.split(path.sep).join("/");
  // Lo mismo que corre Vitest (vitest.config.ts) y Playwright (e2e/**/*.spec.ts).
  return /\.test\.(ts|tsx)$/.test(p) || /\/e2e\/.*\.spec\.ts$/.test(p);
};
const nombrados = new Map();
for (const carpeta of ["apps", "plataforma", "modulos"]) {
  for (const ruta of listarArchivos(path.join(raiz, carpeta), esTestQueCorre)) {
    for (const id of requisitosEnTests(readFileSync(ruta, "utf8"))) {
      if (!nombrados.has(id)) nombrados.set(id, path.relative(raiz, ruta));
    }
  }
}

const errores = [];
const vistos = new Set();
for (const r of requisitos) {
  if (vistos.has(r.id)) errores.push(`${r.id} está definido más de una vez (${r.archivo})`);
  vistos.add(r.id);
  if (!ESTADOS_REQUISITO.includes(r.estado)) {
    errores.push(`${r.id} tiene estado "${r.estado}"; usá ${ESTADOS_REQUISITO.join(", ")}`);
  }
  if (r.estado === "hecho" && !nombrados.has(r.id)) errores.push(`${r.id} está "hecho" pero ningún test lo nombra`);
}
for (const [id, archivo] of nombrados) {
  if (!existentes.has(id)) errores.push(`${archivo} nombra ${id}, que no existe en plan/requisitos`);
}

const hechos = requisitos.filter((r) => r.estado === "hecho").length;
if (errores.length) {
  console.error(`trazabilidad: ${errores.length} problema(s)\n${errores.map((e) => `  - ${e}`).join("\n")}`);
  process.exit(1);
}
console.log(`trazabilidad: ok (${requisitos.length} requisitos, ${hechos} hechos, ${nombrados.size} con test)`);
