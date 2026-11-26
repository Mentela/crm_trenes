// Evalúa y, si corresponde, integra una PR de tarea. Las decisiones las toma evaluarPR() (lib.mjs, con
// tests); ningún agente decide ni transcribe si algo se integra.
//
//   node herramientas/pr.mjs <url|numero>
//       Evalúa: JSON con integrable, motivos, qué revisores hacen falta y el commit evaluado.
//   node herramientas/pr.mjs <url|numero> --integrar --revisado <sha> [--sin-revision]
//       Integra solo si: el commit de la PR es exactamente el revisado, la evaluación da integrable,
//       no hay conflictos y todos los checks de CI pasaron. Si pide una persona, pone la etiqueta
//       requiere-humano y comenta los motivos. --sin-revision solo vale para PRs de tarea bloqueada.
//
// Tiene que correr desde un checkout de origin/desarrollo sin cambios en herramientas/: así el código
// que decide es el que aprobó una persona, no el de la PR.
import { execFileSync } from "node:child_process";
import { setTimeout as esperar } from "node:timers/promises";
import { evaluarPR, parchesPorArchivo, parsearTarea, raiz } from "./lib.mjs";

const args = process.argv.slice(2);
const pr = args[0];
const valor = (flag) => {
  const i = args.indexOf(flag);
  return i >= 0 ? args[i + 1] : undefined;
};
const integrar = args.includes("--integrar");
const revisado = valor("--revisado");
const sinRevision = args.includes("--sin-revision");

const salir = (objeto, codigo = 0) => {
  console.log(JSON.stringify(objeto, null, 2));
  process.exit(codigo);
};

if (!pr || !/^(\d+|https:\/\/github\.com\/[\w.-]+\/[\w.-]+\/pull\/\d+)$/.test(pr)) {
  salir(
    { ok: false, error: "uso: node herramientas/pr.mjs <url|numero> [--integrar --revisado <sha> [--sin-revision]]" },
    2,
  );
}
if (integrar && !/^[0-9a-f]{40}$/.test(revisado ?? ""))
  salir({ ok: false, error: "--integrar exige --revisado <sha de 40>" }, 2);

const correr = (cmd, argumentos, opciones = {}) =>
  execFileSync(cmd, argumentos, { cwd: raiz, encoding: "utf8", maxBuffer: 256 * 1024 * 1024, ...opciones });
const git = (...a) => correr("git", ["-c", "core.quotePath=false", ...a]);
const gh = (...a) => correr("gh", a);

