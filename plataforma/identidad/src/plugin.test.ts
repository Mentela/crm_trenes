import { request as pedirPorHttp } from "node:http";
import type { AddressInfo } from "node:net";
import { aProblema, relojFijo } from "@crm/nucleo";
import Fastify, { type FastifyInstance } from "fastify";
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import type { AsignacionesDeRed, Conexion, RamalAsignado } from "./asignaciones.ts";
import { exigir, type Usuario } from "./permisos.ts";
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
    const propio = await instancia.inject({ method: "GET", url: "/sucesos/c3", headers: conToken(token) });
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

describe("alcance por ramal derivado de la red (ADR 0009 §4)", () => {
  type Consulta = { conexion: Conexion; empresa: string; fecha: Date };

  /** Implementación en memoria de la interfaz, como pide ADR 0009 §2 para los consumidores. */
  function asignacionesEnMemoria(
    porEmpresa: Record<string, RamalAsignado[]>,
    opciones: { falla?: boolean } = {},
  ): AsignacionesDeRed & { consultas: Consulta[] } {
    const consultas: Consulta[] = [];
    return {
      consultas,
      async ramalesAsignados(conexion, { empresa, fecha }) {
        consultas.push({ conexion, empresa, fecha });
        if (opciones.falla) throw new Error("red ferroviaria caída");
        return porEmpresa[empresa] ?? [];
      },
    };
  }

  const CONEXION: Conexion = { getExecutor: () => ({}) };
  const AHORA = new Date("2026-11-27T12:00:00Z");

  async function crearAppConRed(asignaciones: AsignacionesDeRed, timeoutMs?: number) {
    const instancia = Fastify();
    app = instancia;
    instancia.setErrorHandler((error, request, reply) => {
      const problema = aProblema(error, { instance: request.url.split("?")[0] ?? request.url });
      reply.status(problema.status).type("application/problem+json").send(problema);
    });
    await instancia.register(identidad, {
      verificar: crearVerificador({ emisor: EMISOR, audiencia: emisor.audiencia, claves: emisor.claves }),
      auditarConsulta: async () => {},
      asignacionesDeRed: {
        asignaciones,
        conexion: CONEXION,
        reloj: relojFijo(AHORA),
        ...(timeoutMs ? { timeoutMs } : {}),
      },
    });
    instancia.get("/alcance", { config: { permiso: { accion: "leer", recurso: "alcance" } } }, async (request) => {
      // Dos lecturas del usuario en la misma request: la red se consulta una sola vez.
      usuarioDe(request);
      return usuarioDe(request).alcance;
    });
    instancia.get<{ Params: { ramal: string } }>(
      "/sucesos/:ramal",
      { config: { permiso: { accion: "leer", recurso: "suceso" } } },
      async (request) => {
        exigir(usuarioDe(request), "leer", {
          tipo: "Suceso",
          id: "suc-1",
          empresa: "concesionaria",
          linea: "belgrano",
          ramal: request.params.ramal,
        });
        return { id: "suc-1" };
      },
    );
    instancia.get("/publica", { config: { permiso: "publico" } }, async () => ({ ok: true }));
    return instancia;
  }

  const subcontratistaAmplio: Usuario = {
    ...USUARIOS_DE_EJEMPLO.subcontratista,
    alcance: { empresas: ["via-norte", "concesionaria"], lineas: ["belgrano"], ramales: ["C3", "C14"] },
  };

  it("REQ-RED-006: el subcontratista ve solo los ramales que le asigna la red, consultada una vez por request", async () => {
    const asignaciones = asignacionesEnMemoria({ "via-norte": [{ linea: "belgrano", ramal: "C3" }] });
    const instancia = await crearAppConRed(asignaciones);
    const token = await emisor.tokenDe(subcontratistaAmplio);

    const alcance = await instancia.inject({ method: "GET", url: "/alcance", headers: conToken(token) });
    expect(alcance.statusCode).toBe(200);
    expect(alcance.json()).toEqual({
      empresas: ["via-norte", "concesionaria"],
      lineas: ["belgrano"],
      ramales: ["C3"],
    });
    expect(asignaciones.consultas).toEqual([{ conexion: CONEXION, empresa: "via-norte", fecha: AHORA }]);

    const propio = await instancia.inject({ method: "GET", url: "/sucesos/C3", headers: conToken(token) });
    expect(propio.statusCode).toBe(200);
    const ajeno = await instancia.inject({ method: "GET", url: "/sucesos/C14", headers: conToken(token) });
    expect(ajeno.statusCode).toBe(404);
    expect(asignaciones.consultas).toHaveLength(3);
  });

  it("REQ-RED-006: lo que asigna la red nunca amplía el alcance del token", async () => {
    const asignaciones = asignacionesEnMemoria({
      "via-norte": [
        { linea: "belgrano", ramal: "c3" },
        { linea: "belgrano", ramal: "C15" },
        { linea: "urquiza", ramal: "U1" },
      ],
    });
    const instancia = await crearAppConRed(asignaciones);
    const token = await emisor.tokenDe(USUARIOS_DE_EJEMPLO.subcontratista);
    const respuesta = await instancia.inject({ method: "GET", url: "/alcance", headers: conToken(token) });
    expect(respuesta.json()).toEqual({
      empresas: ["via-norte", "concesionaria"],
      lineas: ["belgrano"],
      ramales: ["c3"],
    });
    const otro = await instancia.inject({ method: "GET", url: "/sucesos/C15", headers: conToken(token) });
    expect(otro.statusCode).toBe(404);
  });

  it("REQ-RED-006: si la consulta a la red falla, el alcance queda vacío y no ve nada", async () => {
    const asignaciones = asignacionesEnMemoria({ "via-norte": [{ linea: "belgrano", ramal: "c3" }] }, { falla: true });
    const instancia = await crearAppConRed(asignaciones);
    const token = await emisor.tokenDe(USUARIOS_DE_EJEMPLO.subcontratista);
    const alcance = await instancia.inject({ method: "GET", url: "/alcance", headers: conToken(token) });
    expect(alcance.statusCode).toBe(200);
    expect(alcance.json()).toEqual({ empresas: [], lineas: [], ramales: [] });
    expect(alcance.body).not.toContain("caída");
    const suceso = await instancia.inject({ method: "GET", url: "/sucesos/c3", headers: conToken(token) });
    expect(suceso.statusCode).toBe(404);
  });

  it("REQ-RED-006: si la red no responde a tiempo, el alcance queda vacío y la request no se cuelga", async () => {
    const asignaciones: AsignacionesDeRed = { ramalesAsignados: () => new Promise(() => {}) };
    const instancia = await crearAppConRed(asignaciones, 20);
    const token = await emisor.tokenDe(USUARIOS_DE_EJEMPLO.subcontratista);
    const alcance = await instancia.inject({ method: "GET", url: "/alcance", headers: conToken(token) });
    expect(alcance.statusCode).toBe(200);
    expect(alcance.json()).toEqual({ empresas: [], lineas: [], ramales: [] });
  });

  it("REQ-RED-006: una respuesta mal formada de la red también deja el alcance vacío", async () => {
    const asignaciones: AsignacionesDeRed = {
      ramalesAsignados: async () => [{ linea: "belgrano", ramal: 3 } as unknown as RamalAsignado],
    };
    const instancia = await crearAppConRed(asignaciones);
    const token = await emisor.tokenDe(USUARIOS_DE_EJEMPLO.subcontratista);
    const alcance = await instancia.inject({ method: "GET", url: "/alcance", headers: conToken(token) });
    expect(alcance.json()).toEqual({ empresas: [], lineas: [], ramales: [] });
  });

  it("REQ-RED-006: el alcance de quien no es subcontratista de ramal no se deriva de la red", async () => {
    const asignaciones = asignacionesEnMemoria({});
    const instancia = await crearAppConRed(asignaciones);
    for (const usuario of [USUARIOS_DE_EJEMPLO.concesionario, USUARIOS_DE_EJEMPLO.operador, USUARIOS_DE_EJEMPLO.cnrt]) {
      const token = await emisor.tokenDe(usuario);
      const respuesta = await instancia.inject({ method: "GET", url: "/alcance", headers: conToken(token) });
      expect(respuesta.json()).toEqual(usuario.alcance);
    }
    expect(asignaciones.consultas).toHaveLength(0);
  });

  it("REQ-RED-006: las rutas públicas y las requests sin token no consultan la red", async () => {
    const asignaciones = asignacionesEnMemoria({ "via-norte": [{ linea: "belgrano", ramal: "C3" }] });
    const instancia = await crearAppConRed(asignaciones);
    expect((await instancia.inject({ method: "GET", url: "/publica" })).statusCode).toBe(200);
    expect((await instancia.inject({ method: "GET", url: "/alcance" })).statusCode).toBe(401);
    expect(asignaciones.consultas).toHaveLength(0);
  });

  it("sin asignaciones de red configuradas, el alcance es el del token", async () => {
    const instancia = await crearApp();
    const token = await emisor.tokenDe(USUARIOS_DE_EJEMPLO.subcontratista);
    const respuesta = await instancia.inject({ method: "GET", url: "/sucesos/c3", headers: conToken(token) });
    expect(respuesta.statusCode).toBe(200);
  });
});

