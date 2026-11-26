import { ErrorDeDominio } from "@crm/nucleo";
import { afterEach, describe, expect, it } from "vitest";
import { crearApp } from "./app.ts";

let app: ReturnType<typeof crearApp> | undefined;
afterEach(async () => {
  await app?.close();
  app = undefined;
});

describe("api", () => {
  it("responde la salud", async () => {
    app = crearApp();
    const respuesta = await app.inject({ method: "GET", url: "/salud" });
    expect(respuesta.statusCode).toBe(200);
    expect(respuesta.json()).toEqual({ estado: "ok" });
  });

  it("REQ-PLA-001: un error de dominio sale como problem+json", async () => {
    app = crearApp();
    app.get("/prueba-error", async () => {
      throw new ErrorDeDominio({ codigo: "plazo-vencido", titulo: "El plazo venció", estado: 409 });
    });
    const respuesta = await app.inject({ method: "GET", url: "/prueba-error" });
    expect(respuesta.statusCode).toBe(409);
    expect(respuesta.headers["content-type"]).toContain("application/problem+json");
    expect(respuesta.json()).toMatchObject({ codigo: "plazo-vencido", status: 409, instance: "/prueba-error" });
  });

  it("REQ-PLA-001: un JSON mal formado es 400, no 500", async () => {
    app = crearApp();
    app.post("/prueba-json", async () => ({ ok: true }));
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
    app = crearApp();
    app.post(
      "/prueba-validacion",
      { schema: { body: { type: "object", required: ["km"], properties: { km: { type: "number" } } } } },
      async () => ({ ok: true }),
    );
    const respuesta = await app.inject({ method: "POST", url: "/prueba-validacion", payload: {} });
    expect(respuesta.statusCode).toBe(400);
    expect(respuesta.json()).toMatchObject({ codigo: "validacion", errores: [{ campo: "km" }] });
  });

  it("REQ-PLA-001: una ruta inexistente responde 404 como problem+json", async () => {
    app = crearApp();
    const respuesta = await app.inject({ method: "GET", url: "/no-existe?x=1" });
    expect(respuesta.statusCode).toBe(404);
    expect(respuesta.headers["content-type"]).toContain("application/problem+json");
    expect(respuesta.json()).toMatchObject({ status: 404, codigo: "http-404", instance: "/no-existe" });
  });

  it("REQ-PLA-001: el problema no refleja la query string", async () => {
    app = crearApp();
    app.get("/prueba-query", async () => {
      throw new ErrorDeDominio({ codigo: "x", titulo: "X", estado: 409 });
    });
    const respuesta = await app.inject({ method: "GET", url: "/prueba-query?token=secreto&dni=123" });
    expect(respuesta.json().instance).toBe("/prueba-query");
    expect(respuesta.body).not.toContain("secreto");
  });

  it("REQ-PLA-001: un error inesperado sale como 500 sin el mensaje interno", async () => {
    app = crearApp();
    app.get("/prueba-falla", async () => {
      throw new Error("detalle interno");
    });
    const respuesta = await app.inject({ method: "GET", url: "/prueba-falla" });
    expect(respuesta.statusCode).toBe(500);
    expect(respuesta.body).not.toContain("detalle interno");
  });
});
