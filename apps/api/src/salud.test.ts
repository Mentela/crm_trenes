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
