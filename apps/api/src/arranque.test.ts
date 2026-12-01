// Arranque de la API: el proceso real (servidor.ts) y la función que arma todo (iniciarApi).
import { type ChildProcess, spawn } from "node:child_process";
import { generateKeyPairSync, sign } from "node:crypto";
import { once } from "node:events";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import path from "node:path";
import { type BaseDePrueba, crearBaseDePrueba, ROLES } from "@crm/db/pruebas";
import type { Usuario } from "@crm/identidad";
import { claimsDe, crearEmisorDePrueba, USUARIOS_DE_EJEMPLO } from "@crm/identidad/pruebas";
import type { FastifyPluginAsync } from "fastify";
import { afterEach, describe, expect, it, vi } from "vitest";
import { type Api, BaseDesactualizada, iniciarApi, RAIZ_DEL_MONOREPO } from "./arranque.ts";
import { leerConfiguracion } from "./configuracion.ts";
import { crearLog } from "./log.ts";
import { identidadDePrueba } from "./pruebas.test-utils.ts";

const carpeta = path.resolve(import.meta.dirname, "..");
let base: BaseDePrueba | undefined;
let hijo: ChildProcess | undefined;
let api: Api | undefined;

afterEach(async () => {
  if (hijo && hijo.exitCode === null && hijo.signalCode === null) {
    const salida = once(hijo, "exit");
    hijo.kill("SIGTERM");
    await salida;
  }
  hijo = undefined;
  await api?.detener();
  api = undefined;
  await base?.cerrar();
  base = undefined;
});

function lanzar(entorno: Record<string, string | undefined>) {
  const { DATABASE_URL: _, DATABASE_URL_MIGRACION: __, NODE_ENV: ___, ...heredado } = process.env;
  const proceso = spawn(process.execPath, ["--import", "tsx", "src/servidor.ts"], {
    cwd: carpeta,
    env: { ...heredado, ...entorno },
    stdio: ["ignore", "pipe", "pipe"],
  });
  const salida = { stdout: "", stderr: "" };
  proceso.stdout.on("data", (parte: Buffer) => (salida.stdout += parte.toString("utf8")));
  proceso.stderr.on("data", (parte: Buffer) => (salida.stderr += parte.toString("utf8")));
  hijo = proceso;
  return { proceso, salida };
}

const configuracionDePrueba = (databaseUrl: string, entorno: Record<string, string | undefined> = {}) =>
  leerConfiguracion({
    DATABASE_URL: databaseUrl,
    PUERTO_API: "0",
    HOST_API: "127.0.0.1",
    API_APAGADO_MS: "5000",
    ...entorno,
  });

/** El realm de producción no se consulta: los tests pasan el verificador del emisor de prueba. */
const OIDC_DE_PRODUCCION = { OIDC_EMISOR: "https://identidad.ejemplo.ar/realms/crm", OIDC_AUDIENCIA: "crm-api" };

/** Lo que los módulos necesitan en producción (configuracionDeLosModulos.ts). */
const CONCESION_DE_PRODUCCION = {
  CONCESION_EMPRESA: "concesionaria",
  CONCESION_TOMA_DE_POSESION: "2027-03-01T00:00:00-03:00",
  CONCESION_FIN: "2077-02-28",
  ARCHIVOS_S3_BUCKET: "crm-evidencias",
};

/** Log de la API que guarda cada línea, para afirmar sobre avisos y errores. */
function logCapturado() {
  const lineas: { level: number; msg: string }[] = [];
  const log = crearLog("info", { write: (linea: string) => void lineas.push(JSON.parse(linea)) });
  return { log, lineas };
}

async function esquemaYDueño(pool: BaseDePrueba["pool"], esquema: string) {
  const { rows } = await pool.query<{ dueño: string }>(
    "select nspowner::regrole::text as dueño from pg_namespace where nspname = $1",
    [esquema],
  );
  return rows[0]?.dueño;
}