describe("rutas de administración y de datos reservados", () => {
  const AHORA = new Date("2026-11-28T12:00:00.000Z");
  const concesionario = USUARIOS_DE_EJEMPLO.concesionario;
  const conRoles = (base: Usuario, ...roles: Usuario["roles"]): Usuario => ({
    ...base,
    roles: [...base.roles, ...roles],
  });
  const verificarConEmpresa = () =>
    crearVerificador({
      emisor: EMISOR,
      audiencia: emisor.audiencia,
      claves: emisor.claves,
      empresaConcesionaria: "concesionaria",
    });

  async function crearAppReservada(auditar?: (c: ConsultaAuditable) => Promise<void>) {
    auditadas = [];
    const instancia = Fastify();
    instancia.setErrorHandler((error, request, reply) => {
      const problema = aProblema(error, { instance: request.url.split("?")[0] ?? request.url });
      reply.status(problema.status).type("application/problem+json").send(problema);
    });
    await instancia.register(identidad, {
      verificar: verificarConEmpresa(),
      auditarConsulta:
        auditar ??
        (async (consulta) => {
          auditadas.push(consulta);
        }),
      reloj: relojFijo(AHORA),
    });
    // Técnico 9.2.6: la exportación completa al final de la concesión.
    instancia.get(
      "/exportacion",
      { config: { permiso: { rol: "administracion", recurso: "exportacion" } } },
      async () => ({ todo: "la concesión" }),
    );
    instancia.post(
      "/exportacion",
      { config: { permiso: { rol: "administracion", accion: "escribir", recurso: "exportacion" } } },
      async () => ({ ok: true }),
    );
    // Ley 25.326: datos personales protegidos, que igual se limitan por empresa, línea y ramal.
    instancia.get<{ Params: { ramal: string } }>(
      "/testigos/:ramal",
      { config: { permiso: { rol: "datos_reservados", recurso: "testigo" } } },
      async (request) => {
        exigir(usuarioDe(request), "leer", {
          tipo: "Testigo",
          id: "t-1",
          empresa: "concesionaria",
          linea: "belgrano",
          ramal: request.params.ramal,
        });
        return { id: "t-1", nombre: "dato-reservado" };
      },
    );
    app = instancia;
    return instancia;
  }

  const pedir = async (instancia: FastifyInstance, usuario: Usuario, url: string, method: "GET" | "POST" = "GET") =>
    instancia.inject({ method, url, headers: conToken(await emisor.tokenDe(usuario)) });

  it("una ruta de administración responde 403 a cualquier usuario sin ese rol", async () => {
    const instancia = await crearAppReservada();
    for (const usuario of [...Object.values(USUARIOS_DE_EJEMPLO), conRoles(concesionario, "datos_reservados")]) {
      const respuesta = await pedir(instancia, usuario, "/exportacion");
      expect(respuesta.statusCode, usuario.roles.join(",")).toBe(403);
      expect(respuesta.headers["content-type"]).toContain("application/problem+json");
      expect(respuesta.body).not.toContain("la concesión");
    }
    expect(auditadas.filter((a) => a.motivo === "administracion")).toHaveLength(0);
  });

  it("un token válido con un rol reservado no habilitado responde 403 rol-reservado-no-habilitado, sin pedir otro token", async () => {
    // Contrato en plataforma/ui/SPEC.md (T1-113): 403 problem+json con `codigo` en la raíz y sin WWW-Authenticate,
    // así la web no lo toma como sesión vencida.
    const instancia = await crearAppReservada();
    const casos = [
      conRoles(concesionario, "administracion", "subcontratista"),
      conRoles(USUARIOS_DE_EJEMPLO.operador, "datos_reservados"),
    ];
    for (const usuario of casos) {
      const respuesta = await pedir(instancia, usuario, "/exportacion?pagina=2");
      expect(respuesta.statusCode, usuario.roles.join(",")).toBe(403);
      expect(respuesta.headers["content-type"]).toContain("application/problem+json");
      expect(respuesta.headers["www-authenticate"]).toBeUndefined();
      expect(respuesta.json()).toMatchObject({
        status: 403,
        codigo: "rol-reservado-no-habilitado",
        instance: "/exportacion",
      });
      expect(respuesta.body).not.toContain("la concesión");
    }
    expect(auditadas).toHaveLength(0);
  });

  it("REQ-PLA-006: un token del concesionario combinado con operador o subcontratista responde el mismo 403 rol-reservado-no-habilitado", async () => {
    // T1-197, contrato 7.2.10.2: mismo código que el de los roles reservados, así la cola sin conexión retiene lo
    // capturado y la web muestra el aviso de asignación de roles sin cambios.
    const instancia = await crearAppReservada();
    for (const usuario of [conRoles(concesionario, "operador"), conRoles(concesionario, "subcontratista")]) {
      const respuesta = await pedir(instancia, usuario, "/exportacion");
      expect(respuesta.statusCode, usuario.roles.join(",")).toBe(403);
      expect(respuesta.headers["www-authenticate"]).toBeUndefined();
      expect(respuesta.json()).toMatchObject({ status: 403, codigo: "rol-reservado-no-habilitado" });
    }
    expect(auditadas).toHaveLength(0);
  });

  it("con el rol de administración y el que permite la acción, responde", async () => {
    const instancia = await crearAppReservada();
    const administrador = conRoles(concesionario, "administracion");
    expect((await pedir(instancia, administrador, "/exportacion")).statusCode).toBe(200);
    expect((await pedir(instancia, administrador, "/exportacion", "POST")).statusCode).toBe(200);
  });

  it("el rol de administración solo, sin un rol que permita la acción, responde 403", async () => {
    const instancia = await crearAppReservada();
    const soloAdministracion: Usuario = { ...concesionario, roles: ["administracion"] };
    expect((await pedir(instancia, soloAdministracion, "/exportacion")).statusCode).toBe(403);
  });

  it("una ruta de datos reservados responde 403 sin ese rol, también al administrador", async () => {
    const instancia = await crearAppReservada();
    for (const usuario of [...Object.values(USUARIOS_DE_EJEMPLO), conRoles(concesionario, "administracion")]) {
      const respuesta = await pedir(instancia, usuario, "/testigos/C3");
      expect(respuesta.statusCode, usuario.roles.join(",")).toBe(403);
      expect(respuesta.body).not.toContain("dato-reservado");
    }
  });

  it("quien tiene datos reservados sigue limitado a su empresa, línea y ramal", async () => {
    const instancia = await crearAppReservada();
    const reservado: Usuario = {
      ...conRoles(concesionario, "datos_reservados"),
      alcance: { empresas: ["concesionaria"], lineas: ["belgrano"], ramales: ["C3"] },
    };
    expect((await pedir(instancia, reservado, "/testigos/C3")).statusCode).toBe(200);
    const fuera = await pedir(instancia, reservado, "/testigos/C14");
    expect(fuera.statusCode).toBe(404);
    expect(fuera.body).not.toContain("dato-reservado");
  });

  it("cada uso de una ruta de administración o de datos reservados queda auditado con usuario, ruta y hora", async () => {
    const instancia = await crearAppReservada();
    const usuario = conRoles(concesionario, "administracion", "datos_reservados");
    await pedir(instancia, usuario, "/exportacion?desde=2020");
    await pedir(instancia, usuario, "/exportacion", "POST");
    await pedir(instancia, usuario, "/testigos/C3");
    expect(auditadas).toEqual([
      expect.objectContaining({
        usuario: expect.objectContaining({ id: usuario.id }),
        metodo: "GET",
        ruta: "/exportacion",
        url: "/exportacion",
        recurso: "exportacion",
        motivo: "administracion",
        momento: AHORA,
      }),
      expect.objectContaining({ metodo: "POST", ruta: "/exportacion", motivo: "administracion", momento: AHORA }),
      expect.objectContaining({ ruta: "/testigos/:ramal", motivo: "datos_reservados", momento: AHORA }),
    ]);
  });

  it("si la auditoría falla, la ruta reservada no responde los datos", async () => {
    const instancia = await crearAppReservada(async () => {
      throw new Error("auditoría caída");
    });
    const respuesta = await pedir(instancia, conRoles(concesionario, "administracion"), "/exportacion");
    expect(respuesta.statusCode).toBe(500);
    expect(respuesta.body).not.toContain("la concesión");
  });

  it("una consulta de la CNRT sigue auditada como consulta de la CNRT", async () => {
    const instancia = await crearApp();
    await instancia.inject({
      method: "GET",
      url: "/sucesos/C14",
      headers: conToken(await emisor.tokenDe(USUARIOS_DE_EJEMPLO.cnrt)),
    });
    expect(auditadas).toEqual([expect.objectContaining({ motivo: "consulta-cnrt", momento: expect.any(Date) })]);
  });

  it("solo se exigen por nombre los roles reservados: otro rol o una acción inválida lanzan al registrar", async () => {
    const instancia = await crearAppReservada();
    const raros = [
      { rol: "concesionario", recurso: "x" },
      { rol: "cnrt", recurso: "x" },
      { rol: "administracion", recurso: "" },
      { rol: "administracion", accion: "borrar", recurso: "x" },
    ];
    raros.forEach((permiso, i) => {
      expect(() => instancia.get(`/raro-${i}`, { config: { permiso: permiso as never } }, async () => ({}))).toThrow(
        /permiso/,
      );
    });
  });

  // Por la red y no con `app.inject`, que descarta lo que sigue al «#» y no manda la forma absoluta (T1-527).
  describe("la dirección que se guarda y se devuelve es solo el camino", () => {
    const CON_CONSULTA = [
      ["con «?»", "/exportacion?nombre=Ana-Gomez"],
      ["con «#»", "/exportacion#nombre=Ana-Gomez"],
      ["con «#» antes de «?»", "/exportacion#nombre=Ana-Gomez?pagina=2"],
      ["con «?» antes de «#»", "/exportacion?pagina=2#nombre=Ana-Gomez"],
      ["en forma absoluta", "http://crm.ejemplo:4100/exportacion"],
      ["en forma absoluta, con «?»", "http://crm.ejemplo/exportacion?nombre=Ana-Gomez"],
      ["en forma absoluta, con una barra en la consulta", "HTTPS://crm.ejemplo/exportacion?nombre=/Ana-Gomez"],
      ["en forma absoluta, con usuario y clave", "http://Ana-Gomez:clave@crm.ejemplo/exportacion?pagina=2"],
    ] as const;

    /** Manda la dirección tal cual, sin que el cliente la acomode. */
    async function pedirPorLaRed(instancia: FastifyInstance, direccion: string, token?: string) {
      if (!instancia.server.listening) await instancia.listen({ port: 0, host: "127.0.0.1" });
      const { port } = instancia.server.address() as AddressInfo;
      return new Promise<{ estado: number | undefined; tipo: string | undefined; cuerpo: string }>((listo, falla) => {
        const headers = token ? conToken(token) : {};
        pedirPorHttp({ host: "127.0.0.1", port, path: direccion, headers, agent: false }, (respuesta) => {
          let cuerpo = "";
          respuesta.setEncoding("utf8");
          respuesta.on("data", (parte: string) => {
            cuerpo += parte;
          });
          respuesta.on("end", () =>
            listo({ estado: respuesta.statusCode, tipo: respuesta.headers["content-type"], cuerpo }),
          );
        })
          .on("error", falla)
          .end();
      });
    }

    it.each(CON_CONSULTA)(
      "REQ-PLA-001: el instance de un 401 no lleva la consulta ni el servidor, %s",
      async (_, direccion) => {
        const instancia = await crearAppReservada();
        for (const token of [undefined, "no-es-un-token"]) {
          const respuesta = await pedirPorLaRed(instancia, direccion, token);
          expect(respuesta.estado).toBe(401);
          expect(respuesta.tipo).toContain("application/problem+json");
          expect(JSON.parse(respuesta.cuerpo)).toMatchObject({ status: 401, instance: "/exportacion" });
          expect(respuesta.cuerpo).not.toMatch(/Ana-Gomez|crm\.ejemplo/);
        }
        expect(auditadas).toHaveLength(0);
      },
    );

    it.each(CON_CONSULTA)(
      "REQ-PLA-001: el instance de un 403 no lleva la consulta ni el servidor, %s",
      async (_, direccion) => {
        const instancia = await crearAppReservada();
        // Sin el rol, y con un rol reservado que no le corresponde (lo rechaza el verificador).
        for (const usuario of [concesionario, conRoles(USUARIOS_DE_EJEMPLO.operador, "datos_reservados")]) {
          const respuesta = await pedirPorLaRed(instancia, direccion, await emisor.tokenDe(usuario));
          expect(respuesta.estado).toBe(403);
          expect(respuesta.tipo).toContain("application/problem+json");
          expect(JSON.parse(respuesta.cuerpo)).toMatchObject({ status: 403, instance: "/exportacion" });
          expect(respuesta.cuerpo).not.toMatch(/Ana-Gomez|crm\.ejemplo/);
        }
        expect(auditadas).toHaveLength(0);
      },
    );

    it.each(CON_CONSULTA)(
      "REQ-PLA-003: la auditoría de una ruta reservada guarda solo el camino, %s",
      async (_, direccion) => {
        const instancia = await crearAppReservada();
        const token = await emisor.tokenDe(conRoles(concesionario, "administracion"));
        expect((await pedirPorLaRed(instancia, direccion, token)).estado).toBe(200);
        expect(auditadas).toEqual([
          expect.objectContaining({ ruta: "/exportacion", url: "/exportacion", motivo: "administracion" }),
        ]);
        expect(JSON.stringify(auditadas)).not.toMatch(/Ana-Gomez|crm\.ejemplo/);
      },
    );

    it("REQ-PLA-003: la auditoría de una consulta de la CNRT guarda solo el camino", async () => {
      const instancia = await crearApp();
      const token = await emisor.tokenDe(USUARIOS_DE_EJEMPLO.cnrt);
      for (const direccion of ["/sucesos/C14#nombre=Ana-Gomez", "http://crm.ejemplo/sucesos/C14?nombre=Ana-Gomez"]) {
        expect((await pedirPorLaRed(instancia, direccion, token)).estado).toBe(200);
      }
      expect(auditadas.map((a) => [a.motivo, a.url])).toEqual([
        ["consulta-cnrt", "/sucesos/C14"],
        ["consulta-cnrt", "/sucesos/C14"],
      ]);
    });

    it("REQ-PLA-003: una dirección que ya se guardaba bien no cambia, tampoco con «?» o «#» codificados en el camino", async () => {
      const instancia = await crearAppReservada();
      const token = await emisor.tokenDe(conRoles(concesionario, "datos_reservados"));
      // Un parámetro codificado es parte del camino: queda como vino, sin decodificar.
      const caminos = ["/testigos/C3", "/testigos/C%2014", "/testigos/a%3Fb", "/testigos/a%23b"];
      for (const camino of caminos) await pedirPorLaRed(instancia, camino, token);
      expect(auditadas.map((a) => a.url)).toEqual(caminos);
    });

    it("REQ-PLA-003: una dirección que el enrutador no puede leer responde 400 y no se audita", async () => {
      const instancia = await crearAppReservada();
      const token = await emisor.tokenDe(conRoles(concesionario, "administracion"));
      // La forma absoluta con «#» es una de ellas: nunca llega al rechazo ni a la auditoría.
      const ilegibles = ["http://crm.ejemplo/exportacion#nombre=Ana-Gomez", "http://a:99999/exportacion", "/%zz"];
      for (const direccion of ilegibles) {
        expect((await pedirPorLaRed(instancia, direccion, token)).estado, direccion).toBe(400);
        expect((await pedirPorLaRed(instancia, direccion)).estado, direccion).toBe(400);
      }
      expect(auditadas).toHaveLength(0);
    });
  });
});
