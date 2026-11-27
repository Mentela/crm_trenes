import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  api,
  bucketDe,
  bucketDeStatus,
  corridaDeCI,
  crearCliente,
  jobsComoChecks,
  numeroDePR,
  prComoGh,
  repoDesdeRemoto,
  rutaDeCuerpoValida,
  WORKFLOW_CI,
} from "./github.mjs";

const REPO = "Mentela/crm_trenes";
const SHA = "a".repeat(40);
const RAMA = "tarea/T1-02";

/** Un `gh` falso: registra cada llamada y responde según el método y la ruta de la API. */
function ghFalso(respuestas) {
  const llamadas = [];
  const correr = (cmd, args, opciones) => {
    llamadas.push({ cmd, args, input: opciones?.input });
    const ruta = args[1];
    const i = args.indexOf("--method");
    const metodo = i >= 0 ? args[i + 1] : "GET";
    const clave = `${metodo} ${ruta}`;
    const r = respuestas[clave];
    if (r instanceof Error) throw r;
    if (r === undefined) throw new Error(`sin respuesta para ${clave}`);
    return typeof r === "string" ? r : JSON.stringify(r);
  };
  return { correr, llamadas };
}

const prDeApi = (cambios = {}) => ({
  number: 7,
  html_url: `https://github.com/${REPO}/pull/7`,
  base: { ref: "desarrollo", repo: { full_name: REPO } },
  head: { ref: RAMA, sha: SHA, repo: { full_name: REPO } },
  labels: [{ name: "requiere-humano" }],
  state: "open",
  merged_at: null,
  draft: false,
  mergeable: true,
  mergeable_state: "clean",
  ...cambios,
});

const corrida = (cambios = {}) => ({
  id: 100,
  path: WORKFLOW_CI,
  head_sha: SHA,
  head_branch: RAMA,
  event: "pull_request",
  created_at: "2026-11-27T10:00:00Z",
  run_attempt: 1,
  ...cambios,
});

describe("github.mjs: datos de la API REST con la forma de gh", () => {
  it("deduce owner/repo del remote en https, ssh y un proxy", () => {
    expect(repoDesdeRemoto("https://github.com/Mentela/crm_trenes.git")).toBe(REPO);
    expect(repoDesdeRemoto("git@github.com:Mentela/crm_trenes.git\n")).toBe(REPO);
    expect(repoDesdeRemoto("http://127.0.0.1:41813/git/Mentela/crm_trenes")).toBe(REPO);
    expect(repoDesdeRemoto("")).toBeNull();
  });

  it("acepta el número o la URL de una PR de este repo, y nada más", () => {
    expect(numeroDePR("12", REPO)).toBe("12");
    expect(numeroDePR(`https://github.com/${REPO}/pull/12`, REPO)).toBe("12");
    expect(numeroDePR("https://github.com/otro/repo/pull/12", REPO)).toBeNull();
    expect(numeroDePR(`https://github.com/${REPO}/pull/12/files`, REPO)).toBeNull();
    expect(numeroDePR("12; rm -rf /", REPO)).toBeNull();
  });

  it("traduce estado, borrador, conflictos y repo de origen de una PR", () => {
    expect(prComoGh(prDeApi())).toEqual({
      number: 7,
      url: `https://github.com/${REPO}/pull/7`,
      baseRefName: "desarrollo",
      headRefName: RAMA,
      headRefOid: SHA,
      labels: [{ name: "requiere-humano" }],
      state: "OPEN",
      isDraft: false,
      mergeable: "MERGEABLE",
      isCrossRepository: false,
    });
    expect(prComoGh(prDeApi({ mergeable: null, mergeable_state: "unknown" })).mergeable).toBe("UNKNOWN");
    expect(prComoGh(prDeApi({ mergeable: false, mergeable_state: "dirty" })).mergeable).toBe("CONFLICTING");
    expect(prComoGh(prDeApi({ mergeable: true, mergeable_state: "dirty" })).mergeable).toBe("CONFLICTING");
    expect(prComoGh(prDeApi({ state: "closed", merged_at: "2026-11-27T10:00:00Z" })).state).toBe("MERGED");
    expect(prComoGh(prDeApi({ state: "closed" })).state).toBe("CLOSED");
    expect(prComoGh(prDeApi({ draft: true })).isDraft).toBe(true);
    const ajena = prDeApi({ head: { ref: RAMA, sha: "b".repeat(40), repo: { full_name: "otro/crm_trenes" } } });
    expect(prComoGh(ajena).isCrossRepository).toBe(true);
  });

  it("clasifica jobs y statuses; neutral no cuenta como aprobado", () => {
    expect(bucketDe({ status: "in_progress" })).toBe("pending");
    expect(bucketDe({ status: "completed", conclusion: "success" })).toBe("pass");
    expect(bucketDe({ status: "completed", conclusion: "neutral" })).toBe("neutral");
    expect(bucketDe({ status: "completed", conclusion: "skipped" })).toBe("skipping");
    expect(bucketDe({ status: "completed", conclusion: "cancelled" })).toBe("cancel");
    expect(bucketDe({ status: "completed", conclusion: "timed_out" })).toBe("fail");
    expect(bucketDeStatus({ state: "error" })).toBe("fail");
    expect(bucketDeStatus({ state: "pending" })).toBe("pending");
    expect(jobsComoChecks([{ id: 5, name: "verificar", status: "completed", conclusion: "success" }])).toEqual([
      { id: 5, name: "verificar", bucket: "pass", state: "completed" },
    ]);
  });
});

