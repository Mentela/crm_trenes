import { Writable } from "node:stream";
import { type BaseDePrueba, crearBaseDePrueba } from "@crm/db/pruebas";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { crearApp } from "./app.ts";
import { crearLog } from "./log.ts";
import { identidadDePrueba } from "./pruebas.test-utils.ts";

let base: BaseDePrueba;
beforeAll(async () => {
  base = await crearBaseDePrueba();
});
afterAll(() => base?.cerrar());

function capturar() {
  const lineas: Record<string, unknown>[] = [];
  const destino = new Writable({
    write(parte, _codificacion, listo) {
      for (const linea of String(parte).split("\n").filter(Boolean)) lineas.push(JSON.parse(linea));
      listo();
    },
  });
  return { lineas, log: crearLog("info", destino) };
}

describe("logs de la API", () => {
  it("cada request tiene su traceId: en el log, en el encabezado y en el problem+json", async () => {
    const { lineas, log } = capturar();
    const { verificar } = await identidadDePrueba();
    const app = crearApp({ db: base.db, verificar, log });
    try {
      const uno = await app.inject({ method: "GET", url: "/no-existe" });
      const otro = await app.inject({ method: "GET", url: "/no-existe" });
      const traceId = uno.headers["x-trace-id"];
      expect(traceId).toMatch(/^[0-9a-f-]{36}$/);
      expect(otro.headers["x-trace-id"]).not.toBe(traceId);
      expect(uno.json().traceId).toBe(traceId);

      const delRequest = lineas.filter((l) => l.traceId === traceId);
      expect(delRequest.map((l) => l.msg)).toEqual(expect.arrayContaining(["incoming request", "request completed"]));
      for (const linea of delRequest) expect(linea).toMatchObject({ proceso: "api" });
    } finally {
      await app.close();
    }
  });

  it("el traceId lo genera la API aunque el cliente mande uno", async () => {
    const { verificar } = await identidadDePrueba();
    const app = crearApp({ db: base.db, verificar });
    try {
      const respuesta = await app.inject({ method: "GET", url: "/salud", headers: { "request-id": "imitado" } });
      expect(respuesta.headers["x-trace-id"]).not.toBe("imitado");
    } finally {
      await app.close();
    }
  });

  it("no registra la query string ni el token de acceso", async () => {
    const { lineas, log } = capturar();
    const { verificar } = await identidadDePrueba();
    const app = crearApp({ db: base.db, verificar, log });
    try {
      await app.inject({
        method: "GET",
        url: "/salud?dni=12345678",
        headers: { authorization: "Bearer token-secreto" },
      });
      const texto = JSON.stringify(lineas);
      expect(texto).toContain('"url":"/salud"');
      expect(texto).not.toContain("12345678");
      expect(texto).not.toContain("token-secreto");
    } finally {
      await app.close();
    }
  });
});
