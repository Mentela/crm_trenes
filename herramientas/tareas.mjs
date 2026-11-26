// Estado del backlog.
//   pnpm tareas                                  resumen legible (y valida el frontmatter de cada tarea)
//   node herramientas/tareas.mjs --orquestador 6 [--excluir T0-03,T0-06] [--excluir-prs-abiertas]
//                                                JSON para construir-etapa: etapa en curso, si está completa y
//                                                hasta 6 tareas listas de módulos distintos y sin PR abierta
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import path from "node:path";
import { listarArchivos, parsearTarea, raiz, resumenParaOrquestador, tareasListas } from "./lib.mjs";

const errores = [];
const tareas = listarArchivos(path.join(raiz, "plan", "tareas"), (r) => /[\\/]T\d+-\d+-[^\\/]+\.md$/.test(r))
  .map((r) => {
    try {
      return parsearTarea(readFileSync(r, "utf8"), path.relative(raiz, r).split(path.sep).join("/"));
    } catch (e) {
      errores.push(e.message);
      return null;
    }
  })
  .filter(Boolean);

const ids = new Set();
for (const t of tareas) {
  if (ids.has(t.id)) errores.push(`${t.archivo}: el id ${t.id} está repetido`);
  ids.add(t.id);
  for (const d of t.depende)
    if (!tareas.some((x) => x.id === d)) errores.push(`${t.archivo}: depende de ${d}, que no existe`);
}
if (errores.length) {
  console.error(`tareas: ${errores.length} problema(s)\n${errores.map((e) => `  - ${e}`).join("\n")}`);
  process.exit(1);
}

const args = process.argv.slice(2);
const valor = (flag) => {
  const i = args.indexOf(flag);
  return i >= 0 ? args[i + 1] : undefined;
};

if (args.includes("--orquestador")) {
  const max = Number(valor("--orquestador"));
  if (!Number.isInteger(max) || max < 1 || max > 6) {
    console.error("tareas: --orquestador necesita un número de 1 a 6");
    process.exit(2);
  }
  const RE_ID = /^T\d+-\d{2}$/;
  const excluir = (valor("--excluir") ?? "").split(",").filter((x) => RE_ID.test(x));
  let conPRAbierta = [];
  if (args.includes("--excluir-prs-abiertas")) {
    // gh lo consulta este script, no un agente: los nombres de rama se filtran con RE_ID.
    const ramas = JSON.parse(
      execFileSync(
        "gh",
        ["pr", "list", "--state", "open", "--base", "desarrollo", "--limit", "500", "--json", "headRefName"],
        {
          cwd: raiz,
          encoding: "utf8",
        },
      ),
    );
    conPRAbierta = ramas.map((r) => r.headRefName.match(/^tarea\/(T\d+-\d{2})$/)?.[1]).filter(Boolean);
  }
  const resumen = resumenParaOrquestador(tareas, max, { excluir: [...excluir, ...conPRAbierta] });
  console.log(JSON.stringify({ ok: true, ...resumen, conPRAbierta }, null, 2));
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
  const humano = t.requiere_humano ? " (humano)" : "";
  console.log(`${marca} ${t.id.padEnd(6)} ${t.estado.padEnd(10)} ${t.modulo.padEnd(28)} ${t.titulo}${humano}`);
}
