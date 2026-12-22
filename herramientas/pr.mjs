// Evalúa y, si corresponde, integra una PR de tarea. Las decisiones las toma evaluarPR() (lib.mjs, con
// tests); ningún agente decide ni transcribe si algo se integra.
//
//   node herramientas/pr.mjs <numero|url>
//       Evalúa: JSON con integrable, motivos, avisos para quien revisa, qué revisores hacen falta y el commit evaluado.
//   node herramientas/pr.mjs <numero|url> --integrar --revisado <sha>
//       <sha> es el commit que recibió el «apta» de la sesión de revisión: sin él no se integra ninguna PR. El script no
//       puede comprobar quién lo dio. Integra solo si la cabeza de la PR es ese commit, la evaluación da integrable,
//       no hay conflictos y los checks verificar (y e2e si hay web) pasaron. Si pide una persona, pone la
//       etiqueta requiere-humano y comenta los motivos. Si es sensible, exige que su tarea traiga la sección
//       «Para la revisión final» y le pone la etiqueta sensible.
//       Justo antes de integrar vuelve a leer la PR y desarrollo: si algo cambió desde la evaluación, no integra.
//       Espera CI como máximo ~8 min por invocación; si no terminó devuelve esperandoCI: true (reintentar).
//
// Tiene que correr desde un checkout de origin/desarrollo sin cambios en herramientas/: así el código
// que decide es el que aprobó una persona, no el de la PR. Hasta comprobarlo solo se cargan módulos de Node y de
// herramientas/: el paquete «yaml» se importa después.
import { execFileSync } from "node:child_process";
import { lstatSync } from "node:fs";
import path from "node:path";
import { setTimeout as esperar } from "node:timers/promises";
import { crearCliente, numeroDePR } from "./github.mjs";
import {
  archivosDelDiff,
  archivosDeTarea,
  esArchivoDeRequisitos,
  esDeControl,
  evaluarPR,
  modulosConocidos,
  motivoParaNoConfiar,
  motivoParaNoIntegrar,
  parchesPorArchivo,
  parsearTarea,
  pedidoDePR,
  raiz,
  tareaDePlanNueva,
} from "./lib.mjs";

const args = process.argv.slice(2);
const entrada = args[0];
const ESPERA_MAXIMA_MS = 8 * 60 * 1000;

const salir = (objeto, codigo = 0) => {
  console.log(JSON.stringify(objeto, null, 2));
  process.exit(codigo);
};

// stderr va al error (e.stderr), no a la consola: la salida de este script tiene que ser solo el JSON.
const correr = (cmd, argumentos, opciones = {}) =>
  execFileSync(cmd, argumentos, {
    cwd: raiz,
    encoding: "utf8",
    maxBuffer: 256 * 1024 * 1024,
    stdio: ["pipe", "pipe", "pipe"],
    ...opciones,
  });
// Config de git fija: el formato del diff no puede depender de la config de la máquina (noprefix, color, textconv), ni
// un fsmonitor decidir qué archivos mira git status.
const git = (...a) =>
  correr("git", [
    "-c",
    "core.fsmonitor=false",
    "-c",
    "core.quotePath=false",
    "-c",
    "diff.noprefix=false",
    "-c",
    "color.ui=never",
    "-c",
    "diff.external=",
    ...a,
  ]);
/** Trae una referencia de origin y devuelve su commit. No usa origin/desarrollo: otra cosa puede mover la ref local. */
const traer = (ref) => {
  git("fetch", "origin", ref, "--quiet");
  return git("rev-parse", "FETCH_HEAD").trim();
};
const DESARROLLO = "refs/heads/desarrollo";
const DIFF = [
  "diff",
  "--no-renames",
  "--text",
  "--no-color",
  "--no-ext-diff",
  "--no-textconv",
  "--src-prefix=a/",
  "--dst-prefix=b/",
];

const { integrar, revisado, error: pedidoInvalido } = pedidoDePR(args);
if (pedidoInvalido) salir({ ok: false, error: pedidoInvalido }, 2);

