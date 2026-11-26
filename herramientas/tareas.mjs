// Estado del backlog. `pnpm tareas` muestra el resumen; `--tanda N --json` devuelve las próximas N tareas
// de módulos distintos (lo usa el flujo construir-etapa).
import { readFileSync } from "node:fs";
import path from "node:path";
import { elegirTanda, listarArchivos, parsearTarea, raiz, tareasListas } from "./lib.mjs";

const tareas = listarArchivos(path.join(raiz, "plan", "tareas"), (r) => /[\\/]T\d+-\d+-[^\\/]+\.md$/.test(r))
  .map((r) => parsearTarea(readFileSync(r, "utf8"), path.relative(raiz, r).split(path.sep).join("/")))
  .filter(Boolean);

const args = process.argv.slice(2);
const indiceTanda = args.indexOf("--tanda");
if (indiceTanda >= 0) {
  const max = Number(args[indiceTanda + 1] ?? 4);
  const tanda = elegirTanda(tareas, max);
  console.log(JSON.stringify(tanda, null, 2));
  process.exit(0);
}

const porEstado = Object.groupBy(tareas, (t) => t.estado);
const listas = new Set(tareasListas(tareas).map((t) => t.id));
console.log(
  Object.entries(porEstado)
    .map(([e, ts]) => `${e}: ${ts.length}`)
    .join(" · "),
);
for (const t of tareas.sort((a, b) => a.id.localeCompare(b.id, "es", { numeric: true }))) {
  const marca = listas.has(t.id) ? "▶" : t.estado === "hecha" ? "✓" : t.estado === "bloqueada" ? "✗" : "·";
  console.log(`${marca} ${t.id.padEnd(6)} ${t.estado.padEnd(10)} ${t.modulo.padEnd(28)} ${t.titulo}`);
}
