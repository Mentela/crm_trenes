import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import Fastify from "fastify";
import { afterEach, describe, expect, it } from "vitest";
import { configuracionDesdeEntorno } from "./configuracion.ts";
import { instrumentacionHttp } from "./http.ts";
import { iniciarObservabilidad, type Observabilidad } from "./observabilidad.ts";

type Recibido = { ruta: string; cuerpo: string };

/** Un receptor OTLP/HTTP real en un puerto libre: el exportador habla HTTP de verdad, sin dobles. */
async function receptorOtlp(estado = 200) {
  const recibidos: Recibido[] = [];
  const servidor: Server = createServer((req, res) => {
    let cuerpo = "";
    req.on("data", (parte) => {
      cuerpo += parte;
    });
    req.on("end", () => {
      recibidos.push({ ruta: req.url ?? "", cuerpo });
      res.writeHead(estado, { "content-type": "application/json" }).end("{}");
    });
  });
  await new Promise<void>((listo) => servidor.listen(0, "127.0.0.1", listo));
  const { port } = servidor.address() as AddressInfo;
  return {
    recibidos,
    endpoint: `http://127.0.0.1:${port}`,
    cerrar: () => new Promise<void>((listo) => servidor.close(() => listo())),
  };
}

const pendientes: (() => Promise<unknown>)[] = [];
afterEach(async () => {
  for (const cerrar of pendientes.splice(0).reverse()) await cerrar();
});

function appCon(obs: Observabilidad) {
  const http = instrumentacionHttp(obs);
  const app = Fastify({ genReqId: http.genReqId, requestIdHeader: false });
  http.registrar(app);
  app.addHook("onRequest", async (request, reply) => {
    reply.header("x-trace-id", request.id);
  });
  app.get("/sucesos/:id", async () => ({ ok: true }));
  pendientes.push(() => app.close());
  return app;
}

describe("exportador OTLP/HTTP", () => {
  it("manda la traza de un request y la latencia por ruta al colector configurado", async () => {
    const receptor = await receptorOtlp();
    pendientes.push(receptor.cerrar);
    const obs = iniciarObservabilidad(
      configuracionDesdeEntorno({ OTEL_EXPORTER_OTLP_ENDPOINT: receptor.endpoint }, "api"),
    );
    pendientes.push(() => obs.apagar());
    expect(obs.activa).toBe(true);
    const app = appCon(obs);

    const respuesta = await app.inject({ method: "GET", url: "/sucesos/9" });
    await obs.forzarEnvio();

    const trazas = receptor.recibidos
      .filter((r) => r.ruta === "/v1/traces")
      .map((r) => r.cuerpo)
      .join();
    const metricas = receptor.recibidos
      .filter((r) => r.ruta === "/v1/metrics")
      .map((r) => r.cuerpo)
      .join();
    expect(trazas).toContain(String(respuesta.headers["x-trace-id"]));
    expect(trazas).toContain("/sucesos/:id");
    expect(metricas).toContain("http.server.request.duration");
  });

  it("si el colector rechaza el envío, los requests siguen andando y el error se informa sin romper nada", async () => {
    // 400 no se reintenta: el exportador falla enseguida en vez de esperar el backoff de un 503.
    const receptor = await receptorOtlp(400);
    pendientes.push(receptor.cerrar);
    const fallas: unknown[] = [];
    const obs = iniciarObservabilidad({
      ...configuracionDesdeEntorno({ OTEL_EXPORTER_OTLP_ENDPOINT: receptor.endpoint }, "api"),
      alFallar: (error) => fallas.push(error),
    });
    pendientes.push(() => obs.apagar());
    const app = appCon(obs);

    expect((await app.inject({ method: "GET", url: "/sucesos/1" })).statusCode).toBe(200);
    await expect(obs.forzarEnvio()).resolves.toBeUndefined();
    // Un aviso por envío fallido (trazas y métricas), no uno más por el rechazo del flush forzado.
    expect(fallas).toHaveLength(2);
    await expect(obs.apagar()).resolves.toBeUndefined();
    expect(receptor.recibidos.some((r) => r.ruta === "/v1/traces")).toBe(true);
  });

  it("un envío periódico que falla también se avisa, sin que nadie fuerce el envío", async () => {
    const receptor = await receptorOtlp(400);
    pendientes.push(receptor.cerrar);
    const fallas: unknown[] = [];
    const obs = iniciarObservabilidad({
      servicio: "worker",
      otlp: { endpoint: receptor.endpoint, intervaloMetricasMs: 50 },
      alFallar: (error) => fallas.push(error),
    });
    pendientes.push(() => obs.apagar());
    obs.meter.createCounter("crm.prueba").add(1);

    const limite = Date.now() + 5_000;
    while (fallas.length === 0 && Date.now() < limite) await new Promise((listo) => setTimeout(listo, 20));
    expect(fallas.length).toBeGreaterThan(0);
    expect(receptor.recibidos.some((r) => r.ruta === "/v1/metrics")).toBe(true);
  });
});
