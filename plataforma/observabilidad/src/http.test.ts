import { Writable } from "node:stream";
import { setTimeout as esperar } from "node:timers/promises";
import { SpanKind, SpanStatusCode } from "@opentelemetry/api";
import Fastify, { type FastifyBaseLogger, type FastifyInstance, LogController } from "fastify";
import pino from "pino";
import { afterEach, describe, expect, it } from "vitest";
import { configuracionDesdeEntorno } from "./configuracion.ts";
import { instrumentacionHttp } from "./http.ts";
import { iniciarObservabilidad, type Observabilidad } from "./observabilidad.ts";
import { latenciasPorRuta } from "./percentiles.ts";
import { observabilidadDePrueba } from "./pruebas.ts";

const abiertos: { app: FastifyInstance; obs: Observabilidad }[] = [];
afterEach(async () => {
  for (const { app, obs } of abiertos.splice(0)) {
    await app.close();
    await obs.apagar();
  }
});

function capturarLog() {
  const lineas: Record<string, unknown>[] = [];
  const destino = new Writable({
    write(parte, _codificacion, listo) {
      for (const linea of String(parte).split("\n").filter(Boolean)) lineas.push(JSON.parse(linea));
      listo();
    },
  });
  return { lineas, log: pino({ level: "info" }, destino) };
}

/** Igual que apps/api: el id del request es el traceId y Fastify lo pone en cada línea del log. */
function crearApp(obs: Observabilidad, log: FastifyBaseLogger = pino({ level: "silent" })) {
  const http = instrumentacionHttp(obs);
  const app = Fastify({
    loggerInstance: log,
    genReqId: http.genReqId,
    requestIdHeader: false,
    logController: new LogController({ requestIdLogLabel: "traceId" }),
  });
  http.registrar(app);
  app.addHook("onRequest", async (request, reply) => {
    reply.header("x-trace-id", request.id);
  });
  app.get("/sucesos/:id", async (request) => ({ id: (request.params as { id: string }).id }));
  app.get("/rapida", async () => ({ ok: true }));
  app.get("/lenta", async () => {
    await esperar(120);
    return { ok: true };
  });
  app.get("/rota", async () => {
    throw new Error("falla interna");
  });
  abiertos.push({ app, obs });
  return app;
}

describe("trazas de cada request HTTP", () => {
  it("un request genera una traza con el traceId que aparece en el log", async () => {
    const prueba = observabilidadDePrueba("api");
    const { lineas, log } = capturarLog();
    const app = crearApp(prueba.obs, log);

    const respuesta = await app.inject({ method: "GET", url: "/sucesos/42?dni=12345678" });
    expect(respuesta.statusCode).toBe(200);
    await prueba.obs.forzarEnvio();

    const spans = prueba.spans();
    expect(spans).toHaveLength(1);
    const [span] = spans;
    const traceId = span?.spanContext().traceId;
    expect(traceId).toMatch(/^[0-9a-f]{32}$/);
    expect(respuesta.headers["x-trace-id"]).toBe(traceId);

    const delRequest = lineas.filter((l) => l.traceId === traceId).map((l) => l.msg);
    expect(delRequest).toEqual(expect.arrayContaining(["incoming request", "request completed"]));

    expect(span?.name).toBe("GET /sucesos/:id");
    expect(span?.kind).toBe(SpanKind.SERVER);
    expect(span?.attributes).toMatchObject({
      "http.request.method": "GET",
      "http.route": "/sucesos/:id",
      "http.response.status_code": 200,
    });
    // La ruta va con su patrón: ni el id ni la query string (pueden traer datos personales) llegan a la traza.
    expect(JSON.stringify(span?.attributes)).not.toContain("12345678");
    expect(span?.resource.attributes["service.name"]).toBe("api");
  });

  it("cada request tiene su propia traza", async () => {
    const prueba = observabilidadDePrueba("api");
    const app = crearApp(prueba.obs);
    const uno = await app.inject({ method: "GET", url: "/rapida" });
    const otro = await app.inject({ method: "GET", url: "/rapida" });
    expect(uno.headers["x-trace-id"]).not.toBe(otro.headers["x-trace-id"]);
    await prueba.obs.forzarEnvio();
    expect(new Set(prueba.spans().map((s) => s.spanContext().traceId)).size).toBe(2);
  });

  it("un 5xx marca la traza con error; un 404 sin ruta no abre una serie por URL", async () => {
    const prueba = observabilidadDePrueba("api");
    const app = crearApp(prueba.obs);
    expect((await app.inject({ method: "GET", url: "/rota" })).statusCode).toBe(500);
    expect((await app.inject({ method: "GET", url: "/no-existe/123" })).statusCode).toBe(404);
    await prueba.obs.forzarEnvio();

    const [rota, inexistente] = prueba.spans();
    expect(rota?.status.code).toBe(SpanStatusCode.ERROR);
    expect(rota?.attributes["http.response.status_code"]).toBe(500);
    expect(inexistente?.status.code).toBe(SpanStatusCode.UNSET);
    expect(inexistente?.name).toBe("GET (sin ruta)");
    expect(JSON.stringify(inexistente?.attributes)).not.toContain("123");
  });
});

describe("latencia por ruta", () => {
  it("la métrica de latencia permite calcular el p95 de cada ruta", async () => {
    const prueba = observabilidadDePrueba("api");
    const app = crearApp(prueba.obs);
    for (let i = 0; i < 5; i++) {
      await app.inject({ method: "GET", url: "/rapida" });
      await app.inject({ method: "GET", url: "/lenta" });
    }
    await app.inject({ method: "GET", url: "/sucesos/1" });

    const latencias = latenciasPorRuta(await prueba.metricas());
    const rapida = latencias.get("GET /rapida");
    const lenta = latencias.get("GET /lenta");
    expect(rapida?.cantidad).toBe(5);
    expect(lenta?.cantidad).toBe(5);
    expect(latencias.get("GET /sucesos/:id")?.cantidad).toBe(1);
    // /lenta tarda al menos 120 ms; /rapida responde sin esperar.
    expect(lenta?.p95).toBeGreaterThanOrEqual(0.1);
    expect(rapida?.p95).toBeLessThan(lenta?.p95 ?? 0);
  });
});

describe("sin exportador configurado", () => {
  it("no hace nada ni falla: los requests responden, el traceId sigue en el log y apagar no espera a nadie", async () => {
    const obs = iniciarObservabilidad(configuracionDesdeEntorno({}, "api"));
    expect(obs.activa).toBe(false);
    const { lineas, log } = capturarLog();
    const app = crearApp(obs, log);

    const respuesta = await app.inject({ method: "GET", url: "/sucesos/7" });
    expect(respuesta.statusCode).toBe(200);
    const traceId = respuesta.headers["x-trace-id"];
    expect(traceId).toMatch(/^[0-9a-f]{32}$/);
    expect(lineas.filter((l) => l.traceId === traceId).length).toBeGreaterThan(0);

    const otro = await app.inject({ method: "GET", url: "/sucesos/7" });
    expect(otro.headers["x-trace-id"]).not.toBe(traceId);
    expect((await app.inject({ method: "GET", url: "/rota" })).statusCode).toBe(500);

    await expect(obs.forzarEnvio()).resolves.toBeUndefined();
    await expect(obs.apagar()).resolves.toBeUndefined();
  });
});