try {
  // 1. Confianza: este código tiene que ser el de origin/desarrollo.
  git("fetch", "origin", "desarrollo", "--quiet");
  const limpio = git("status", "--porcelain", "--", "herramientas").trim() === "";
  const igual =
    git("rev-parse", "HEAD:herramientas").trim() === git("rev-parse", "origin/desarrollo:herramientas").trim();
  if (!limpio || !igual) {
    salir(
      {
        ok: false,
        error:
          "pr.mjs no corre desde origin/desarrollo sin cambios en herramientas/: hacé git checkout --detach origin/desarrollo",
      },
      1,
    );
  }

  // 2. Datos de la PR y su commit exacto.
  const datos = JSON.parse(
    gh(
      "pr",
      "view",
      pr,
      "--json",
      "number,url,baseRefName,headRefName,headRefOid,labels,state,isDraft,mergeable,isCrossRepository",
    ),
  );
  const id = datos.headRefName.match(/^tarea\/(T\d+-\d{2})$/)?.[1];
  if (!id)
    salir({
      ok: true,
      pr: datos.url,
      integrable: false,
      bloqueante: [`la rama ${datos.headRefName} no es tarea/<id>`],
    });
  if (datos.state !== "OPEN")
    salir({ ok: true, pr: datos.url, integrable: false, bloqueante: [`la PR está ${datos.state}`] });
  git("fetch", "origin", `pull/${datos.number}/head`, "--quiet");
  const cabeza = git("rev-parse", "FETCH_HEAD").trim();
  if (cabeza !== datos.headRefOid)
    salir({ ok: true, pr: datos.url, integrable: false, bloqueante: ["la PR cambió mientras se evaluaba"] });

  // 3. Tarea en la base (fuente de verdad) y en la cabeza.
  const archivoTarea = git("ls-tree", "--name-only", "origin/desarrollo", "plan/tareas/")
    .split("\n")
    .find((a) => a.startsWith(`plan/tareas/${id}-`));
  if (!archivoTarea)
    salir({
      ok: true,
      pr: datos.url,
      integrable: false,
      bloqueante: [`la tarea ${id} no existe en origin/desarrollo`],
    });
  const textoBase = git("show", `origin/desarrollo:${archivoTarea}`);
  const tarea = parsearTarea(textoBase, archivoTarea);
  let textoCabeza;
  try {
    textoCabeza = git("show", `${cabeza}:${archivoTarea}`);
  } catch {
    textoCabeza = undefined;
  }

  // 4. Archivos y parches desde git, sin detectar renombres (un renombre es borrado + alta).
  const rango = `origin/desarrollo...${cabeza}`;
  const archivos = git("diff", "--no-renames", "--name-status", rango)
    .split("\n")
    .filter(Boolean)
    .map((l) => {
      const [estado, ...resto] = l.split("\t");
      return { estado: estado.slice(0, 1), ruta: resto.join("\t") };
    });
  const parches = parchesPorArchivo(git("diff", "--no-renames", rango));

  const evaluacion = evaluarPR(
    {
      base: datos.baseRefName,
      rama: datos.headRefName,
      otroRepo: datos.isCrossRepository,
      archivos,
      parches,
      etiquetas: datos.labels.map((l) => l.name),
    },
    tarea,
    { textoBase, textoCabeza },
    { sinRevision },
  );
  const resumen = {
    ok: true,
    pr: datos.url,
    numero: datos.number,
    commit: cabeza,
    tarea: tarea.id,
    conflictos: datos.mergeable === "CONFLICTING",
    borrador: datos.isDraft,
    ...evaluacion,
  };

  if (!integrar) salir(resumen);

  // ---------------- modo integrar ----------------
  if (cabeza !== revisado)
    salir({ ...resumen, integrada: false, reevaluar: true, motivo: "el commit de la PR no es el que se revisó" });
  if (evaluacion.bloqueante.length) salir({ ...resumen, integrada: false, motivo: evaluacion.bloqueante.join("; ") });
  if (evaluacion.requiereHumano.length) {
    gh("label", "create", "requiere-humano", "--color", "B60205", "--description", "La integra una persona", "--force");
    gh("pr", "edit", String(datos.number), "--add-label", "requiere-humano");
    const cuerpo = `No se integra sola: necesita aprobación de una persona.\n\n${evaluacion.requiereHumano.map((m) => `- ${m}`).join("\n")}\n\n_Evaluación de herramientas/pr.mjs sobre ${cabeza}._`;
    gh("pr", "comment", String(datos.number), "--body-file", "-", { input: cuerpo });
    salir({ ...resumen, integrada: false, motivo: `requiere humano: ${evaluacion.requiereHumano.join("; ")}` });
  }
  if (resumen.conflictos)
    salir({ ...resumen, integrada: false, conflictos: true, motivo: "hay conflictos con desarrollo" });
  if (datos.isDraft) salir({ ...resumen, integrada: false, motivo: "la PR es un borrador" });

  // Checks de CI: esperar hasta 30 min a que terminen; sin checks = falla.
  let checks = [];
  for (let i = 0; i < 60; i++) {
    try {
      checks = JSON.parse(gh("pr", "checks", String(datos.number), "--json", "name,bucket,state"));
    } catch (e) {
      // gh sale con código distinto de 0 cuando hay checks fallidos o pendientes; la salida igual trae el JSON
      checks = JSON.parse(e.stdout || "[]");
    }
    if (checks.length && !checks.some((c) => c.bucket === "pending")) break;
    await esperar(30_000);
  }
  if (!checks.length) salir({ ...resumen, integrada: false, motivo: "la PR no tiene checks de CI" });
  const malos = checks.filter((c) => !["pass", "skipping"].includes(c.bucket));
  if (malos.length)
    salir({
      ...resumen,
      integrada: false,
      motivo: `CI no está en verde: ${malos.map((c) => `${c.name}=${c.bucket}`).join(", ")}`,
    });

  gh("pr", "merge", String(datos.number), "--squash", "--delete-branch", "--match-head-commit", cabeza);
  salir({ ...resumen, integrada: true });
} catch (e) {
  salir({ ok: false, integrable: false, error: String(e.stderr || e.message).slice(0, 2000) }, 1);
}
