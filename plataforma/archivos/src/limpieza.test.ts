// Los MinIO de prueba que deja una corrida cortada se limpian al arrancar la siguiente (T1-335). Las reglas se prueban
// con un `docker` falso (un ejecutable que anota sus argumentos y responde lo que se le pida), así ningún test toca los
// contenedores de las otras corridas que comparten el Docker. Un solo test usa el Docker real, y solo para leer: que
// las etiquetas que pone `levantarS3DePrueba` se lean con el formato de `docker ps`.
import { spawnSync } from "node:child_process";
import { chmodSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { hostname, tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import {
  ANTIGUEDAD_PARA_LIMPIAR,
  ETIQUETA_DUENO,
  ETIQUETA_INICIO,
  limpiarMiniosHuerfanos,
  listarMiniosDePrueba,
} from "./limpieza.ts";
import { levantarS3DePrueba } from "./pruebas.ts";

const HOST = hostname();
const AHORA = Date.UTC(2026, 11, 18, 12, 0, 0);
const HACE_TRES_HORAS = new Date(AHORA - 3 * 60 * 60 * 1000).toISOString();
const HACE_DIEZ_MINUTOS = new Date(AHORA - 10 * 60 * 1000).toISOString();

/** Un pid que existió y ya terminó: el de un proceso hijo que se esperó hasta el final. */
function pidMuerto(): number {
  const hijo = spawnSync(process.execPath, ["-e", ""]);
  return hijo.pid as number;
}

type Fila = { id: string; inicio?: string; dueno?: string };
type Estado = { ps: Fila[] | "falla"; rmFalla?: string[]; runFalla?: boolean };

const directorios: string[] = [];
afterAll(() => {
  for (const directorio of directorios) rmSync(directorio, { recursive: true, force: true });
});

/**
 * Crea un `docker` falso en un directorio propio: anota cada llamada en `llamadas.jsonl` y responde `ps` con las filas
 * de `estado.ps` (o falla), `rm` (falla para los ids de `estado.rmFalla`) y `run` (falla si `estado.runFalla`).
 */
function dockerFalso(estado: Estado) {
  const directorio = mkdtempSync(join(tmpdir(), "crm-docker-falso-"));
  directorios.push(directorio);
  const ejecutable = join(directorio, "docker");
  const llamadas = join(directorio, "llamadas.jsonl");
  writeFileSync(join(directorio, "estado.json"), JSON.stringify(estado));
  writeFileSync(
    ejecutable,
    `#!${process.execPath}
const { appendFileSync, readFileSync } = require("node:fs");
const { join } = require("node:path");
const args = process.argv.slice(2);
appendFileSync(${JSON.stringify(llamadas)}, JSON.stringify(args) + "\\n");
const estado = JSON.parse(readFileSync(join(${JSON.stringify(directorio)}, "estado.json"), "utf8"));
if (args[0] === "ps") {
  if (estado.ps === "falla") { process.stderr.write("Cannot connect to the Docker daemon"); process.exit(1); }
  process.stdout.write(estado.ps.map((f) => [f.id, f.inicio ?? "", f.dueno ?? ""].join("\\t") + "\\n").join(""));
} else if (args[0] === "rm") {
  if ((estado.rmFalla ?? []).includes(args.at(-1))) { process.stderr.write("No such container"); process.exit(1); }
  process.stdout.write(args.at(-1) + "\\n");
} else if (args[0] === "run") {
  if (estado.runFalla) { process.stderr.write("run falso"); process.exit(1); }
  process.stdout.write("f".repeat(64) + "\\n");
}
`,
  );
  chmodSync(ejecutable, 0o755);
  return {
    docker: ejecutable,
    llamadas(): string[][] {
      if (!existsSync(llamadas)) return [];
      return readFileSync(llamadas, "utf8")
        .trim()
        .split("\n")
        .filter((linea) => linea !== "")
        .map((linea) => JSON.parse(linea) as string[]);
    },
    borrados(): string[] {
      return this.llamadas()
        .filter((args) => args[0] === "rm")
        .map((args) => args.at(-1) as string);
    },
  };
}

async function errorDe(promesa: Promise<unknown>): Promise<Error> {
  try {
    await promesa;
  } catch (error) {
    return error as Error;
  }
  throw new Error("se esperaba que la operación fallara");
}

describe("limpieza de los MinIO de prueba que dejó una corrida cortada", () => {
  it("la antigüedad mínima para borrar es 2 h", () => {
    expect(ANTIGUEDAD_PARA_LIMPIAR).toBe(2 * 60 * 60 * 1000);
  });

  it("borra con rm --force --volumes solo el viejo de un proceso muerto de este host", async () => {
    const muerto = pidMuerto();
    const falso = dockerFalso({
      ps: [
        { id: "viejo-muerto", inicio: HACE_TRES_HORAS, dueno: `${muerto}@${HOST}` },
        { id: "reciente-muerto", inicio: HACE_DIEZ_MINUTOS, dueno: `${muerto}@${HOST}` },
        { id: "viejo-vivo", inicio: HACE_TRES_HORAS, dueno: `${process.pid}@${HOST}` },
        { id: "viejo-otro-host", inicio: HACE_TRES_HORAS, dueno: `${muerto}@otro-host-${HOST}` },
        { id: "sin-etiquetas" },
        { id: "sin-dueno", inicio: HACE_TRES_HORAS },
        { id: "sin-inicio", dueno: `${muerto}@${HOST}` },
        { id: "dueno-ilegible", inicio: HACE_TRES_HORAS, dueno: `nadie@${HOST}` },
        { id: "inicio-ilegible", inicio: "ayer", dueno: `${muerto}@${HOST}` },
      ],
    });

    const borrados = await limpiarMiniosHuerfanos(falso.docker, { ahora: AHORA, avisar: () => {} });

    expect(borrados).toEqual(["viejo-muerto"]);
    expect(falso.borrados()).toEqual(["viejo-muerto"]);
    expect(falso.llamadas()).toContainEqual(["rm", "--force", "--volumes", "viejo-muerto"]);
    const ps = falso.llamadas().find((args) => args[0] === "ps");
    expect(ps).toEqual(expect.arrayContaining(["--all", "--filter", "label=crm.pruebas=archivos"]));
  });

  it("un error de docker ps se avisa y no corta: no borra nada", async () => {
    const falso = dockerFalso({ ps: "falla" });
    const avisos: string[] = [];

    const borrados = await limpiarMiniosHuerfanos(falso.docker, { ahora: AHORA, avisar: (m) => avisos.push(m) });

    expect(borrados).toEqual([]);
    expect(falso.borrados()).toEqual([]);
    expect(avisos).toEqual([expect.stringContaining("Cannot connect to the Docker daemon")]);
  });

  it("un error al borrar uno se avisa y sigue con los demás", async () => {
    const muerto = pidMuerto();
    const falso = dockerFalso({
      ps: [
        { id: "ya-borrado", inicio: HACE_TRES_HORAS, dueno: `${muerto}@${HOST}` },
        { id: "otro-viejo", inicio: HACE_TRES_HORAS, dueno: `${muerto}@${HOST}` },
      ],
      rmFalla: ["ya-borrado"],
    });
    const avisos: string[] = [];

    const borrados = await limpiarMiniosHuerfanos(falso.docker, { ahora: AHORA, avisar: (m) => avisos.push(m) });

    expect(borrados).toEqual(["otro-viejo"]);
    expect(falso.borrados()).toEqual(["ya-borrado", "otro-viejo"]);
    expect(avisos).toEqual([expect.stringContaining("ya-borrado")]);
  });

  it("levantarS3DePrueba limpia una sola vez por proceso, antes de levantar, y sigue si docker ps falla", async () => {
    const falso = dockerFalso({ ps: "falla", runFalla: true });

    const primero = await errorDe(levantarS3DePrueba({ entorno: {}, docker: falso.docker }));
    const segundo = await errorDe(levantarS3DePrueba({ entorno: {}, docker: falso.docker }));

    // La limpieza falló y la corrida siguió hasta `docker run` (que el falso hace fallar), las dos veces.
    expect(primero.message).toContain("run falso");
    expect(segundo.message).toContain("run falso");
    expect(falso.llamadas().map((args) => args[0])).toEqual(["ps", "run", "run"]);
  });

  it("levantarS3DePrueba borra los huérfanos viejos de este host antes de levantar el nuevo", async () => {
    const viejo = new Date(Date.now() - ANTIGUEDAD_PARA_LIMPIAR - 60_000).toISOString();
    const falso = dockerFalso({
      ps: [{ id: "huerfano", inicio: viejo, dueno: `${pidMuerto()}@${HOST}` }, { id: "sin-etiquetas" }],
      runFalla: true,
    });

    await errorDe(levantarS3DePrueba({ entorno: {}, docker: falso.docker }));

    expect(falso.llamadas().map((args) => args[0])).toEqual(["ps", "rm", "run"]);
    expect(falso.borrados()).toEqual(["huerfano"]);
  });

  it("cada contenedor nuevo lleva la etiqueta del paquete, la hora de inicio y su dueño (pid@host)", async () => {
    const falso = dockerFalso({ ps: [], runFalla: true });
    const antes = Date.now();

    await errorDe(levantarS3DePrueba({ entorno: {}, docker: falso.docker }));

    const run = falso.llamadas().find((args) => args[0] === "run") ?? [];
    const etiquetas = run.flatMap((arg, i) => (run[i - 1] === "--label" ? [arg] : []));
    expect(etiquetas).toContain("crm.pruebas=archivos");
    expect(etiquetas).toContain(`${ETIQUETA_DUENO}=${process.pid}@${HOST}`);
    const inicio = etiquetas.find((e) => e.startsWith(`${ETIQUETA_INICIO}=`))?.slice(ETIQUETA_INICIO.length + 1);
    expect(inicio).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/);
    expect(Date.parse(inicio ?? "")).toBeGreaterThanOrEqual(antes - 1000);
    expect(Date.parse(inicio ?? "")).toBeLessThanOrEqual(Date.now());
  });

  it("con ARCHIVOS_S3_ENDPOINT no llama a Docker ni para limpiar", async () => {
    const falso = dockerFalso({ ps: [] });

    await levantarS3DePrueba({
      entorno: {
        ARCHIVOS_S3_ENDPOINT: "http://s3.ejemplo:9000",
        ARCHIVOS_S3_ACCESS_KEY_ID: "clave",
        ARCHIVOS_S3_SECRET_ACCESS_KEY: "secreto",
      },
      docker: falso.docker,
    });

    expect(falso.llamadas()).toEqual([]);
  });

  it("con el Docker real, las etiquetas del contenedor levantado se leen con el formato de docker ps", async () => {
    const s3 = await levantarS3DePrueba({ entorno: {} });
    try {
      const propio = (await listarMiniosDePrueba("docker")).find((c) => s3.contenedor?.startsWith(c.id));

      expect(propio).toMatchObject({ dueno: `${process.pid}@${HOST}` });
      expect(Date.now() - Date.parse(propio?.inicio ?? "")).toBeLessThan(5 * 60 * 1000);
    } finally {
      await s3.detener();
    }
  }, 120_000);
});
