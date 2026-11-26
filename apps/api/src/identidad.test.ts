// La API monta el plugin de @crm/identidad (ADR 0004) y lo conecta con @crm/auditoria: integración contra la base.
import { ACCION_CONSULTA, verificarCadena } from "@crm/auditoria";
import { type BaseDePrueba, crearBaseDePrueba } from "@crm/db/pruebas";
import { USUARIOS_DE_EJEMPLO } from "@crm/identidad/pruebas";
import type { FastifyPluginAsync } from "fastify";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { crearApp } from "./app.ts";
import { baseMigrada, identidadDePrueba } from "./pruebas.test-utils.ts";

let base: BaseDePrueba;
beforeAll(async () => {
  base = await baseMigrada();
});
afterAll(() => base?.cerrar());

const moduloDeEjemplo: FastifyPluginAsync = async (app) => {
  app.get("/api/sucesos", { config: { permiso: { accion: "leer", recurso: "sucesos.suceso" } } }, async () => []);
  app.post("/api/sucesos", { config: { permiso: { accion: "escribir", recurso: "sucesos.suceso" } } }, async () => ({
    ok: true,
  }));
};

type Fila = { actor: string; accion: string; recurso: string; despues: Record<string, unknown> };
const registros = async () =>
  (await base.pool.query<Fila>("select actor, accion, recurso, despues from auditoria.registro order by secuencia"))
    .rows;

describe("identidad en la API", () => {
  it("REQ-PLA-006: una ruta sin config.permiso impide arrancar la app", async () => {
    const { verificar } = await identidadDePrueba();
    const sinPermiso: FastifyPluginAsync = async (app) => {
      app.get("/api/sin-permiso", async () => ({ ok: true }));
    };
    const app = crearApp({ db: base.db, verificar, modulos: [sinPermiso] });
    await expect(app.ready()).rejects.toThrow(/GET \/api\/sin-permiso no declara un permiso válido/);
    await app.close().catch(() => {});
  });

  it("REQ-PLA-006: las rutas de los módulos exigen token y rol", async () => {
    const { verificar, emisor } = await identidadDePrueba();
    const app = crearApp({ db: base.db, verificar, modulos: [moduloDeEjemplo] });
    try {
      const sinToken = await app.inject({ method: "GET", url: "/api/sucesos" });
      expect(sinToken.statusCode).toBe(401);
      expect(sinToken.headers["content-type"]).toContain("application/problem+json");

      const cnrt = { authorization: `Bearer ${await emisor.tokenDe(USUARIOS_DE_EJEMPLO.cnrt)}` };
      const escritura = await app.inject({ method: "POST", url: "/api/sucesos", headers: cnrt, payload: {} });
      expect(escritura.statusCode).toBe(403);
    } finally {
      await app.close();
    }
  });

  it("REQ-PLA-006: cada consulta de un usuario CNRT deja un registro en la cadena de auditoría", async () => {
    const { verificar, emisor } = await identidadDePrueba();
    const app = crearApp({ db: base.db, verificar, modulos: [moduloDeEjemplo] });
    try {
      const antes = (await registros()).length;
      const cnrt = USUARIOS_DE_EJEMPLO.cnrt;
      const respuesta = await app.inject({
        method: "GET",
        url: "/api/sucesos?ramal=C3&dni=123",
        headers: { authorization: `Bearer ${await emisor.tokenDe(cnrt)}` },
      });
      expect(respuesta.statusCode).toBe(200);

      const nuevos = (await registros()).slice(antes);
      expect(nuevos).toHaveLength(1);
      expect(nuevos[0]).toEqual({
        actor: `cnrt:${cnrt.id}`,
        accion: ACCION_CONSULTA,
        recurso: "sucesos.suceso",
        despues: { metodo: "GET", ruta: "/api/sucesos", url: "/api/sucesos", traceId: respuesta.headers["x-trace-id"] },
      });
      expect(JSON.stringify(nuevos)).not.toContain("dni");
      expect((await verificarCadena(base.db)).integra).toBe(true);
    } finally {
      await app.close();
    }
  });

  it("REQ-PLA-006: las consultas de otros roles no se auditan como consulta CNRT", async () => {
    const { verificar, emisor } = await identidadDePrueba();
    const app = crearApp({ db: base.db, verificar, modulos: [moduloDeEjemplo] });
    try {
      const antes = (await registros()).length;
      const respuesta = await app.inject({
        method: "GET",
        url: "/api/sucesos",
        headers: { authorization: `Bearer ${await emisor.tokenDe(USUARIOS_DE_EJEMPLO.concesionario)}` },
      });
      expect(respuesta.statusCode).toBe(200);
      expect(await registros()).toHaveLength(antes);
    } finally {
      await app.close();
    }
  });

  it("REQ-PLA-006: si la auditoría falla, la consulta de la CNRT no se responde", async () => {
    const { verificar, emisor } = await identidadDePrueba();

    // Una base sin las migraciones de @crm/auditoria: auditar no puede escribir.
    const sinAuditoria = await crearBaseDePrueba();
    const app = crearApp({ db: sinAuditoria.db, verificar, modulos: [moduloDeEjemplo] });
    try {
      const respuesta = await app.inject({
        method: "GET",
        url: "/api/sucesos",
        headers: { authorization: `Bearer ${await emisor.tokenDe(USUARIOS_DE_EJEMPLO.cnrt)}` },
      });
      expect(respuesta.statusCode).toBe(500);
      expect(respuesta.body).not.toContain("[]");
    } finally {
      await app.close();
      await sinAuditoria.cerrar();
    }
  });
});