describe("proceso de la API", () => {
  it("arranca con un error claro si falta una variable de entorno obligatoria", async () => {
    const { proceso, salida } = lanzar({ NODE_ENV: "production" });
    const [codigo] = await once(proceso, "exit");
    expect(codigo).toBe(1);
    expect(salida.stderr).toContain("Configuración inválida de la API");
    for (const variable of ["DATABASE_URL", "OIDC_EMISOR", "OIDC_AUDIENCIA"]) expect(salida.stderr).toContain(variable);
  }, 30_000);

  it("en producción, sin la concesión ni el bucket, sale con 1 y los nombra junto con los de la API", async () => {
    const { proceso, salida } = lanzar({ NODE_ENV: "production", OIDC_AUDIENCIA: "crm-api" });
    const [codigo] = await once(proceso, "exit");
    expect(codigo).toBe(1);
    expect(salida.stderr).toContain("Configuración inválida de la API");
    for (const variable of ["DATABASE_URL", "OIDC_EMISOR", ...Object.keys(CONCESION_DE_PRODUCCION)]) {
      expect(salida.stderr).toContain(`${variable}: obligatoria en producción`);
    }
    expect(salida.stderr).not.toContain("OIDC_AUDIENCIA");
  }, 30_000);

  it("arranca contra la base, migra, escucha, responde la salud y publica las rutas de los módulos", async () => {
    base = await crearBaseDePrueba();
    const { salida } = lanzar({ DATABASE_URL: base.url, PUERTO_API: "0", HOST_API: "127.0.0.1", LOG_LEVEL: "info" });

    await vi.waitFor(() => expect(salida.stdout).toContain('"msg":"api escuchando"'), {
      timeout: 45_000,
      interval: 200,
    });
    const linea = salida.stdout.split("\n").find((l) => l.includes("api escuchando"));
    const { url, proceso } = JSON.parse(linea ?? "{}");
    expect(proceso).toBe("api");
    const respuesta = await fetch(`${url}/salud`);
    expect(respuesta.status).toBe(200);
    const contrato = (await (await fetch(`${url}/api/openapi.json`)).json()) as { paths: Record<string, unknown> };
    expect(Object.keys(contrato.paths)).toEqual(
      expect.arrayContaining([
        "/sucesos",
        "/bienes/inventario",
        "/ambiente/linea-de-base/puntos",
        "/peaje/peaje-maximo",
        "/acceso/operadores",
      ]),
    );
    // Migró el esquema de la auditoría, que necesita para las consultas de la CNRT.
    const { rows } = await base.pool.query("select 1 from information_schema.schemata where schema_name = 'auditoria'");
    expect(rows).toHaveLength(1);
  }, 60_000);

  it("REQ-PLA-003: en producción, contra una base sin migrar, el proceso sale con 1 y explica cómo migrar", async () => {
    base = await crearBaseDePrueba();
    const { proceso, salida } = lanzar({
      NODE_ENV: "production",
      DATABASE_URL: base.urlApp,
      PUERTO_API: "0",
      HOST_API: "127.0.0.1",
      LOG_LEVEL: "info",
      OIDC_EMISOR: "https://identidad.ejemplo.ar/realms/crm",
      OIDC_AUDIENCIA: "crm-api",
      // Obligatorias en producción desde que la API monta los módulos (T1-60): sin ellas no llega a mirar la base.
      ...CONCESION_DE_PRODUCCION,
    });

    const [codigo] = await once(proceso, "exit");
    expect(codigo).toBe(1);
    expect(salida.stdout).toContain("la api no pudo arrancar");
    expect(salida.stdout).toMatch(/La base no está al día: faltan \d+ migraciones/);
    expect(salida.stdout).toContain("pnpm --filter @crm/db db:migrar");
    expect(salida.stdout).not.toContain("api escuchando");
    const { rows } = await base.pool.query("select to_regnamespace('plataforma') as esquema");
    expect(rows[0]?.esquema).toBeNull();
  }, 60_000);
});

