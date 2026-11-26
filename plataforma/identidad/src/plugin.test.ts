import { aProblema, relojFijo } from "@crm/nucleo";
import Fastify, { type FastifyInstance } from "fastify";
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { exigir } from "./permisos.ts";
import { type ConsultaAuditable, identidad, usuarioDe } from "./plugin.ts";
import { crearEmisorDePrueba, type EmisorDePrueba, USUARIOS_DE_EJEMPLO } from "./pruebas.ts";
import { crearVerificador } from "./verificador.ts";

const EMISOR = "http://localhost:8080/realms/crm";
let emisor: EmisorDePrueba;
let otroEmisor: EmisorDePrueba;
let app: FastifyInstance | undefined;
let auditadas: ConsultaAuditable[];

beforeAll(async () => {
  emisor = await crearEmisorDePrueba({ emisor: EMISOR });
  otroEmisor = await crearEmisorDePrueba({ emisor: EMISOR });
});

afterEach(async () => {
  await app?.close();
  app = undefined;
});

/** App mínima con el plugin y dos rutas de sucesos que aplican el alcance por recurso. */
async function crearApp(opciones: { auditar?: (c: ConsultaAuditable) => Promise<void>; ahora?: Date } = {}) {
  auditadas = [];
  const instancia = Fastify();
  // Como en apps/api: los errores de dominio salen como problem+json.
  instancia.setErrorHandler((error, request, reply) => {
    const problema = aProblema(error, { instance: request.url.split("?")[0] ?? request.url });
    reply.status(problema.status).type("application/problem+json").send(problema);
  });
  await instancia.register(identidad, {
    verificar: crearVerificador({
      emisor: EMISOR,
      audiencia: emisor.audiencia,
      claves: emisor.claves,
      ...(opciones.ahora ? { reloj: relojFijo(opciones.ahora) } : {}),
    }),
    auditarConsulta:
      opciones.auditar ??
      (async (consulta) => {
        auditadas.push(consulta);
      }),
  });
  instancia.get("/salud", { config: { permiso: "publico" } }, async () => ({ estado: "ok" }));
  instancia.get<{ Params: { ramal: string } }>(
    "/sucesos/:ramal",
    { config: { permiso: { accion: "leer", recurso: "suceso" } } },
    async (request) => {
      const { ramal } = request.params;
      exigir(usuarioDe(request), "leer", {
        tipo: "Suceso",
        id: "suc-1",
        empresa: "concesionaria",
        linea: "belgrano",
        ramal,
      });
      return { id: "suc-1", ramal };
    },
  );
  instancia.post("/sucesos", { config: { permiso: { accion: "escribir", recurso: "suceso" } } }, async () => ({
    ok: true,
  }));
  app = instancia;
  return instancia;
}

const conToken = (token: string) => ({ authorization: `Bearer ${token}` });

describe("rutas con permiso declarado", () => {
  it("REQ-PLA-006: registrar una ruta sin permiso declarado lanza al arrancar", async () => {
    const instancia = await crearApp();
    expect(() => instancia.get("/sin-permiso", async () => ({}))).toThrow(/permiso/);
  });

  it("REQ-PLA-006: un permiso mal formado también lanza al registrar", async () => {
    const instancia = await crearApp();
    expect(() =>
      instancia.get(
        "/permiso-raro",
        { config: { permiso: { accion: "borrar", recurso: "" } as never } },
        async () => ({}),
      ),
    ).toThrow(/permiso/);
  });

  it("REQ-PLA-006: aplica también a las rutas registradas dentro de otros plugins", async () => {
    const instancia = Fastify();
    app = instancia;
    await instancia.register(identidad, {
      verificar: crearVerificador({ emisor: EMISOR, audiencia: "crm-api" }),
      auditarConsulta: async () => {},
    });
    instancia.register(async (hijo) => {
      hijo.get("/hija", async () => ({}));
    });
    await expect(instancia.ready()).rejects.toThrow(/permiso/);
  });

  it("REQ-PLA-006: una ruta registrada antes que el plugin no queda abierta", async () => {
    const instancia = Fastify();
    app = instancia;
    instancia.get("/anterior", async () => ({ secreto: "dato" }));
    await instancia.register(identidad, {
      verificar: crearVerificador({ emisor: EMISOR, audiencia: "crm-api" }),
      auditarConsulta: async () => {},
    });
    const respuesta = await instancia.inject({ method: "GET", url: "/anterior" });
    expect(respuesta.statusCode).toBe(500);
    expect(respuesta.body).not.toContain("dato");
  });

  it("una ruta inexistente sigue respondiendo 404", async () => {
    const respuesta = await (await crearApp()).inject({ method: "GET", url: "/no-existe" });
    expect(respuesta.statusCode).toBe(404);
  });

  it("una ruta pública responde sin token", async () => {
    const respuesta = await (await crearApp()).inject({ method: "GET", url: "/salud" });
    expect(respuesta.statusCode).toBe(200);
  });
});

