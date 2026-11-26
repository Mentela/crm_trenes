// Arranque de la API: el proceso real (servidor.ts) y la función que arma todo (iniciarApi).
import { type ChildProcess, spawn } from "node:child_process";
import { once } from "node:events";
import path from "node:path";
import { type BaseDePrueba, crearBaseDePrueba } from "@crm/db/pruebas";
import type { FastifyPluginAsync } from "fastify";
import { afterEach, describe, expect, it, vi } from "vitest";
import { type Api, iniciarApi } from "./arranque.ts";
import { leerConfiguracion } from "./configuracion.ts";
import { crearLog } from "./log.ts";
import { identidadDePrueba } from "./pruebas.test-utils.ts";

const carpeta = path.resolve(import.meta.dirname, "..");
let base: BaseDePrueba | undefined;
let hijo: ChildProcess | undefined;
let api: Api | undefined;

afterEach(async () => {
  if (hijo && hijo.exitCode === null && hijo.signalCode === null) {
    const salida = once(hijo, "exit");
    hijo.kill("SIGTERM");
    await salida;
  }
  hijo = undefined;
  await api?.detener();
  api = undefined;
  await base?.cerrar();
  base = undefined;
});

function lanzar(entorno: Record<string, string | undefined>) {
  const { DATABASE_URL: _, NODE_ENV: __, ...heredado } = process.env;
  const proceso = spawn(process.execPath, ["--import", "tsx", "src/servidor.ts"], {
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

const configuracionDePrueba = (databaseUrl: string) =>
  leerConfiguracion({ DATABASE_URL: databaseUrl, PUERTO_API: "0", HOST_API: "127.0.0.1", API_APAGADO_MS: "5000" });

describe("proceso de la API", () => {
  it("arranca con un error claro si falta una variable de entorno obligatoria", async () => {
    const { proceso, salida } = lanzar({ NODE_ENV: "production" });
    const [codigo] = await once(proceso, "exit");
    expect(codigo).toBe(1);
    expect(salida.stderr).toContain("Configuración inválida de la API");
    for (const variable of ["DATABASE_URL", "OIDC_EMISOR", "OIDC_AUDIENCIA"]) expect(salida.stderr).toContain(variable);
  }, 30_000);

  it("arranca contra la base, migra, escucha y responde la salud", async () => {
    base = await crearBaseDePrueba();
    const { salida } = lanzar({ DATABASE_URL: base.url, PUERTO_API: "0", HOST_API: "127.0.0.1", LOG_LEVEL: "info" });

    await vi.waitFor(() => expect(salida.stdout).toContain('"msg":"api escuchando"'), {
      timeout: 45_000,
      interval: 200,
    });
    const linea = salida.stdout.split("\n").find((l) => l.includes("api escuchando"));
    const { url, proceso } = JSON.parse(linea ?? "{}");
    expect(proceso).toBe("api");
    const respuesta = await fetch(`${url}/salud`);
    expect(respuesta.status).toBe(200);
    // Migró el esquema de la auditoría, que necesita para las consultas de la CNRT.
    const { rows } = await base.pool.query("select 1 from information_schema.schemata where schema_name = 'auditoria'");
    expect(rows).toHaveLength(1);
  }, 60_000);
});

describe("iniciarApi", () => {
  it("REQ-PLA-006: una ruta de un módulo sin config.permiso impide arrancar, sin dejar la base abierta", async () => {
    base = await crearBaseDePrueba();
    const sinPermiso: FastifyPluginAsync = async (app) => {
      app.get("/api/sin-permiso", async () => ({ ok: true }));
    };
    await expect(
      iniciarApi({ configuracion: configuracionDePrueba(base.url), log: crearLog("silent"), modulos: [sinPermiso] }),
    ).rejects.toThrow(/no declara un permiso válido/);
    // No migró nada: falló antes de tocar la base.
    const { rows } = await base.pool.query("select 1 from information_schema.schemata where schema_name = 'auditoria'");
    expect(rows).toHaveLength(0);
  }, 60_000);

  it("REQ-PLA-006: la API que arranca registra la identidad: una ruta protegida pide token", async () => {
    base = await crearBaseDePrueba();
    const { verificar } = await identidadDePrueba();
    const protegido: FastifyPluginAsync = async (app) => {
      app.get("/api/sucesos", { config: { permiso: { accion: "leer", recurso: "sucesos.suceso" } } }, async () => []);
    };
    api = await iniciarApi({
      configuracion: configuracionDePrueba(base.url),
      log: crearLog("silent"),
      modulos: [protegido],
      verificar,
    });
    const respuesta = await fetch(`${api.url}/api/sucesos`);
    expect(respuesta.status).toBe(401);
    expect(respuesta.headers.get("content-type")).toContain("application/problem+json");
  }, 60_000);
});
