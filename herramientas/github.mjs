// Acceso a GitHub por la API REST (`gh api`), sin los subcomandos de `gh` que usan GraphQL (`gh pr`,
// `gh repo view`): en las sesiones en la nube de Claude Code esos responden 403. Lo usan pr.mjs, tareas.mjs y
// los agentes del orquestador (que no pueden correr `gh api` ni `gh pr merge` sueltos: .claude/settings.json).
//
//   node herramientas/github.mjs pr-abierta <rama>                         → {"pr": url | null}
//   node herramientas/github.mjs crear-pr <base> <rama> <titulo> <archivo> → {"pr": url} (si ya hay una abierta, esa)
//   node herramientas/github.mjs comentar <numero|url> <archivo>           → {"ok": true}
//   node herramientas/github.mjs etiquetar-humano <numero|url> <archivo>   → {"ok": true} (etiqueta y comenta)
//   node herramientas/github.mjs checks <numero|url>                       → jobs del workflow ci de la PR
//   node herramientas/github.mjs log-fallido <numero|url>                  → últimas líneas de los jobs fallidos
//
// Integrar no es un subcomando: solo lo hace pr.mjs, después de evaluar. El repo es siempre el del remote
// origin, y los cuerpos solo se leen de archivos temporales fuera del repo (nunca secretos).
// Estos controles frenan errores y prompts inyectados; la barrera de fondo es la protección de ramas en GitHub.
import { execFileSync } from "node:child_process";
import { readFileSync, realpathSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { raiz } from "./lib.mjs";

const RE_RAMA = /^[A-Za-z0-9._/-]{1,200}$/;
const ETIQUETA_HUMANO = "requiere-humano";
/** El workflow cuyos jobs `verificar` y `e2e` deciden si una PR se integra. */
export const WORKFLOW_CI = ".github/workflows/ci.yml";
const MAX_CUERPO = 60_000;

/** `gh api` con el cuerpo en JSON por stdin; devuelve el JSON de la respuesta (o null si viene vacía). */
export function api(ruta, { metodo = "GET", cuerpo, paginar = false, correr = execFileSync } = {}) {
  const args = ["api", ruta, "--method", metodo, "-H", "Accept: application/vnd.github+json"];
  if (paginar) args.push("--paginate", "--slurp");
  if (cuerpo !== undefined) args.push("--input", "-");
  const salida = correr("gh", args, {
    cwd: raiz,
    encoding: "utf8",
    maxBuffer: 64 * 1024 * 1024,
    stdio: ["pipe", "pipe", "pipe"],
    input: cuerpo === undefined ? undefined : JSON.stringify(cuerpo),
  });
  if (!salida.trim()) return null;
  return JSON.parse(salida);
}

/** owner/nombre a partir de la URL del remote origin (https, ssh o el proxy de la nube). */
export function repoDesdeRemoto(url) {
  const texto = String(url).trim();
  const m = texto.match(/github\.com[/:]([^/\s]+)\/([^/\s]+?)(?:\.git)?\/?$/);
  if (m) return `${m[1]}/${m[2]}`;
  // Proxies que reescriben el host: .../<owner>/<repo>(.git)
  const n = texto.match(/\/([A-Za-z0-9_.-]+)\/([A-Za-z0-9_.-]+?)(?:\.git)?\/?$/);
  return n ? `${n[1]}/${n[2]}` : null;
}

/** El repo del remote origin. No se acepta otro (ni por variable de entorno): nada sale de este repo. */
export function repo(correr = execFileSync) {
  const url = correr("git", ["remote", "get-url", "origin"], { cwd: raiz, encoding: "utf8" });
  const r = repoDesdeRemoto(url);
  if (!r) throw new Error(`no pude deducir owner/repo del remote origin (${url.trim()})`);
  return r;
}

/** Número de PR a partir de "123" o de la URL de una PR de este repo. */
export function numeroDePR(entrada, nombreRepo) {
  const texto = String(entrada ?? "").trim();
  if (/^\d+$/.test(texto)) return texto;
  const prefijo = `https://github.com/${nombreRepo}/pull/`;
  if (texto.startsWith(prefijo) && /^\d+$/.test(texto.slice(prefijo.length))) return texto.slice(prefijo.length);
  return null;
}

const NOMBRES_SECRETOS =
  /(^\.env)|(\.(pem|key|p12|pfx|crt|kdbx)$)|(^id_[a-z0-9]+)|(^hosts\.yml$)|(credential)|(secret)|(token)/i;

/**
 * Valida la ruta del cuerpo de un comentario o PR: un archivo temporal del agente, fuera del repo, que no
 * parezca un secreto y de tamaño razonable. Así el CLI no sirve para publicar archivos que el agente no puede leer.
 */
export function rutaDeCuerpoValida(
  ruta,
  { temporal = tmpdir(), repoRaiz = raiz, real = realpathSync, tam = statSync } = {},
) {
  if (!ruta) return { ok: false, motivo: "falta el archivo del cuerpo" };
  let absoluta;
  try {
    absoluta = real(path.resolve(ruta));
  } catch {
    return { ok: false, motivo: `no existe ${ruta}` };
  }
  const dentro = (base) => {
    let b;
    try {
      b = real(base);
    } catch {
      b = path.resolve(base);
    }
    const rel = path.relative(b, absoluta);
    return rel !== "" && !rel.startsWith("..") && !path.isAbsolute(rel);
  };
  if (!dentro(temporal))
    return {
      ok: false,
      motivo: "el cuerpo tiene que ser un archivo temporal (dentro del directorio temporal del sistema)",
    };
  if (dentro(repoRaiz)) return { ok: false, motivo: "el cuerpo no puede ser un archivo del repo" };
  if (NOMBRES_SECRETOS.test(path.basename(absoluta)))
    return { ok: false, motivo: "el nombre del archivo parece un secreto" };
  if (tam(absoluta).size > MAX_CUERPO) return { ok: false, motivo: `el cuerpo supera ${MAX_CUERPO} bytes` };
  return { ok: true, ruta: absoluta };
}

/**
 * La PR de la API REST con la forma que usaba `gh pr view --json`:
 * number, url, baseRefName, headRefName, headRefOid, labels, state, isDraft, mergeable, isCrossRepository.
 */
export function prComoGh(pr) {
  const estado = pr.merged_at ? "MERGED" : pr.state === "open" ? "OPEN" : "CLOSED";
  let mergeable = "UNKNOWN";
  if (pr.mergeable_state === "dirty" || pr.mergeable === false) mergeable = "CONFLICTING";
  else if (pr.mergeable === true) mergeable = "MERGEABLE";
  return {
    number: pr.number,
    url: pr.html_url,
    baseRefName: pr.base?.ref,
    headRefName: pr.head?.ref,
    headRefOid: pr.head?.sha,
    labels: (pr.labels ?? []).map((l) => ({ name: l.name })),
    state: estado,
    isDraft: Boolean(pr.draft),
    mergeable,
    isCrossRepository: (pr.head?.repo?.full_name ?? "") !== (pr.base?.repo?.full_name ?? ""),
  };
}

/** Un job de Actions con el `bucket` de `gh pr checks`. `neutral` no cuenta como aprobado. */
export function bucketDe(job) {
  if (job.status !== "completed") return "pending";
  switch (job.conclusion) {
    case "success":
      return "pass";
    case "skipped":
      return "skipping";
    case "neutral":
      return "neutral";
    case "cancelled":
      return "cancel";
    default:
      return "fail"; // failure, timed_out, action_required, stale, startup_failure
  }
}

/**
 * De las corridas de Actions de un commit, la más reciente del workflow ci para esa rama y ese commit.
 * Un check con el mismo nombre creado por otro workflow, otra app o sobre otra rama no cuenta.
 */
export function corridaDeCI(corridas, { sha, rama }) {
  const candidatas = corridas.filter(
    (c) => c.path === WORKFLOW_CI && c.head_sha === sha && c.head_branch === rama && c.event === "pull_request",
  );
  candidatas.sort(
    (a, b) =>
      String(b.created_at ?? "").localeCompare(String(a.created_at ?? "")) ||
      (b.run_attempt ?? 0) - (a.run_attempt ?? 0) ||
      (b.id ?? 0) - (a.id ?? 0),
  );
  return candidatas[0] ?? null;
}

/** Los jobs de una corrida con su bucket (el id sirve para pedir el log). */
export const jobsComoChecks = (jobs) =>
  jobs.map((j) => ({ id: j.id, name: j.name, bucket: bucketDe(j), state: j.status }));

/** Un commit status (la API vieja de statuses) en bucket: los fallidos también frenan la integración. */
export function bucketDeStatus(s) {
  if (s.state === "success") return "pass";
  if (s.state === "pending") return "pending";
  return "fail"; // failure, error
}

export function crearCliente(nombreRepo = repo(), correr = execFileSync) {
  const llamar = (ruta, opciones = {}) => api(ruta, { ...opciones, correr });
  const paginas = (ruta, campo) => {
    const datos = llamar(ruta, { paginar: true }) ?? [];
    return datos.flatMap((p) => (campo ? (p[campo] ?? []) : p));
  };
  const base = `repos/${nombreRepo}`;
  const cliente = {
    repo: nombreRepo,
    url: `https://github.com/${nombreRepo}`,
    pr: (numero) => prComoGh(llamar(`${base}/pulls/${numero}`)),
    prsAbiertas: (rama) =>
      paginas(`${base}/pulls?state=open&per_page=100${rama ? `&base=${encodeURIComponent(rama)}` : ""}`).map(prComoGh),
    prAbiertaDeRama: (rama) => {
      const owner = nombreRepo.split("/")[0];
      const lista = llamar(`${base}/pulls?state=open&head=${encodeURIComponent(`${owner}:${rama}`)}`) ?? [];
      return lista.length ? prComoGh(lista[0]) : null;
    },
    crearPR: ({ base: ramaBase, rama, titulo, cuerpo }) =>
      prComoGh(
        llamar(`${base}/pulls`, {
          metodo: "POST",
          cuerpo: { base: ramaBase, head: rama, title: titulo, body: cuerpo },
        }),
      ),
    comentar: (numero, cuerpo) =>
      llamar(`${base}/issues/${numero}/comments`, { metodo: "POST", cuerpo: { body: cuerpo } }),
    asegurarEtiqueta: (nombre, color, descripcion) => {
      try {
        llamar(`${base}/labels`, { metodo: "POST", cuerpo: { name: nombre, color, description: descripcion } });
      } catch (e) {
        // 422: ya existe
        if (!/422|already_exists/.test(String(e.stderr || e.message))) throw e;
      }
    },
    etiquetar: (numero, nombre) =>
      llamar(`${base}/issues/${numero}/labels`, { metodo: "POST", cuerpo: { labels: [nombre] } }),
    /**
     * Estado de CI de una PR: los jobs de la corrida del workflow ci sobre su cabeza, más los commit statuses
     * que estén fallidos o pendientes. Sin corrida todavía, la lista no tiene los jobs (quedan pendientes).
     */
    checks: ({ headRefOid: sha, headRefName: rama }) => {
      const corridas = paginas(`${base}/actions/runs?head_sha=${sha}&event=pull_request&per_page=100`, "workflow_runs");
      const corrida = corridaDeCI(corridas, { sha, rama });
      const jobs = corrida
        ? jobsComoChecks(paginas(`${base}/actions/runs/${corrida.id}/jobs?filter=latest&per_page=100`, "jobs"))
        : [];
      const statuses = (llamar(`${base}/commits/${sha}/status`)?.statuses ?? [])
        .map((s) => ({ name: `status:${s.context}`, bucket: bucketDeStatus(s), state: s.state }))
        .filter((s) => s.bucket !== "pass");
      return [...jobs, ...statuses];
    },
    integrar: (numero, sha) =>
      llamar(`${base}/pulls/${numero}/merge`, { metodo: "PUT", cuerpo: { merge_method: "squash", sha } }),
    logDeJob: (id) => {
      try {
        return correr("gh", ["api", `${base}/actions/jobs/${id}/logs`], {
          cwd: raiz,
          encoding: "utf8",
          maxBuffer: 64 * 1024 * 1024,
          stdio: ["pipe", "pipe", "pipe"],
        });
      } catch (e) {
        return String(e.stdout || e.stderr || e.message);
      }
    },
  };
  return cliente;
}

// ---------------- CLI para los agentes ----------------
const esPrincipal = import.meta.url === pathToFileURL(process.argv[1] ?? "").href;
if (esPrincipal) {
  const [comando, ...resto] = process.argv.slice(2);
  const salir = (objeto, codigo = 0) => {
    console.log(typeof objeto === "string" ? objeto : JSON.stringify(objeto, null, 2));
    process.exit(codigo);
  };
  try {
    const gh = crearCliente();
    const numero = () => {
      const n = numeroDePR(resto[0], gh.repo);
      if (!n) salir({ ok: false, error: `número o URL de PR inválido: ${resto[0]}` }, 2);
      return n;
    };
    const leer = (ruta) => {
      const v = rutaDeCuerpoValida(ruta);
      if (!v.ok) salir({ ok: false, error: v.motivo }, 2);
      return readFileSync(v.ruta, "utf8");
    };
    switch (comando) {
      case "pr-abierta": {
        if (!RE_RAMA.test(resto[0] ?? "")) salir({ ok: false, error: "rama inválida" }, 2);
        salir({ pr: gh.prAbiertaDeRama(resto[0])?.url ?? null });
        break;
      }
      case "crear-pr": {
        const [ramaBase, rama, titulo, archivo] = resto;
        if (!RE_RAMA.test(ramaBase ?? "") || !RE_RAMA.test(rama ?? "") || !titulo || titulo.length > 200 || !archivo)
          salir({ ok: false, error: "uso: crear-pr <base> <rama> <titulo> <archivo-del-cuerpo>" }, 2);
        // Solo PRs de tarea hacia desarrollo, y la de cierre de etapa (desarrollo → master).
        const permitida =
          (ramaBase === "desarrollo" && /^tarea\/T\d+-\d{2,3}$/.test(rama)) ||
          (ramaBase === "master" && rama === "desarrollo");
        if (!permitida) salir({ ok: false, error: `no se abren PRs hacia ${ramaBase} desde ${rama}` }, 2);
        const cuerpo = leer(archivo);
        const existente = gh.prAbiertaDeRama(rama);
        salir({ pr: (existente ?? gh.crearPR({ base: ramaBase, rama, titulo, cuerpo })).url });
        break;
      }
      case "comentar": {
        const n = numero();
        gh.comentar(n, leer(resto[1]));
        salir({ ok: true });
        break;
      }
      case "etiquetar-humano": {
        const n = numero();
        const cuerpo = resto[1] ? leer(resto[1]) : null;
        gh.asegurarEtiqueta(ETIQUETA_HUMANO, "B60205", "La integra una persona");
        gh.etiquetar(n, ETIQUETA_HUMANO);
        if (cuerpo) gh.comentar(n, cuerpo);
        salir({ ok: true });
        break;
      }
      case "checks": {
        salir(gh.checks(gh.pr(numero())).map(({ id, ...c }) => c));
        break;
      }
      case "log-fallido": {
        const fallados = gh.checks(gh.pr(numero())).filter((c) => ["fail", "cancel"].includes(c.bucket) && c.id);
        if (!fallados.length) salir("no hay jobs fallidos");
        salir(
          fallados.map((j) => `### ${j.name}\n${gh.logDeJob(j.id).split("\n").slice(-200).join("\n")}`).join("\n\n"),
        );
        break;
      }
      default:
        salir({ ok: false, error: `comando desconocido: ${comando ?? "(ninguno)"}` }, 2);
    }
  } catch (e) {
    salir({ ok: false, error: String(e.stderr || e.message).slice(0, 2000) }, 1);
  }
}