describe("autenticación", () => {
  it("sin token responde 401 problem+json y pide Bearer", async () => {
    const respuesta = await (await crearApp()).inject({ method: "GET", url: "/sucesos/C3" });
    expect(respuesta.statusCode).toBe(401);
    expect(respuesta.headers["content-type"]).toContain("application/problem+json");
    expect(respuesta.headers["www-authenticate"]).toBe('Bearer realm="crm"');
    expect(respuesta.json()).toMatchObject({ status: 401, codigo: "no-autenticado", instance: "/sucesos/C3" });
  });

  it("token vencido → 401 problem+json con código token-vencido", async () => {
    const token = await emisor.tokenDe(USUARIOS_DE_EJEMPLO.concesionario, { expiraEn: "5m" });
    const instancia = await crearApp({ ahora: new Date(Date.now() + 60 * 60 * 1000) });
    const respuesta = await instancia.inject({ method: "GET", url: "/sucesos/C3", headers: conToken(token) });
    expect(respuesta.statusCode).toBe(401);
    expect(respuesta.headers["content-type"]).toContain("application/problem+json");
    expect(respuesta.headers["www-authenticate"]).toContain('error="invalid_token"');
    expect(respuesta.json()).toMatchObject({ status: 401, codigo: "token-vencido" });
  });

  it("firma inválida → 401 problem+json", async () => {
    const token = await otroEmisor.tokenDe(USUARIOS_DE_EJEMPLO.concesionario);
    const respuesta = await (await crearApp()).inject({
      method: "GET",
      url: "/sucesos/C3",
      headers: conToken(token),
    });
    expect(respuesta.statusCode).toBe(401);
    expect(respuesta.headers["content-type"]).toContain("application/problem+json");
    expect(respuesta.json()).toMatchObject({ status: 401, codigo: "no-autenticado" });
  });

  it("emisor distinto → 401 problem+json", async () => {
    const token = await emisor.tokenDe(USUARIOS_DE_EJEMPLO.concesionario, { emisor: "https://otro/realms/crm" });
    const respuesta = await (await crearApp()).inject({
      method: "GET",
      url: "/sucesos/C3",
      headers: conToken(token),
    });
    expect(respuesta.statusCode).toBe(401);
    expect(respuesta.headers["content-type"]).toContain("application/problem+json");
    expect(respuesta.json()).toMatchObject({ status: 401, codigo: "no-autenticado" });
  });

  it("un encabezado Authorization que no es Bearer responde 401", async () => {
    const respuesta = await (await crearApp()).inject({
      method: "GET",
      url: "/sucesos/C3",
      headers: { authorization: "Basic dXN1YXJpbzpjbGF2ZQ==" },
    });
    expect(respuesta.statusCode).toBe(401);
  });

  it("si Keycloak no responde, la request falla con 500 y no se atiende como anónima", async () => {
    const instancia = Fastify();
    app = instancia;
    await instancia.register(identidad, {
      verificar: async () => {
        throw new Error("JWKS inalcanzable");
      },
      auditarConsulta: async () => {},
    });
    instancia.get("/privada", { config: { permiso: { accion: "leer", recurso: "x" } } }, async () => "dato");
    const respuesta = await instancia.inject({ method: "GET", url: "/privada", headers: conToken("cualquiera") });
    expect(respuesta.statusCode).toBe(500);
    expect(respuesta.body).not.toContain("dato");
  });
});

