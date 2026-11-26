// Trazabilidad requisito → test (ADR 0006). Falla si un requisito en "hecho" no tiene test que lo nombre
// o si un test nombra un requisito que no existe.
import { readFileSync } from "node:fs";
import path from "node:path";
import { listarArchivos, parsearRequisitos, REGEX_REQ, raiz } from "./lib.mjs";

const requisitos = listarArchivos(path.join(raiz, "plan", "requisitos"), (r) => /[A-Z]{2,4}\.md$/.test(r)).flatMap(
  (r) => parsearRequisitos(readFileSync(r, "utf8"), path.relative(raiz, r)),
);
const existentes = new Set(requisitos.map((r) => r.id));

const nombrados = new Map();
for (const carpeta of ["apps", "plataforma", "modulos"]) {
  for (const ruta of listarArchivos(path.join(raiz, carpeta), (r) => /\.(test|spec)\.(ts|tsx|mjs)$/.test(r))) {
    for (const id of readFileSync(ruta, "utf8").match(REGEX_REQ) ?? []) {
      if (!nombrados.has(id)) nombrados.set(id, path.relative(raiz, ruta));
    }
  }
}

const errores = [];
const duplicados = requisitos.filter((r, i) => requisitos.findIndex((x) => x.id === r.id) !== i);
for (const d of duplicados) errores.push(`${d.id} está definido más de una vez (${d.archivo})`);
for (const r of requisitos) {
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