describe("github.mjs: la corrida que decide la integración es la del workflow ci", () => {
  it("ignora corridas de otro workflow, de otra rama, de otro commit o de un push, aunque sean más nuevas", () => {
    const real = corrida({ id: 1 });
    const corridas = [
      real,
      corrida({ id: 2, path: ".github/workflows/x.yml", created_at: "2026-11-27T12:00:00Z" }),
      corrida({ id: 3, head_branch: "tarea/T9-99", created_at: "2026-11-27T12:00:00Z" }),
      corrida({ id: 4, head_sha: "b".repeat(40), created_at: "2026-11-27T12:00:00Z" }),
      corrida({ id: 5, event: "push", created_at: "2026-11-27T12:00:00Z" }),
    ];
    expect(corridaDeCI(corridas, { sha: SHA, rama: RAMA })?.id).toBe(1);
  });

  it("de varias corridas del workflow ci, toma la más reciente (y el último reintento)", () => {
    const corridas = [
      corrida({ id: 1, created_at: "2026-11-27T10:00:00Z" }),
      corrida({ id: 2, created_at: "2026-11-27T11:00:00Z", run_attempt: 1 }),
      corrida({ id: 3, created_at: "2026-11-27T11:00:00Z", run_attempt: 2 }),
    ];
    expect(corridaDeCI(corridas, { sha: SHA, rama: RAMA })?.id).toBe(3);
    expect(corridaDeCI([], { sha: SHA, rama: RAMA })).toBeNull();
  });

  it("checks: lee los jobs de esa corrida paginando y suma los statuses no aprobados", () => {
    const { correr, llamadas } = ghFalso({
      [`GET repos/${REPO}/actions/runs?head_sha=${SHA}&event=pull_request&per_page=100`]: [
        { workflow_runs: [corrida({ id: 9, path: ".github/workflows/x.yml", created_at: "2026-11-27T12:00:00Z" })] },
        { workflow_runs: [corrida({ id: 1 })] },
      ],
      [`GET repos/${REPO}/actions/runs/1/jobs?filter=latest&per_page=100`]: [
        { jobs: [{ id: 11, name: "verificar", status: "completed", conclusion: "success" }] },
        { jobs: [{ id: 12, name: "e2e", status: "in_progress", conclusion: null }] },
      ],
      [`GET repos/${REPO}/commits/${SHA}/status`]: {
        statuses: [
          { context: "otra-app", state: "failure" },
          { context: "linter", state: "success" },
        ],
      },
    });
    const checks = crearCliente(REPO, correr).checks({ headRefOid: SHA, headRefName: RAMA });
    expect(checks).toEqual([
      { id: 11, name: "verificar", bucket: "pass", state: "completed" },
      { id: 12, name: "e2e", bucket: "pending", state: "in_progress" },
      { name: "status:otra-app", bucket: "fail", state: "failure" },
    ]);
    expect(llamadas.filter((l) => l.args.includes("--paginate")).length).toBe(2);
  });

  it("sin corrida del workflow ci todavía, no hay jobs (quedan pendientes)", () => {
    const { correr } = ghFalso({
      [`GET repos/${REPO}/actions/runs?head_sha=${SHA}&event=pull_request&per_page=100`]: [{ workflow_runs: [] }],
      [`GET repos/${REPO}/commits/${SHA}/status`]: { statuses: [] },
    });
    expect(crearCliente(REPO, correr).checks({ headRefOid: SHA, headRefName: RAMA })).toEqual([]);
  });
});