describe("autorización", () => {
  it("REQ-PLA-006: un usuario de subcontratista de ramal no puede leer un recurso de otro ramal", async () => {
    const instancia = await crearApp();
    const token = await emisor.tokenDe(USUARIOS_DE_EJEMPLO.subcontratista);
    const propio = await instancia.inject({ method: "GET", url: "/sucesos/C3", headers: conToken(token) });
    expect(propio.statusCode).toBe(200);
    const ajeno = await instancia.inject({ method: "GET", url: "/sucesos/C14", headers: conToken(token) });
    expect(ajeno.statusCode).toBe(404);
    expect(ajeno.headers["content-type"]).toContain("application/problem+json");
  });

  it("REQ-PLA-006: el rol CNRT puede leer y no puede escribir", async () => {
    const instancia = await crearApp();
    const token = await emisor.tokenDe(USUARIOS_DE_EJEMPLO.cnrt);
    const lectura = await instancia.inject({ method: "GET", url: "/sucesos/C14", headers: conToken(token) });
    expect(lectura.statusCode).toBe(200);
    const escritura = await instancia.inject({ method: "POST", url: "/sucesos", headers: conToken(token) });
    expect(escritura.statusCode).toBe(403);
    expect(escritura.headers["content-type"]).toContain("application/problem+json");
    expect(escritura.json()).toMatchObject({ codigo: "prohibido" });
  });

  it("REQ-PLA-006: cada consulta de la CNRT queda auditada con usuario, ruta y recurso", async () => {
    const instancia = await crearApp();
    const token = await emisor.tokenDe(USUARIOS_DE_EJEMPLO.cnrt);
    await instancia.inject({ method: "GET", url: "/sucesos/C14?pagina=2", headers: conToken(token) });
    expect(auditadas).toHaveLength(1);
    expect(auditadas[0]).toMatchObject({
      usuario: { id: USUARIOS_DE_EJEMPLO.cnrt.id, empresa: "cnrt" },
      metodo: "GET",
      ruta: "/sucesos/:ramal",
      url: "/sucesos/C14",
      recurso: "suceso",
    });
  });

  it("REQ-PLA-006: si la auditoría de la consulta falla, la CNRT no recibe los datos", async () => {
    const instancia = await crearApp({
      auditar: async () => {
        throw new Error("auditoría caída");
      },
    });
    const token = await emisor.tokenDe(USUARIOS_DE_EJEMPLO.cnrt);
    const respuesta = await instancia.inject({ method: "GET", url: "/sucesos/C14", headers: conToken(token) });
    expect(respuesta.statusCode).toBe(500);
    expect(respuesta.headers["content-type"]).toContain("application/problem+json");
    expect(respuesta.body).not.toContain("suc-1");
    expect(respuesta.body).not.toContain("auditoría caída");
  });

  it("las consultas del concesionario no se auditan como las de la CNRT", async () => {
    const instancia = await crearApp();
    const token = await emisor.tokenDe(USUARIOS_DE_EJEMPLO.concesionario);
    const respuesta = await instancia.inject({ method: "GET", url: "/sucesos/C14", headers: conToken(token) });
    expect(respuesta.statusCode).toBe(200);
    expect(auditadas).toHaveLength(0);
  });

  it("usuarioDe falla si la ruta es pública y no hay usuario", async () => {
    const instancia = Fastify();
    app = instancia;
    await instancia.register(identidad, {
      verificar: crearVerificador({ emisor: EMISOR, audiencia: "crm-api" }),
      auditarConsulta: async () => {},
    });
    instancia.get("/publica", { config: { permiso: "publico" } }, async (request) => usuarioDe(request));
    const respuesta = await instancia.inject({ method: "GET", url: "/publica" });
    expect(respuesta.statusCode).toBe(500);
  });
});
