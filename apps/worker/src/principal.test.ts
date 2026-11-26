// El proceso real, como lo levanta `pnpm --filter @crm/worker dev` (sin el modo watch): arranca contra el
// PostgreSQL de `docker compose`, migra, levanta pg-boss y avisa en el log que está listo.
import { type ChildProcess, spawn } from "node:child_process";
import { once } from "node:events";
import path from "node:path";
import { type BaseDePrueba, crearBaseDePrueba } from "@crm/db/pruebas";
import { afterEach, describe, expect, it, vi } from "vitest";

const carpeta = path.resolve(import.meta.dirname, "..");
let base: BaseDePrueba | undefined;
let hijo: ChildProcess | undefined;

afterEach(async () => {
  if (hijo && hijo.exitCode === null && hijo.signalCode === null) {
    const salida = once(hijo, "exit");
    hijo.kill("SIGTERM");
    await salida;
  }
  hijo = undefined;
  await base?.cerrar();
  base = undefined;
});

function lanzar(entorno: Record<string, string | undefined>) {
  const { DATABASE_URL: _, NODE_ENV: __, ...heredado } = process.env;
  const proceso = spawn(process.execPath, ["--import", "tsx", "src/principal.ts"], {
    cwd: carpeta,
    env: { ...heredado, ...entorno },
    stdio: ["ignore", "pipe", "pipe"],
  });
  const salida = { stdout: "", stderr: "" };
  proceso.stdout.on("data", (parte: Buffer) => (salida.stdout += parte.toString("utf8")));
  proceso.stderr.on("data", (parte: Buffer) => (salida.stderr += parte.toString("utf8")));
  hijo = proceso;
  return { proceso, salida };
}

describe("proceso del worker", () => {
  it("arranca contra la base de docker compose y avisa que está listo", async () => {
    base = await crearBaseDePrueba();
    const { salida } = lanzar({ DATABASE_URL: base.url, NODE_ENV: "development", LOG_LEVEL: "info" });

    await vi.waitFor(() => expect(salida.stdout).toContain('"msg":"worker iniciado"'), {
      timeout: 45_000,
      interval: 200,
    });
    const listo = salida.stdout.split("\n").find((linea) => linea.includes("worker iniciado"));
    expect(JSON.parse(listo ?? "{}")).toMatchObject({ proceso: "worker", level: 30 });
    // Migró el esquema de eventos y pg-boss instaló el suyo.
    const { rows } = await base.pool.query<{ esquema: string }>(
      "select schema_name as esquema from information_schema.schemata where schema_name in ('eventos', 'pgboss') order by 1",
    );
    expect(rows.map((r) => r.esquema)).toEqual(["eventos", "pgboss"]);
  }, 60_000);

  it("en producción, sin DATABASE_URL, sale con 1 y un mensaje claro", async () => {
    const { proceso, salida } = lanzar({ NODE_ENV: "production" });
    const [codigo] = await once(proceso, "exit");
    expect(codigo).toBe(1);
    expect(salida.stderr).toContain("DATABASE_URL");
  }, 30_000);
});