try {
  // 0. Confianza: este código tiene que ser el del desarrollo recién traído. Va antes que todo lo demás.
  const desarrollo = traer(DESARROLLO);
  const desconfianza = motivoParaNoConfiar({
    estado: git("status", "--porcelain", "--ignored", "--untracked-files=normal", "--", "herramientas"),
    marcas: git("ls-files", "-v", "--", "herramientas"),
    conNodeModules: lstatSync(path.join(raiz, "herramientas/node_modules"), { throwIfNoEntry: false }) !== undefined,
    arbol: git("rev-parse", "HEAD:herramientas").trim(),
    esperado: git("rev-parse", `${desarrollo}:herramientas`).trim(),
  });
  if (desconfianza) salir({ ok: false, error: desconfianza }, 1);
  const { parseDocument, visit } = await import("yaml");

  // 1. Solo PRs de este repo: el número o la URL del origin.
  // API REST (github.mjs): en la nube los subcomandos de gh que usan GraphQL (gh pr, gh repo view) dan 403.
  const github = crearCliente();
  const repo = { url: github.url, nameWithOwner: github.repo };
  const numero = numeroDePR(entrada, github.repo);
  if (!numero)
    salir(
      {
        ok: false,
        error: `uso: node herramientas/pr.mjs <numero|${repo.url}/pull/N> [--integrar --revisado <sha>]`,
      },
      2,
    );
  // 2. Datos de la PR (mergeable puede venir UNKNOWN justo después de otro merge: se reconsulta).
  let datos = github.pr(numero);
  for (let i = 0; i < 6 && datos.mergeable === "UNKNOWN"; i++) {
    await esperar(5000);
    datos = github.pr(numero);
  }
  const id = datos.headRefName.match(/^tarea\/(T\d+-\d{2,3})$/)?.[1];
  if (!id)
    salir({
      ok: true,
      pr: datos.url,
      integrable: false,
      bloqueante: [`la rama ${datos.headRefName} no es tarea/<id>`],
    });
  if (datos.state !== "OPEN")
    salir({ ok: true, pr: datos.url, integrable: false, bloqueante: [`la PR está ${datos.state}`] });
  const cabeza = traer(`refs/pull/${datos.number}/head`);
  if (cabeza !== datos.headRefOid)
    salir({ ok: true, pr: datos.url, integrable: false, bloqueante: ["la PR cambió mientras se evaluaba"] });

  // 3. Tarea en la base (fuente de verdad) y en la cabeza.
  const mostrar = (ref, ruta) => {
    try {
      return git("show", `${ref}:${ruta}`);
    } catch {
      return undefined;
    }
  };
  const listarTareas = (ref) => git("ls-tree", "-r", "--name-only", ref, "plan/tareas/").split("\n").filter(Boolean);
  const tareas = listarTareas(desarrollo);
  const deLaTarea = [tareas, listarTareas(cabeza)].map((rutas) => archivosDeTarea(rutas, id));
  const repetida = deLaTarea.find((rutas) => rutas.length > 1);
  if (repetida)
    salir({
      ok: true,
      pr: datos.url,
      integrable: false,
      bloqueante: [`la tarea ${id} tiene más de un archivo: ${repetida.join(", ")}`],
    });
  const enDesarrollo = deLaTarea[0][0];
  const archivoTarea = enDesarrollo ?? deLaTarea[1][0];
  const textoCabeza = archivoTarea && mostrar(cabeza, archivoTarea);
  const textoBase = enDesarrollo && mostrar(desarrollo, enDesarrollo);
  // Si la tarea no está en desarrollo, solo vale la de una PR de plan, que nace con ella.
  const tarea = enDesarrollo ? parsearTarea(textoBase, enDesarrollo) : tareaDePlanNueva(textoCabeza, archivoTarea, id);
  if (!tarea)
    salir({
      ok: true,
      pr: datos.url,
      integrable: false,
      bloqueante: [
        archivoTarea
          ? `la tarea ${id} no está en origin/desarrollo: solo nace en su PR una de plan/tareas, con requiere_humano: true, hecha y sin requisitos`
          : `la tarea ${id} no existe en origin/desarrollo`,
      ],
    });

  // 4. Archivos y parches desde git: sin renombres (borrado + alta), como texto y con formato fijo.
  const baseDelDiff = git("merge-base", desarrollo, cabeza).trim();
  const archivos = archivosDelDiff(git("diff", "--no-renames", "--raw", "--no-abbrev", baseDelDiff, cabeza));
  const parches = parchesPorArchivo(git(...DIFF, baseDelDiff, cabeza));
  const versiones = (filtro) =>
    Object.fromEntries(
      archivos
        .filter((a) => filtro(a.ruta))
        .map((a) => [a.ruta, { base: mostrar(baseDelDiff, a.ruta), cabeza: mostrar(cabeza, a.ruta) }]),
    );
  const requisitos = versiones((r) => r.toLowerCase().startsWith("plan/requisitos/") && esArchivoDeRequisitos(r));
  const adrs = versiones((r) => r.toLowerCase().startsWith("docs/adr/"));
  const plan = versiones((r) => /^plan\/(tareas\/|revision-final\.md$)/i.test(r) && r !== archivoTarea);
  const textoPartida = mostrar(baseDelDiff, archivoTarea);
  const revisionFinal = mostrar(desarrollo, "plan/revision-final.md");
  // git grep sale con 1 si no encuentra nada.
  const modulosEnUso = () => {
    try {
      const lineas = git("grep", "-h", "-E", "^modulo: ", desarrollo, "--", "plan/tareas/").split("\n");
      return lineas.map((l) => l.replace("modulo:", "").trim());
    } catch {
      return [];
    }
  };
  const modulos = modulosConocidos(
    mostrar(desarrollo, "plan/PLAN.md"),
    git("ls-tree", "-d", "--name-only", desarrollo, "apps/", "plataforma/", "modulos/").split("\n").filter(Boolean),
    modulosEnUso(),
  );
  const paquetes = versiones((r) => r.toLowerCase().endsWith("package.json") && !esDeControl(r));
  // El lockfile se lee como YAML sin ninguna construcción que pnpm (js-yaml) interprete distinto que `yaml`:
  // claves de merge (<<), anclas, alias o tags explícitos lo vuelven "inseguro" y piden una persona.
  const leerLock = (ref) => {
    const texto = mostrar(ref, "pnpm-lock.yaml");
    if (texto === undefined) return { texto: "", objeto: undefined, raros: [] };
    try {
      const doc = parseDocument(texto, { uniqueKeys: true, merge: false });
      if (doc.errors.length) return { texto, objeto: undefined, raros: ["errores de YAML"] };
      const raros = [];
      visit(doc, {
        Pair(_, par) {
          if (par.key?.value === "<<" || par.key?.source === "<<") raros.push("clave de merge <<");
        },
        Alias() {
          raros.push("alias");
        },
        Node(_, nodo) {
          if (nodo.tag) raros.push(`tag ${nodo.tag}`);
          if (nodo.anchor) raros.push(`ancla ${nodo.anchor}`);
        },
      });
      return { texto, objeto: raros.length ? undefined : doc.toJS({ maxAliasCount: 0 }), raros };
    } catch {
      return { texto, objeto: undefined, raros: ["no se pudo leer"] };
    }
  };
  const lockBase = leerLock(baseDelDiff);
  const lockCabeza = leerLock(cabeza);
  const lockfile = {
    base: lockBase.objeto,
    cabeza: lockCabeza.objeto,
    conRetornoDeCarro: lockCabeza.texto.includes("\r"),
    inseguro: [...new Set(lockCabeza.raros)],
  };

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
    {
      textoBase,
      textoCabeza,
      textoPartida,
      requisitos,
      paquetes,
      lockfile,
      adrs,
      plan,
      revisionFinal,
      modulos,
      tareas,
    },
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
    github.asegurarEtiqueta("requiere-humano", "B60205", "La integra una persona");
    github.etiquetar(datos.number, "requiere-humano");
    const cuerpo = `No se integra sola: necesita aprobación de una persona.\n\n${evaluacion.requiereHumano.map((m) => `- ${m}`).join("\n")}\n\n_Evaluación de herramientas/pr.mjs sobre ${cabeza}._`;
    github.comentar(datos.number, cuerpo);
    salir({ ...resumen, integrada: false, motivo: `requiere humano: ${evaluacion.requiereHumano.join("; ")}` });
  }
  if (resumen.conflictos)
    salir({ ...resumen, integrada: false, conflictos: true, motivo: "hay conflictos con desarrollo" });
  if (datos.mergeable !== "MERGEABLE")
    salir({
      ...resumen,
      integrada: false,
      reevaluar: true,
      motivo: `GitHub todavía no sabe si se puede integrar (${datos.mergeable})`,
    });
  if (datos.isDraft) salir({ ...resumen, integrada: false, motivo: "la PR es un borrador" });

  // Jobs obligatorios del workflow ci (.github/workflows/ci.yml) sobre este commit y esta rama: verificar
  // siempre; e2e si la PR tiene la web con Playwright. Un check con el mismo nombre de otro workflow no cuenta.
  const conWeb = mostrar(cabeza, "apps/web/playwright.config.ts") !== undefined;
  const requeridos = conWeb ? ["verificar", "e2e"] : ["verificar"];
  const leerChecks = () => {
    try {
      return github.checks({ headRefOid: cabeza, headRefName: datos.headRefName });
    } catch {
      return [];
    }
  };
  const esFalla = (c) =>
    ["fail", "cancel"].includes(c.bucket) || (requeridos.includes(c.name) && c.bucket === "neutral");
  const inicio = Date.now();
  let checks = leerChecks();
  const estadoDe = (nombre) => checks.find((c) => c.name === nombre)?.bucket;
  while (Date.now() - inicio < ESPERA_MAXIMA_MS) {
    const pendientes = requeridos.filter((n) => !estadoDe(n) || estadoDe(n) === "pending");
    if (checks.some(esFalla) || pendientes.length === 0) break;
    await esperar(20_000);
    checks = leerChecks();
  }
  const fallados = checks.filter(esFalla);
  if (fallados.length)
    salir({
      ...resumen,
      integrada: false,
      ciFallido: true,
      motivo: `CI falló: ${fallados.map((c) => `${c.name}=${c.bucket}`).join(", ")}`,
    });
  const faltan = requeridos.filter((n) => estadoDe(n) !== "pass");
  if (faltan.length)
    salir({ ...resumen, integrada: false, esperandoCI: true, motivo: `CI todavía no terminó: ${faltan.join(", ")}` });

  if (evaluacion.llevaEtiquetaSensible) {
    github.asegurarEtiqueta("sensible", "FBCA04", "Se integra revisada y anotada: plan/revision-final.md");
    github.etiquetar(datos.number, "sensible");
  }
  const desarrolloAhora = traer(DESARROLLO);
  const cabezaAhora = traer(`refs/pull/${datos.number}/head`);
  const cambio = motivoParaNoIntegrar(
    {
      ...github.pr(datos.number),
      desarrollo: desarrolloAhora,
      tarea: mostrar(cabezaAhora, archivoTarea),
    },
    { cabeza: revisado, desarrollo, tarea: textoCabeza },
  );
  if (cambio) salir({ ...resumen, integrada: false, reevaluar: true, motivo: cambio });
  try {
    // PUT /pulls/N/merge con sha: GitHub rechaza (409) si la cabeza ya no es la revisada.
    github.integrar(datos.number, revisado);
  } catch (e) {
    const despues = github.pr(datos.number);
    if (despues.state === "MERGED") salir({ ...resumen, integrada: true });
    if (despues.mergeable === "CONFLICTING")
      salir({ ...resumen, integrada: false, conflictos: true, motivo: "aparecieron conflictos al integrar" });
    salir({
      ...resumen,
      integrada: false,
      reevaluar: true,
      motivo: `la integración por la API falló: ${String(e.stderr || e.message).slice(0, 500)}`,
    });
  }
  try {
    git("push", "origin", "--delete", datos.headRefName);
  } catch {
    // borrar la rama es prolijidad, no parte de la integración
  }
  salir({ ...resumen, integrada: true });
} catch (e) {
  salir({ ok: false, integrable: false, error: String(e.stderr || e.message).slice(0, 2000) }, 1);
}