describe("iniciarApi", () => {
  it("REQ-PLA-006: una ruta de un módulo sin config.permiso impide arrancar, sin dejar la base abierta", async () => {
    base = await crearBaseDePrueba();
    const sinPermiso: FastifyPluginAsync = async (app) => {
      app.get("/api/sin-permiso", async () => ({ ok: true }));
    };
    await expect(
      iniciarApi({ configuracion: configuracionDePrueba(base.url), log: crearLog("silent"), modulos: [sinPermiso] }),
    ).rejects.toThrow(/no declara un permiso válido/);
    // No migró nada: falló antes de tocar la base.
    const { rows } = await base.pool.query("select 1 from information_schema.schemata where schema_name = 'auditoria'");
    expect(rows).toHaveLength(0);
  }, 60_000);

  it("REQ-PLA-006: la API que arranca registra la identidad: una ruta protegida pide token", async () => {
    base = await crearBaseDePrueba();
    const { verificar } = await identidadDePrueba();
    const protegido: FastifyPluginAsync = async (app) => {
      app.get("/api/sucesos", { config: { permiso: { accion: "leer", recurso: "sucesos.suceso" } } }, async () => []);
    };
    api = await iniciarApi({
      configuracion: configuracionDePrueba(base.url),
      log: crearLog("silent"),
      modulos: [protegido],
      verificar,
    });
    const respuesta = await fetch(`${api.url}/api/sucesos`);
    expect(respuesta.status).toBe(401);
    expect(respuesta.headers.get("content-type")).toContain("application/problem+json");
  }, 60_000);

  it("REQ-PLA-006: con la empresa concesionaria, un token de administración de la concesionaria entra y uno de otra empresa no", async () => {
    base = await crearBaseDePrueba();
    const emisor = await crearEmisorDePrueba();
    api = await iniciarApi({
      configuracion: configuracionDePrueba(base.url),
      log: crearLog("silent"),
      modulos: [exportacion],
      // Sin `verificar`: el arranque arma el verificador del realm; los tests solo cambian de dónde salen las claves.
      clavesDelRealm: emisor.claves,
      empresaConcesionaria: "concesionaria",
    });

    const deLaConcesionaria = await pedirConToken(api, await emisor.tokenDe(administradorDe("concesionaria")));
    expect(deLaConcesionaria.status).toBe(200);

    const deOtraEmpresa = await pedirConToken(api, await emisor.tokenDe(administradorDe("via-norte")));
    expect(deOtraEmpresa.status).toBe(403);
    expect(await deOtraEmpresa.json()).toMatchObject({ codigo: "rol-reservado-no-habilitado" });
  }, 60_000);

  it("REQ-PLA-006: sin la empresa concesionaria, el arranque rechaza todo token con un rol reservado (403, no 401)", async () => {
    base = await crearBaseDePrueba();
    const emisor = await crearEmisorDePrueba();
    api = await iniciarApi({
      configuracion: configuracionDePrueba(base.url),
      log: crearLog("silent"),
      modulos: [exportacion],
      clavesDelRealm: emisor.claves,
    });

    const respuesta = await pedirConToken(api, await emisor.tokenDe(administradorDe("concesionaria")));
    expect(respuesta.status).toBe(403);
    expect(await respuesta.json()).toMatchObject({ codigo: "rol-reservado-no-habilitado" });
  }, 60_000);
});

const exportacion: FastifyPluginAsync = async (app) => {
  app.get("/api/exportacion", { config: { permiso: { rol: "administracion", recurso: "exportacion" } } }, async () => ({
    ok: true,
  }));
};

const administradorDe = (empresa: string): Usuario => ({
  ...USUARIOS_DE_EJEMPLO.concesionario,
  empresa,
  roles: ["concesionario", "administracion"],
});

const pedirConToken = (destino: Api, token: string, ruta = "/api/exportacion") =>
  fetch(`${destino.url}${ruta}`, { headers: { authorization: `Bearer ${token}` } });

/**
 * Un realm mínimo para el proceso real: sirve su JWKS por HTTP y firma access tokens RS256 como Keycloak. Con
 * node:crypto, porque el emisor de prueba de @crm/identidad no expone la clave pública para publicarla.
 */
