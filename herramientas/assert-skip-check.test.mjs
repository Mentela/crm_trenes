import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { raiz } from "./lib.mjs";

// El script real contra un repo temporal con un merge sin cerrar, como lo ve el pre-commit.
const script = path.join(raiz, "scripts/assert-skip-check.sh");
// Sin GIT_*: si los tests corren dentro de un hook, git apuntaría al repo de verdad.
const env = Object.fromEntries(
  Object.entries(process.env).filter(([nombre]) => !nombre.startsWith("GIT_") && nombre !== "PERMITIR_TESTS"),
);

const VALOR = 'it("a", () => {\n  expect(titulo).toHaveText("Sucesos");\n});\n';
const PRESENCIA = 'it("a", () => {\n  expect(titulo).toBeVisible();\n});\n';
const OTRO = 'it("b", () => {\n  expect(suma(1, 2)).toBe(3);\n});\n';
const SIN_ASSERTS = 'it("a", () => {});\n';

let repo;

const git = (...args) => {
  const r = spawnSync("git", args, { cwd: repo, env, encoding: "utf8" });
  if (r.status !== 0) throw new Error(`git ${args.join(" ")}: ${r.stdout}${r.stderr}`);
  return r.stdout.trim();
};

/** Escribe (o borra, con null) los archivos y los deja en stage. */
const poner = (archivos) => {
  for (const [archivo, texto] of Object.entries(archivos)) {
    const ruta = path.join(repo, archivo);
    mkdirSync(path.dirname(ruta), { recursive: true });
    if (texto === null) rmSync(ruta, { force: true });
    else writeFileSync(ruta, texto);
  }
  git("add", "-A");
};

const commit = (archivos) => {
  poner(archivos);
  git("commit", "-q", "--allow-empty", "-m", "cambio");
};

/** Deja abierto el merge de `desarrollo` en `tarea`, con los archivos de `resolucion` puestos a mano. */
const mergeSinCerrar = ({ base, desarrollo, tarea = {}, resolucion = {} }) => {
  commit(base);
  git("checkout", "-q", "-b", "tarea");
  commit({ "rama.txt": "de la rama\n", ...tarea });
  git("checkout", "-q", "desarrollo");
  commit(desarrollo);
  git("checkout", "-q", "tarea");
  // Con conflicto termina en 1; que el merge quedó abierto lo comprueba MERGE_HEAD.
  spawnSync("git", ["merge", "-q", "--no-ff", "--no-commit", "desarrollo"], { cwd: repo, env });
  expect(git("rev-parse", "MERGE_HEAD")).toBe(git("rev-parse", "desarrollo"));
  poner(resolucion);
};

const chequear = () => {
  const r = spawnSync("bash", [script], { cwd: repo, env, encoding: "utf8" });
  return { codigo: r.status, salida: r.stdout + r.stderr };
};

beforeEach(() => {
  repo = mkdtempSync(path.join(tmpdir(), "assert-skip-check-"));
  git("init", "-q", "-b", "desarrollo");
  git("config", "user.name", "Prueba");
  git("config", "user.email", "prueba@example.com");
  git("config", "commit.gpgsign", "false");
  git("config", "core.autocrlf", "false");
  git("config", "core.hooksPath", path.join(repo, "sin-hooks"));
});

afterEach(() => rmSync(repo, { recursive: true, force: true }));

describe("assert-skip-check.sh al cerrar un merge", () => {
  it("no cuenta un test que quedó idéntico al de desarrollo", () => {
    mergeSinCerrar({ base: { "a.test.ts": VALOR }, desarrollo: { "a.test.ts": PRESENCIA } });
    expect(git("diff", "--cached", "--name-only")).toBe("a.test.ts");
    expect(chequear()).toEqual({ codigo: 0, salida: "" });
  });

  it("no cuenta un test que borró desarrollo", () => {
    mergeSinCerrar({ base: { "a.test.ts": VALOR }, desarrollo: { "a.test.ts": null } });
    expect(git("diff", "--cached", "--name-status")).toBe("D\ta.test.ts");
    expect(chequear()).toEqual({ codigo: 0, salida: "" });
  });

  it("rechaza lo que la resolución afloja, aunque otro archivo venga igual de desarrollo", () => {
    mergeSinCerrar({
      base: { "a.test.ts": VALOR, "b.test.ts": VALOR },
      desarrollo: { "a.test.ts": PRESENCIA },
      resolucion: { "b.test.ts": SIN_ASSERTS },
    });
    const { codigo, salida } = chequear();
    expect(codigo).toBe(1);
    expect(salida).toMatch(/b\.test\.ts baja los asserts \(1 sacados, 0 puestos\)/);
    expect(salida).not.toMatch(/a\.test\.ts/);
  });

  it("rechaza una resolución de conflicto que no es igual a ninguno de los dos lados y afloja el test", () => {
    mergeSinCerrar({
      base: { "a.test.ts": VALOR },
      desarrollo: { "a.test.ts": VALOR.replace("Sucesos", "Bienes") },
      tarea: { "a.test.ts": VALOR.replace("Sucesos", "Tramos") },
      resolucion: { "a.test.ts": PRESENCIA },
    });
    const { codigo, salida } = chequear();
    expect(codigo).toBe(1);
    expect(salida).toMatch(/a\.test\.ts cambia asserts de valor por asserts de presencia/);
  });

  it("rechaza borrar en la resolución un test que solo tiene la rama", () => {
    mergeSinCerrar({
      base: { "a.test.ts": VALOR },
      desarrollo: { "a.test.ts": PRESENCIA },
      tarea: { "b.test.ts": OTRO },
      resolucion: { "b.test.ts": null },
    });
    const { codigo, salida } = chequear();
    expect(codigo).toBe(1);
    expect(salida).toMatch(/b\.test\.ts baja los asserts \(1 sacados, 0 puestos\)/);
  });

  it("sin merge, el mismo cambio se rechaza", () => {
    commit({ "a.test.ts": VALOR });
    poner({ "a.test.ts": PRESENCIA });
    const { codigo, salida } = chequear();
    expect(codigo).toBe(1);
    expect(salida).toMatch(/a\.test\.ts cambia asserts de valor por asserts de presencia \(1 sacados, 1 de/);
  });
});
