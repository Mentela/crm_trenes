import SwaggerParser from "@apidevtools/swagger-parser";
import { type BaseDePrueba, crearBaseDePrueba } from "@crm/db/pruebas";
import type { FastifyPluginAsync } from "fastify";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { crearApp } from "./app.ts";
import { RUTA_OPENAPI } from "./openapi.ts";
import { identidadDePrueba } from "./pruebas.test-utils.ts";

let base: BaseDePrueba;
beforeAll(async () => {
  base = await crearBaseDePrueba();
});
afterAll(() => base?.cerrar());

/** Un módulo de ejemplo, como los que se suman en registro.ts. */
const moduloDeEjemplo: FastifyPluginAsync = async (app) => {
  app.get(
    "/api/sucesos/:id",
    {
      config: { permiso: { accion: "leer", recurso: "sucesos.suceso" } },
      schema: {
        summary: "Detalle de un suceso",
        params: { type: "object", required: ["id"], properties: { id: { type: "string" } } },
        response: { 200: { type: "object", properties: { id: { type: "string" } } } },
      },
    },
    async (request) => ({ id: (request.params as { id: string }).id }),
  );
};

describe("OpenAPI", () => {
  it("/api/openapi.json es un OpenAPI 3.1 válido e incluye las rutas registradas", async () => {
    const { verificar } = await identidadDePrueba();
    const app = crearApp({ db: base.db, verificar, modulos: [moduloDeEjemplo] });
    try {
      const respuesta = await app.inject({ method: "GET", url: RUTA_OPENAPI });
      expect(respuesta.statusCode).toBe(200);
      const documento = respuesta.json();
      expect(documento.openapi).toBe("3.1.0");

      // El validador muta lo que recibe: se le pasa una copia.
      await expect(SwaggerParser.validate(structuredClone(documento))).resolves.toBeTruthy();

      expect(Object.keys(documento.paths)).toEqual(expect.arrayContaining(["/salud", "/api/sucesos/{id}"]));
      expect(documento.paths[RUTA_OPENAPI]).toBeUndefined();
      expect(documento.paths["/salud"].get.responses).toHaveProperty("503");
    } finally {
      await app.close();
    }
  });

  it("las rutas con permiso piden el token Bearer y las públicas no", async () => {
    const { verificar } = await identidadDePrueba();
    const app = crearApp({ db: base.db, verificar, modulos: [moduloDeEjemplo] });
    try {
      const documento = (await app.inject({ method: "GET", url: RUTA_OPENAPI })).json();
      expect(documento.components.securitySchemes.bearer).toMatchObject({ type: "http", scheme: "bearer" });
      expect(documento.paths["/api/sucesos/{id}"].get.security).toEqual([{ bearer: [] }]);
      expect(documento.paths["/salud"].get.security).toBeUndefined();
    } finally {
      await app.close();
    }
  });
});