async function realmPorHttp() {
  const { privateKey, publicKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
  const jwks = JSON.stringify({
    keys: [{ ...publicKey.export({ format: "jwk" }), kid: "k1", alg: "RS256", use: "sig" }],
  });
  const servidor = createServer((_pedido, respuesta) => {
    respuesta.writeHead(200, { "content-type": "application/json" }).end(jwks);
  });
  servidor.listen(0, "127.0.0.1");
  await once(servidor, "listening");
  const { port } = servidor.address() as AddressInfo;
  const emisor = `http://127.0.0.1:${port}/realms/crm`;
  const enBase64 = (valor: unknown) => Buffer.from(JSON.stringify(valor)).toString("base64url");
  const tokenDe = (usuario: Usuario) => {
    const ahora = Math.floor(Date.now() / 1000);
    const contenido = `${enBase64({ alg: "RS256", kid: "k1", typ: "JWT" })}.${enBase64({
      ...claimsDe(usuario),
      iss: emisor,
      aud: "crm-api",
      typ: "Bearer",
      iat: ahora,
      exp: ahora + 300,
    })}`;
    return `${contenido}.${sign("sha256", Buffer.from(contenido), privateKey).toString("base64url")}`;
  };
  return { emisor, tokenDe, cerrar: () => new Promise<void>((listo) => servidor.close(() => listo())) };
}

describe("proceso de la API y la empresa concesionaria", () => {
  it("REQ-PLA-006: el proceso pasa CONCESION_EMPRESA al verificador: la administración de esa empresa entra y la de otra no", async () => {
    base = await crearBaseDePrueba();
    const realm = await realmPorHttp();
    try {
      const { salida } = lanzar({
        DATABASE_URL: base.url,
        PUERTO_API: "0",
        HOST_API: "127.0.0.1",
        LOG_LEVEL: "info",
        OIDC_EMISOR: realm.emisor,
        OIDC_AUDIENCIA: "crm-api",
        CONCESION_EMPRESA: "trenes-del-litoral",
      });
      await vi.waitFor(() => expect(salida.stdout).toContain('"msg":"api escuchando"'), {
        timeout: 45_000,
        interval: 200,
      });
      const linea = salida.stdout.split("\n").find((l) => l.includes("api escuchando"));
      const { url } = JSON.parse(linea ?? "{}") as { url: string };
      const pedir = (token: string) => fetch(`${url}/red/ramales`, { headers: { authorization: `Bearer ${token}` } });

      const deLaConcesionaria = await pedir(realm.tokenDe(administradorDe("trenes-del-litoral")));
      expect(deLaConcesionaria.status).toBe(200);

      const deOtraEmpresa = await pedir(realm.tokenDe(administradorDe("concesionaria")));
      expect(deOtraEmpresa.status).toBe(403);
      expect(await deOtraEmpresa.json()).toMatchObject({ codigo: "rol-reservado-no-habilitado" });
    } finally {
      await realm.cerrar();
    }
  }, 60_000);
});

// ADR 0011: la credencial de la aplicación (crm_app) no migra. En producción la API solo comprueba que la base
// esté al día; en desarrollo (`pnpm dev`, sin worker) migra con la credencial del migrador o, si no está, con la
// de desarrollo y lo avisa.
describe("iniciarApi y las migraciones (ADR 0011)", () => {
  it("REQ-PLA-003: en producción, con la base al día, arranca como crm_app sin migrar", async () => {
    base = await crearBaseDePrueba();
    await base.migrar(RAIZ_DEL_MONOREPO);
    const { verificar } = await identidadDePrueba();
    const { log, lineas } = logCapturado();

    api = await iniciarApi({
      configuracion: configuracionDePrueba(base.urlApp, { NODE_ENV: "production", ...OIDC_DE_PRODUCCION }),
      log,
      verificar,
    });

    expect((await fetch(`${api.url}/salud`)).status).toBe(200);
    expect(lineas.some((l) => l.msg === "migraciones aplicadas")).toBe(false);
  }, 60_000);

  it("REQ-PLA-003: en producción, con migraciones pendientes, no arranca, no migra y dice cuáles faltan", async () => {
    base = await crearBaseDePrueba();
    await base.migrar(RAIZ_DEL_MONOREPO);
    // La base queda atrasada en una migración: la última aplicada de la auditoría se olvida.
    const { rows } = await base.pool.query<{ nombre: string }>(
      "delete from plataforma.migraciones where id = (select max(id) from plataforma.migraciones where esquema = 'auditoria') returning nombre",
    );
    const olvidada = `auditoria/${rows[0]?.nombre}`;
    const { verificar } = await identidadDePrueba();

    const arranque = iniciarApi({
      configuracion: configuracionDePrueba(base.urlApp, {
        NODE_ENV: "production",
        // Aun con la credencial del migrador a mano, en producción la API no migra: es un paso del despliegue.
        DATABASE_URL_MIGRACION: base.urlMigrador,
        ...OIDC_DE_PRODUCCION,
      }),
      log: crearLog("silent"),
      verificar,
    });

    await expect(arranque).rejects.toBeInstanceOf(BaseDesactualizada);
    await expect(arranque).rejects.toThrow(/La base no está al día: falta 1 migración/);
    await expect(arranque).rejects.toThrow(olvidada);
    await expect(arranque).rejects.toThrow(/db:migrar/);
    const pendiente = await base.pool.query(
      "select 1 from plataforma.migraciones where esquema || '/' || nombre = $1",
      [olvidada],
    );
    expect(pendiente.rows).toHaveLength(0);
  }, 60_000);

  it("REQ-PLA-003: en producción, contra una base sin migrar, no arranca ni crea nada", async () => {
    base = await crearBaseDePrueba();
    const { verificar } = await identidadDePrueba();

    await expect(
      iniciarApi({
        configuracion: configuracionDePrueba(base.urlApp, { NODE_ENV: "production", ...OIDC_DE_PRODUCCION }),
        log: crearLog("silent"),
        verificar,
      }),
    ).rejects.toThrow(/La base no está al día: faltan \d+ migraciones/);
    expect(await esquemaYDueño(base.pool, "plataforma")).toBeUndefined();
    expect(await esquemaYDueño(base.pool, "auditoria")).toBeUndefined();
  }, 60_000);

  it("REQ-PLA-003: en desarrollo, con DATABASE_URL_MIGRACION, migra como crm_migrador y atiende como crm_app", async () => {
    base = await crearBaseDePrueba();
    const { verificar } = await identidadDePrueba();
    const { log, lineas } = logCapturado();

    api = await iniciarApi({
      configuracion: configuracionDePrueba(base.urlApp, { DATABASE_URL_MIGRACION: base.urlMigrador }),
      log,
      verificar,
    });

    expect(await esquemaYDueño(base.pool, "plataforma")).toBe(ROLES.migrador);
    expect(lineas.some((l) => l.msg === "migraciones aplicadas")).toBe(true);
    expect(lineas.some((l) => l.msg.includes("DATABASE_URL_MIGRACION"))).toBe(false);
    expect((await fetch(`${api.url}/salud`)).status).toBe(200);
  }, 60_000);

  it("REQ-PLA-003: en desarrollo, sin DATABASE_URL_MIGRACION, migra con la credencial de desarrollo y lo avisa", async () => {
    base = await crearBaseDePrueba();
    const { verificar } = await identidadDePrueba();
    const { log, lineas } = logCapturado();

    api = await iniciarApi({ configuracion: configuracionDePrueba(base.url), log, verificar });

    const aviso = lineas.find((l) => l.msg.includes("DATABASE_URL_MIGRACION"));
    expect(aviso?.level).toBe(40); // warn
    expect(aviso?.msg).toMatch(/se migra con DATABASE_URL/);
    expect(await esquemaYDueño(base.pool, "auditoria")).toBeDefined();
    expect((await fetch(`${api.url}/salud`)).status).toBe(200);
  }, 60_000);

  it("REQ-PLA-003: en desarrollo, con la base al día, arranca sin aplicar nada", async () => {
    base = await crearBaseDePrueba();
    await base.migrar(RAIZ_DEL_MONOREPO);
    const { verificar } = await identidadDePrueba();
    const { log, lineas } = logCapturado();

    api = await iniciarApi({
      configuracion: configuracionDePrueba(base.urlApp, { DATABASE_URL_MIGRACION: base.urlMigrador }),
      log,
      verificar,
    });

    expect(lineas.some((l) => l.msg === "migraciones aplicadas")).toBe(false);
    expect((await fetch(`${api.url}/salud`)).status).toBe(200);
  }, 60_000);
});