describe("github.mjs: llamadas a gh api", () => {
  it("manda el cuerpo como JSON por stdin, nunca como argumento", () => {
    const { correr, llamadas } = ghFalso({ [`POST repos/${REPO}/issues/7/comments`]: { id: 1 } });
    api(`repos/${REPO}/issues/7/comments`, { metodo: "POST", cuerpo: { body: "hola; $(rm -rf /)" }, correr });
    expect(llamadas[0].args).toEqual([
      "api",
      `repos/${REPO}/issues/7/comments`,
      "--method",
      "POST",
      "-H",
      "Accept: application/vnd.github+json",
      "--input",
      "-",
    ]);
    expect(JSON.parse(llamadas[0].input)).toEqual({ body: "hola; $(rm -rf /)" });
  });

  it("integra con squash y el sha revisado, que GitHub usa para rechazar si la PR cambió", () => {
    const { correr, llamadas } = ghFalso({ [`PUT repos/${REPO}/pulls/7/merge`]: { merged: true } });
    crearCliente(REPO, correr).integrar(7, SHA);
    expect(JSON.parse(llamadas[0].input)).toEqual({ merge_method: "squash", sha: SHA });
  });

  it("si GitHub rechaza la integración (409, la cabeza cambió), el error llega a pr.mjs", () => {
    const conflicto = Object.assign(new Error("HTTP 409"), { stderr: "gh: Head branch was modified (HTTP 409)" });
    const { correr } = ghFalso({ [`PUT repos/${REPO}/pulls/7/merge`]: conflicto });
    expect(() => crearCliente(REPO, correr).integrar(7, SHA)).toThrow(/409/);
  });

  it("asegurar la etiqueta tolera que ya exista y propaga cualquier otro error", () => {
    const existe = Object.assign(new Error("HTTP 422"), { stderr: "gh: Validation Failed (HTTP 422) already_exists" });
    crearCliente(REPO, ghFalso({ [`POST repos/${REPO}/labels`]: existe }).correr).asegurarEtiqueta("x", "B60205", "d");
    const prohibido = Object.assign(new Error("HTTP 403"), { stderr: "gh: Forbidden (HTTP 403)" });
    expect(() =>
      crearCliente(REPO, ghFalso({ [`POST repos/${REPO}/labels`]: prohibido }).correr).asegurarEtiqueta(
        "x",
        "B60205",
        "d",
      ),
    ).toThrow(/403/);
  });

  it("busca la PR abierta de una rama con owner:rama y lista las abiertas paginando", () => {
    const { correr, llamadas } = ghFalso({
      [`GET repos/${REPO}/pulls?state=open&head=Mentela%3Atarea%2FT1-02`]: [prDeApi()],
      [`GET repos/${REPO}/pulls?state=open&per_page=100&base=desarrollo`]: [[prDeApi()], [prDeApi({ number: 8 })]],
    });
    const gh = crearCliente(REPO, correr);
    expect(gh.prAbiertaDeRama(RAMA)?.number).toBe(7);
    expect(gh.prsAbiertas("desarrollo").map((p) => p.number)).toEqual([7, 8]);
    expect(llamadas[1].args).toContain("--paginate");
  });
});

describe("github.mjs: el cuerpo de un comentario o PR solo sale de un archivo temporal", () => {
  const temporal = path.resolve("/tmp-falso");
  const repoRaiz = path.resolve("/repo-falso");
  const opciones = (tamaño = 10) => ({
    temporal,
    repoRaiz,
    real: (p) => path.resolve(p),
    tam: () => ({ size: tamaño }),
  });

  it("acepta un archivo dentro del directorio temporal", () => {
    expect(rutaDeCuerpoValida(path.join(temporal, "cuerpo.md"), opciones())).toEqual({
      ok: true,
      ruta: path.join(temporal, "cuerpo.md"),
    });
  });

  it("rechaza archivos del repo, fuera del temporal, con nombre de secreto o demasiado grandes", () => {
    expect(rutaDeCuerpoValida(path.join(repoRaiz, ".env"), opciones()).ok).toBe(false);
    expect(rutaDeCuerpoValida(path.resolve("/home/u/.config/gh/hosts.yml"), opciones()).ok).toBe(false);
    expect(rutaDeCuerpoValida(path.join(temporal, ".env.local"), opciones()).ok).toBe(false);
    expect(rutaDeCuerpoValida(path.join(temporal, "id_ed25519"), opciones()).ok).toBe(false);
    expect(rutaDeCuerpoValida(path.join(temporal, "clave.pem"), opciones()).ok).toBe(false);
    expect(rutaDeCuerpoValida(path.join(temporal, "cuerpo.md"), opciones(1_000_000)).ok).toBe(false);
    expect(rutaDeCuerpoValida("", opciones()).ok).toBe(false);
  });

  it("un enlace dentro del temporal que apunta a un secreto se rechaza (se mira la ruta real)", () => {
    const enlace = path.join(temporal, "cuerpo.md");
    const real = (p) => (path.resolve(p) === enlace ? path.join(repoRaiz, "docs", "nota.md") : path.resolve(p));
    expect(rutaDeCuerpoValida(enlace, { ...opciones(), real }).ok).toBe(false);
  });
});
