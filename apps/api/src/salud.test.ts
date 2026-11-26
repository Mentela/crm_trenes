import { createServer, type Server, type Socket } from "node:net";
import { crearDb, crearPool } from "@crm/db";
import { type BaseDePrueba, crearBaseDePrueba } from "@crm/db/pruebas";
import type { Verificador } from "@crm/identidad";
import { ErrorDeDominio } from "@crm/nucleo";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { crearApp, type OpcionesApp } from "./app.ts";
import { identidadDePrueba } from "./pruebas.test-utils.ts";

let base: BaseDePrueba<object>;
let verificar: Verificador;
let app: ReturnType<typeof crearApp> | undefined;
const aCerrar: (() => Promise<unknown>)[] = [];

beforeAll(async () => {
  base = await crearBaseDePrueba<object>();
  ({ verificar } = await identidadDePrueba());
});
afterEach(async () => {
  await app?.close();
  app = undefined;
  for (const cerrar of aCerrar.splice(0)) await cerrar();
});
afterAll(() => base?.cerrar());

// Toda ruta declara su permiso (ADR 0004, REQ-PLA-006): las de prueba son públicas.
const publica = { config: { permiso: "publico" as const } };
const crear = (extra: Partial<OpcionesApp> = {}) => crearApp({ db: base.db, verificar, ...extra });

/** Un "PostgreSQL" que acepta la conexión y nunca contesta: la base colgada. */
async function baseColgada(): Promise<{ url: string }> {
  const sockets: Socket[] = [];
  const servidor: Server = createServer((socket) => sockets.push(socket));
  await new Promise<void>((listo) => servidor.listen(0, "127.0.0.1", listo));
  aCerrar.push(async () => {
    for (const s of sockets) s.destroy();
    await new Promise((listo) => servidor.close(listo));
  });
  const { port } = servidor.address() as { port: number };
  return { url: `postgres://crm:crm@127.0.0.1:${port}/crm` };
}

/** Un puerto donde no escucha nadie: la conexión se rechaza. */
async function puertoSinNadie(): Promise<number> {
  const servidor = createServer();
  await new Promise<void>((listo) => servidor.listen(0, "127.0.0.1", listo));
  const { port } = servidor.address() as { port: number };
  await new Promise((listo) => servidor.close(listo));
  return port;
}

describe("api", () => {
  it("responde la salud", async () => {
    app = crear();
    const respuesta = await app.inject({ method: "GET", url: "/salud" });
    expect(respuesta.statusCode).toBe(200);
    expect(respuesta.json()).toEqual({ estado: "ok" });
  });

  it("REQ-PLA-010: /salud devuelve 503 si la base no acepta conexiones", async () => {
    const puerto = await puertoSinNadie();
    const pool = crearPool({ url: `postgres://crm:crm@127.0.0.1:${puerto}/crm`, connectionTimeoutMillis: 2000 });
    aCerrar.push(() => pool.end());
    app = crear({ db: crearDb<object>(pool) });

    const respuesta = await app.inject({ method: "GET", url: "/salud" });
    expect(respuesta.statusCode).toBe(503);
    expect(respuesta.headers["content-type"]).toContain("application/problem+json");
    expect(respuesta.json()).toMatchObject({ status: 503, codigo: "base-sin-respuesta", instance: "/salud" });
    expect(respuesta.json().traceId).toBe(respuesta.headers["x-trace-id"]);
  });

  it("REQ-PLA-010: /salud devuelve 503 si la base no contesta dentro del tope", async () => {
    const colgada = await baseColgada();
    const pool = crearPool({ url: colgada.url, connectionTimeoutMillis: 1500 });
    aCerrar.unshift(() => pool.end());
    app = crear({ db: crearDb<object>(pool), saludTimeoutMs: 300 });

    const inicio = Date.now();
    const respuesta = await app.inject({ method: "GET", url: "/salud" });
    expect(respuesta.statusCode).toBe(503);
    expect(respuesta.json()).toMatchObject({ codigo: "base-sin-respuesta" });
    expect(Date.now() - inicio).toBeLessThan(1500);
  });

  it("REQ-PLA-010: /salud vuelve a 200 cuando la base responde (no queda en caché)", async () => {
    app = crear();
    expect((await app.inject({ method: "GET", url: "/salud" })).statusCode).toBe(200);
    expect((await app.inject({ method: "GET", url: "/salud" })).statusCode).toBe(200);
  });

  it("REQ-PLA-001: un error de dominio sale como problem+json", async () => {
    app = crear();
    app.get("/prueba-error", publica, async () => {
      throw new ErrorDeDominio({ codigo: "plazo-vencido", titulo: "El plazo venció", estado: 409 });
    });
    const respuesta = await app.inject({ method: "GET", url: "/prueba-error" });
    expect(respuesta.statusCode).toBe(409);
    expect(respuesta.headers["content-type"]).toContain("application/problem+json");
    expect(respuesta.json()).toMatchObject({ codigo: "plazo-vencido", status: 409, instance: "/prueba-error" });
  });

  it("REQ-PLA-001: un JSON mal formado es 400, no 500", async () => {
    app = crear();
    app.post("/prueba-json", publica, async () => ({ ok: true }));
    const respuesta = await app.inject({
      method: "POST",
      url: "/prueba-json",
      headers: { "content-type": "application/json" },
      payload: "{no es json",
    });
    expect(respuesta.statusCode).toBe(400);
    expect(respuesta.json()).toMatchObject({ status: 400, codigo: "http-400", title: "Solicitud inválida" });
  });

  it("REQ-PLA-001: un error de validación es 400 con el detalle por campo", async () => {
    app = crear();
    app.post(
      "/prueba-validacion",
      { ...publica, schema: { body: { type: "object", required: ["km"], properties: { km: { type: "number" } } } } },
      async () => ({ ok: true }),
    );
    const respuesta = await app.inject({ method: "POST", url: "/prueba-validacion", payload: {} });
    expect(respuesta.statusCode).toBe(400);
    expect(respuesta.json()).toMatchObject({ codigo: "validacion", errores: [{ campo: "km" }] });
  });

  it("REQ-PLA-001: una ruta inexistente responde 404 como problem+json", async () => {
    app = crear();
    const respuesta = await app.inject({ method: "GET", url: "/no-existe?x=1" });
    expect(respuesta.statusCode).toBe(404);
    expect(respuesta.headers["content-type"]).toContain("application/problem+json");
    expect(respuesta.json()).toMatchObject({ status: 404, codigo: "http-404", instance: "/no-existe" });
  });

  it("REQ-PLA-001: el problema no refleja la query string", async () => {
    app = crear();
    app.get("/prueba-query", publica, async () => {
      throw new ErrorDeDominio({ codigo: "x", titulo: "X", estado: 409 });
    });
    const respuesta = await app.inject({ method: "GET", url: "/prueba-query?token=secreto&dni=123" });
    expect(respuesta.json().instance).toBe("/prueba-query");
    expect(respuesta.body).not.toContain("secreto");
  });

  it("REQ-PLA-001: un error inesperado sale como 500 sin el mensaje interno", async () => {
    app = crear();
    app.get("/prueba-falla", publica, async () => {
      throw new Error("detalle interno");
    });
    const respuesta = await app.inject({ method: "GET", url: "/prueba-falla" });
    expect(respuesta.statusCode).toBe(500);
    expect(respuesta.body).not.toContain("detalle interno");
  });
});
