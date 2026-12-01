// La API monta el plugin de @crm/identidad (ADR 0004) y lo conecta con @crm/auditoria: integración contra la base.
import { ACCION_CONSULTA, verificarCadena } from "@crm/auditoria";
import { type BaseDePrueba, crearBaseDePrueba } from "@crm/db/pruebas";
import type { Rol, Usuario } from "@crm/identidad";
import { USUARIOS_DE_EJEMPLO } from "@crm/identidad/pruebas";
import type { FastifyPluginAsync } from "fastify";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { crearApp } from "./app.ts";
import { ACCION_ESCRITURA } from "./auditoria.ts";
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

// Rutas reservadas (T1-86, T1-103): la API audita cada uso con el motivo y el momento que da el plugin, y un token
// válido con un rol reservado que no corresponde recibe el 403 propio de identidad (T1-112), no un 401.
const EMPRESA_CONCESIONARIA = USUARIOS_DE_EJEMPLO.concesionario.empresa;
const conRoles = (usuario: Usuario, ...roles: Rol[]): Usuario => ({
  ...usuario,
  roles: [...usuario.roles, ...roles],
});
const administrador = conRoles(USUARIOS_DE_EJEMPLO.concesionario, "administracion");
const CON_EMPRESA = { empresaConcesionaria: EMPRESA_CONCESIONARIA };

const moduloReservado: FastifyPluginAsync = async (app) => {
  // Técnico 9.2.6: la exportación completa al final de la concesión.
  app.get("/api/exportacion", { config: { permiso: { rol: "administracion", recurso: "exportacion" } } }, async () => ({
    todo: "la concesión",
  }));
  app.post(
    "/api/exportacion",
    { config: { permiso: { rol: "administracion", accion: "escribir", recurso: "exportacion" } } },
    async () => ({ ok: true }),
  );
  // Ley 25.326: datos personales protegidos. Una lectura por POST (el cuerpo lleva el motivo): sigue siendo consulta.
  app.post(
    "/api/testigos/lecturas",
    { config: { permiso: { rol: "datos_reservados", accion: "leer", recurso: "sucesos.testigo" } } },
    async () => ({ nombre: "dato-reservado" }),
  );
};

describe("rutas reservadas en la API", () => {
  // Un objeto y no un parámetro con valor por omisión: `undefined` explícito es «sin empresa configurada».
  async function appReservada({ empresaConcesionaria }: { empresaConcesionaria?: string } = CON_EMPRESA) {
    const { verificar, emisor } = await identidadDePrueba({ empresaConcesionaria });
    const app = crearApp({ db: base.db, verificar, modulos: [moduloReservado] });
    const pedir = async (usuario: Usuario, method: "GET" | "POST", url: string) =>
      app.inject({
        method,
        url,
        headers: { authorization: `Bearer ${await emisor.tokenDe(usuario)}` },
        ...(method === "POST" ? { payload: {} } : {}),
      });
    return { app, pedir };
  }

  it("REQ-PLA-006: la lectura de una ruta de administración se audita como consulta, con el motivo y el momento", async () => {
    const { app, pedir } = await appReservada();
    try {
      const antes = (await registros()).length;
      const desde = Date.now();
      const respuesta = await pedir(administrador, "GET", "/api/exportacion?desde=2027-01-01");
      expect(respuesta.statusCode).toBe(200);

      const nuevos = (await registros()).slice(antes);
      expect(nuevos).toEqual([
        {
          actor: `usuario:${administrador.id}`,
          accion: ACCION_CONSULTA,
          recurso: "exportacion",
          despues: {
            metodo: "GET",
            ruta: "/api/exportacion",
            url: "/api/exportacion",
            traceId: respuesta.headers["x-trace-id"],
            motivo: "administracion",
            momento: expect.stringMatching(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/),
          },
        },
      ]);
      const momento = Date.parse(String(nuevos[0]?.despues.momento));
      expect(momento).toBeGreaterThanOrEqual(desde);
      expect(momento).toBeLessThanOrEqual(Date.now());
      expect((await verificarCadena(base.db)).integra).toBe(true);
    } finally {
      await app.close();
    }
  });

  it("REQ-PLA-006: una escritura en una ruta de administración se audita como escritura, no como consulta", async () => {
    const { app, pedir } = await appReservada();
    try {
      const antes = (await registros()).length;
      const respuesta = await pedir(administrador, "POST", "/api/exportacion");
      expect(respuesta.statusCode).toBe(200);

      const nuevos = (await registros()).slice(antes);
      expect(nuevos).toHaveLength(1);
      expect(nuevos[0]).toMatchObject({
        actor: `usuario:${administrador.id}`,
        accion: ACCION_ESCRITURA,
        recurso: "exportacion",
        despues: { metodo: "POST", ruta: "/api/exportacion", motivo: "administracion" },
      });
      expect(ACCION_ESCRITURA).not.toBe(ACCION_CONSULTA);
    } finally {
      await app.close();
    }
  });

  it("REQ-PLA-006: una lectura de datos reservados por POST se audita como consulta, con su motivo", async () => {
    const { app, pedir } = await appReservada();
    try {
      const antes = (await registros()).length;
      const reservado = conRoles(USUARIOS_DE_EJEMPLO.concesionario, "datos_reservados");
      const respuesta = await pedir(reservado, "POST", "/api/testigos/lecturas");
      expect(respuesta.statusCode).toBe(200);

      const nuevos = (await registros()).slice(antes);
      expect(nuevos).toHaveLength(1);
      expect(nuevos[0]).toMatchObject({
        actor: `usuario:${reservado.id}`,
        accion: ACCION_CONSULTA,
        recurso: "sucesos.testigo",
        despues: { metodo: "POST", ruta: "/api/testigos/lecturas", motivo: "datos_reservados" },
      });
    } finally {
      await app.close();
    }
  });

  it("REQ-PLA-006: un token válido con un rol reservado que no corresponde recibe 403 rol-reservado-no-habilitado, no 401", async () => {
    const casos: { caso: string; empresaConcesionaria: string | undefined; usuario: Usuario }[] = [
      {
        caso: "de otra empresa",
        empresaConcesionaria: EMPRESA_CONCESIONARIA,
        usuario: { ...administrador, empresa: "otra-empresa" },
      },
      { caso: "sin empresa concesionaria configurada", empresaConcesionaria: undefined, usuario: administrador },
      {
        caso: "combinado con un rol que no lo admite",
        empresaConcesionaria: EMPRESA_CONCESIONARIA,
        usuario: conRoles(administrador, "operador"),
      },
    ];
    for (const { caso, empresaConcesionaria, usuario } of casos) {
      const { app, pedir } = await appReservada({ empresaConcesionaria });
      try {
        const antes = (await registros()).length;
        const respuesta = await pedir(usuario, "GET", "/api/exportacion");
        expect(respuesta.statusCode, caso).toBe(403);
        expect(respuesta.headers["content-type"], caso).toContain("application/problem+json");
        expect(respuesta.headers["www-authenticate"], caso).toBeUndefined();
        expect(respuesta.json(), caso).toMatchObject({ status: 403, codigo: "rol-reservado-no-habilitado" });
        expect(respuesta.body, caso).not.toContain("la concesión");
        expect(await registros(), caso).toHaveLength(antes);
      } finally {
        await app.close();
      }
    }
  });
});
