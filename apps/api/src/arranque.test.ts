// Arranque de la API: el proceso real (servidor.ts) y la función que arma todo (iniciarApi).
import { type ChildProcess, spawn } from "node:child_process";
import { generateKeyPairSync, sign } from "node:crypto";
import { once } from "node:events";
import { createServer } from "node:http";
import { type AddressInfo, connect as conectar, createServer as crearServidorTcp, type Socket } from "node:net";
import path from "node:path";
import { type BaseDePrueba, crearBaseDePrueba, ROLES } from "@crm/db/pruebas";
import type { Usuario } from "@crm/identidad";
import { claimsDe, crearEmisorDePrueba, USUARIOS_DE_EJEMPLO } from "@crm/identidad/pruebas";
import { darDeAltaLinea, darDeAltaRamal } from "@crm/red";
import type { FastifyPluginAsync } from "fastify";
import { afterEach, describe, expect, it, vi } from "vitest";
import { crearApp } from "./app.ts";
import { type Api, BaseDesactualizada, fallaDelArranque, iniciarApi, RAIZ_DEL_MONOREPO } from "./arranque.ts";
import { componerEvaluacionDelStc, componerModulos } from "./composicion.ts";
import { leerConfiguracion } from "./configuracion.ts";
import { leerConfiguracionDeLosModulos } from "./configuracionDeLosModulos.ts";
import { crearLog } from "./log.ts";
import { identidadDePrueba, marcarBase } from "./pruebas.test-utils.ts";

const carpeta = path.resolve(import.meta.dirname, "..");
let base: BaseDePrueba | undefined;
let hijo: ChildProcess | undefined;
let api: Api | undefined;
const alCerrar: (() => Promise<unknown>)[] = [];

afterEach(async () => {
  if (hijo && hijo.exitCode === null && hijo.signalCode === null) {
    const salida = once(hijo, "exit");
    hijo.kill("SIGTERM");
    await salida;
  }
  hijo = undefined;
  await api?.detener();
  api = undefined;
  for (const cerrar of alCerrar.splice(0)) await cerrar();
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
    await marcarBase(base);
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
    await marcarBase(base);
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
    await marcarBase(base);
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
    await marcarBase(base);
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

// Control del STC en el arranque de producción (REQ-STC-002; contrato 7.7.2; anexo IV 5.5; ADR 0019): la API arranca
// siempre. Si una línea opera con el simulador, sin sistema (desde la TdP) o con su licencia o contrato fuera de
// vigencia, queda en modo degradado: sus rutas de operación de STC y tráfico responden 503 `stc-no-habilitado`, y el
// arranque audita y loguea qué líneas quedaron así y por qué. Lo arma composicion.ts (`componerEvaluacionDelStc`, con
// `evaluarConfiguracionDeArranque` de @crm/stc) y lo corre arranque.ts después de comprobar que la base está al día.
//
// Revisión de la PR #269 (ADR 0019): antes estos tests pedían que la API no arrancara; el comportamiento cambió por
// decisión, no para que pasen (Notas de T1-84).
describe("control del STC en el arranque (REQ-STC-002, ADR 0019)", () => {
  // Después de la TdP: «sin-sistema» también degrada.
  const MODULOS = leerConfiguracionDeLosModulos({ CONCESION_TOMA_DE_POSESION: "2026-03-01T00:00:00-03:00" });
  const vigente = { tipo: "licencia", referencia: "LIC-VIGENTE", vigenteDesde: "2024-01-01", venceEl: "2099-12-31" };
  const vencida = { tipo: "licencia", referencia: "LIC-2024-7", vigenteDesde: "2024-01-01", venceEl: "2025-12-31" };
  const real = (linea: string, instrumento: object) => ({
    linea,
    tipo: "stc_bcyl",
    nombre: `STC de BCyL en ${linea}`,
    instrumento,
    rigeDesde: "2024-01-01",
  });
  const simulador = (linea: string) => ({
    linea,
    tipo: "simulador",
    nombre: "Simulador del STC",
    instrumento: null,
    rigeDesde: "2024-01-01",
  });

  /** Base al día (como en producción) con los sistemas conectados cargados por la API, con el concesionario. */
  async function baseConSistemas(sistemas: object[], entorno: "produccion" | "pruebas" = "produccion") {
    base = await crearBaseDePrueba();
    await marcarBase(base, entorno);
    await base.migrar(RAIZ_DEL_MONOREPO);
    const { verificar, emisor } = await identidadDePrueba();
    const app = crearApp({
      db: base.dbApp,
      verificar,
      modulos: componerModulos({ pool: base.poolApp, configuracion: MODULOS }),
    });
    const token = await emisor.tokenDe(USUARIOS_DE_EJEMPLO.concesionario);
    try {
      for (const sistema of sistemas) {
        const alta = await app.inject({
          method: "POST",
          url: "/stc/sistemas-conectados",
          headers: { authorization: `Bearer ${token}` },
          payload: sistema,
        });
        expect(alta.statusCode, alta.body).toBe(201);
      }
    } finally {
      await app.close();
    }
    return { verificar, token };
  }

  const enProduccion = (url: string) => configuracionDePrueba(url, { NODE_ENV: "production", ...OIDC_DE_PRODUCCION });

  /** Los registros de auditoría del modo degradado (el arranque los escribe como sistema). */
  async function auditados() {
    const { rows } = await (base as BaseDePrueba).pool.query<{ accion: string; despues: Record<string, unknown> }>(
      "select accion, despues from auditoria.registro where actor = 'sistema:api.modo-degradado' order by secuencia",
    );
    return rows;
  }

  it("REQ-STC-002: en producción, con el simulador en una línea y una licencia vencida en otra, arranca en modo degradado, lo audita y lo loguea", async () => {
    const { verificar, token } = await baseConSistemas([
      simulador("belgrano"),
      real("san-martin", vigente),
      real("urquiza", vencida),
    ]);
    const { log, lineas } = logCapturado();

    api = await iniciarApi({
      configuracion: enProduccion(base?.urlApp ?? ""),
      log,
      verificar,
      componer: (pool) => componerModulos({ pool, configuracion: MODULOS }),
      evaluacionDelStc: (pool) => componerEvaluacionDelStc({ pool, configuracion: MODULOS }),
    });

    // El log del arranque nombra cada línea degradada con su motivo, y remite al ADR.
    const aviso = lineas.find((l) => /modo degradado/.test(l.msg)) as
      | { level: number; msg: string; lineasDegradadas: { linea: string; motivo: string; detalle: string }[] }
      | undefined;
    expect(aviso?.level).toBe(40);
    expect(aviso?.msg).toMatch(/ADR 0019/);
    expect(aviso?.lineasDegradadas.map((l) => [l.linea, l.motivo])).toEqual([
      ["belgrano", "simulador"],
      ["urquiza", "instrumento-vencido"],
    ]);
    expect(lineas.some((l) => l.msg === "api escuchando")).toBe(true);

    // Y queda en la auditoría, con el detalle de cada línea.
    const registros = await auditados();
    expect(registros).toHaveLength(1);
    expect(registros[0]?.accion).toBe("evaluar");
    expect(registros[0]?.despues).toMatchObject({
      momento: "arranque",
      lineasDegradadas: [
        { linea: "belgrano", motivo: "simulador", detalle: "La línea belgrano tiene configurado el simulador del STC" },
        {
          linea: "urquiza",
          motivo: "instrumento-vencido",
          detalle: "La licencia LIC-2024-7 de la línea urquiza venció el 2025-12-31",
        },
      ],
    });

    const conToken = (ruta: string) => fetch(`${api?.url}${ruta}`, { headers: { authorization: `Bearer ${token}` } });
    expect((await fetch(`${api.url}/salud`)).status).toBe(200);
    expect((await conToken("/stc/sistemas-conectados")).status).toBe(200);
    expect((await conToken("/trafico/decisiones-de-sistema?linea=san-martin")).status).toBe(200);
    const degradada = await conToken("/trafico/decisiones-de-sistema?linea=urquiza");
    expect(degradada.status).toBe(503);
    expect(await degradada.json()).toMatchObject({ codigo: "stc-no-habilitado" });
  }, 60_000);

  it("REQ-STC-002: en producción, con un sistema real y su licencia vigente en cada línea, arranca sin líneas degradadas", async () => {
    const { verificar } = await baseConSistemas([
      real("belgrano", vigente),
      real("san-martin", vigente),
      real("urquiza", vigente),
    ]);
    const { log, lineas } = logCapturado();

    api = await iniciarApi({
      configuracion: enProduccion(base?.urlApp ?? ""),
      log,
      verificar,
      evaluacionDelStc: (pool) => componerEvaluacionDelStc({ pool, configuracion: MODULOS }),
    });

    expect((await fetch(`${api.url}/salud`)).status).toBe(200);
    expect(lineas.some((l) => /modo degradado/.test(l.msg))).toBe(false);
    expect((await auditados()).map((r) => r.despues)).toEqual([
      expect.objectContaining({ momento: "arranque", lineasDegradadas: [] }),
    ]);
  }, 60_000);

  it("REQ-STC-002: al detener la API, el modo degradado audita los cambios pendientes con la base todavía abierta", async () => {
    const { verificar, token } = await baseConSistemas([]);
    const { log, lineas } = logCapturado();
    let ahora = new Date("2026-12-10T12:00:00-03:00").getTime();
    const vencidaEnUrquiza = {
      linea: "urquiza",
      motivo: "instrumento-vencido" as const,
      detalle: "La licencia LIC-2024-7 de la línea urquiza venció el 2025-12-31",
    };
    let resultado: (typeof vencidaEnUrquiza)[] = [];

    api = await iniciarApi({
      configuracion: enProduccion(base?.urlApp ?? ""),
      log,
      verificar,
      reloj: { ahora: () => new Date(ahora) },
      componer: (pool) => componerModulos({ pool, configuracion: MODULOS }),
      evaluacionDelStc: () => ({ empresa: MODULOS.concesion.empresa, evaluar: async () => resultado }),
    });

    // La auditoría falla (crm_app pierde el INSERT, un error transitorio): el cambio queda pendiente.
    await (base as BaseDePrueba).pool.query(`revoke insert on auditoria.registro from ${ROLES.app}`);
    resultado = [vencidaEnUrquiza];
    ahora += 60_000;
    const evaluadoEn = new Date(ahora).toISOString();
    const degradada = await fetch(`${api.url}/trafico/decisiones-de-sistema?linea=urquiza`, {
      headers: { authorization: `Bearer ${token}` },
    });
    expect(degradada.status).toBe(503);
    expect(lineas.some((l) => l.msg === "no se pudo auditar el cambio del modo degradado")).toBe(true);
    expect((await auditados()).map((r) => r.despues.momento)).toEqual(["arranque"]);

    // Se arregla y se detiene: el onClose audita antes de cerrar la base.
    await (base as BaseDePrueba).pool.query(`grant insert on auditoria.registro to ${ROLES.app}`);
    const detenida = api;
    api = undefined;
    await detenida.detener();

    expect((await auditados()).map((r) => r.despues)).toEqual([
      expect.objectContaining({ momento: "arranque", lineasDegradadas: [] }),
      { momento: "cambio", lineasDegradadas: [vencidaEnUrquiza], evaluadoEn },
    ]);
    expect(
      lineas.some(
        (l) => l.msg === "la API se cierra con cambios del modo degradado sin auditar: quedan solo en este log",
      ),
    ).toBe(false);
  }, 60_000);

  it("REQ-STC-002: al detener la API con la base colgada, detener() vuelve con tope aunque el último intento siga en vuelo, y si después termina el log lo dice", async () => {
    const { verificar, token } = await baseConSistemas([]);
    const { log, lineas } = logCapturado();
    let ahora = new Date("2026-12-10T12:00:00-03:00").getTime();
    const vencidaEnUrquiza = {
      linea: "urquiza",
      motivo: "instrumento-vencido" as const,
      detalle: "La licencia LIC-2024-7 de la línea urquiza venció el 2025-12-31",
    };
    let resultado: (typeof vencidaEnUrquiza)[] = [];

    api = await iniciarApi({
      configuracion: enProduccion(base?.urlApp ?? ""),
      log,
      verificar,
      reloj: { ahora: () => new Date(ahora) },
      topeDeCierreMs: 300,
      componer: (pool) => componerModulos({ pool, configuracion: MODULOS }),
      evaluacionDelStc: () => ({ empresa: MODULOS.concesion.empresa, evaluar: async () => resultado }),
    });

    // Un cambio queda pendiente (la auditoría falla) y, al detener, otra sesión tiene tomada la cabeza de la auditoría:
    // el último intento queda esperando el bloqueo con un cliente del pool de la API tomado.
    await (base as BaseDePrueba).pool.query(`revoke insert on auditoria.registro from ${ROLES.app}`);
    resultado = [vencidaEnUrquiza];
    ahora += 60_000;
    const evaluadoEn = new Date(ahora).toISOString();
    const degradada = await fetch(`${api.url}/trafico/decisiones-de-sistema?linea=urquiza`, {
      headers: { authorization: `Bearer ${token}` },
    });
    expect(degradada.status).toBe(503);
    await (base as BaseDePrueba).pool.query(`grant insert on auditoria.registro to ${ROLES.app}`);
    const bloqueo = await (base as BaseDePrueba).pool.connect();
    try {
      await bloqueo.query("begin");
      await bloqueo.query("select * from auditoria.cabeza for update");

      const detenida = api;
      api = undefined;
      const detener = detenida.detener().then(() => "detenida");
      const tope = new Promise((listo) => setTimeout(() => listo("colgada"), 4000));
      expect(await Promise.race([detener, tope])).toBe("detenida");
      expect(
        lineas.find(
          (l) => l.msg === "la API se cierra con cambios del modo degradado sin auditar: quedan solo en este log",
        ),
      ).toMatchObject({ topeDeCierreMs: 300, pendientes: [{ momento: "cambio", evaluadoEn }] });
      expect(
        lineas.find(
          (l) =>
            l.msg ===
            "el pool de la base no se cerró a tiempo: quedan consultas en vuelo y la API se cierra sin esperarlas",
        ),
      ).toMatchObject({ level: 50, topeDeCierreMs: 300, clientesTomados: 1 });
    } finally {
      await bloqueo.query("rollback").catch(() => undefined);
      bloqueo.release();
    }

    // Liberado el bloqueo, el intento colgado termina: el cambio queda auditado y el log lo aclara.
    await vi.waitFor(
      () => {
        expect(
          lineas.some(
            (l) =>
              l.msg ===
              "el último intento de auditar los cambios del modo degradado terminó después del tope: quedaron auditados",
          ),
        ).toBe(true);
      },
      { timeout: 5000 },
    );
    expect((await auditados()).map((r) => r.despues)).toEqual([
      expect.objectContaining({ momento: "arranque", lineasDegradadas: [] }),
      { momento: "cambio", lineasDegradadas: [vencidaEnUrquiza], evaluadoEn },
    ]);
  }, 60_000);

  it("REQ-STC-002: en desarrollo no se controla el STC: arranca aunque una línea tenga el simulador", async () => {
    const { verificar } = await baseConSistemas([simulador("belgrano")], "pruebas");

    api = await iniciarApi({
      configuracion: configuracionDePrueba(base?.urlApp ?? "", { DATABASE_URL_MIGRACION: base?.urlMigrador }),
      log: crearLog("silent"),
      verificar,
      evaluacionDelStc: (pool) => componerEvaluacionDelStc({ pool, configuracion: MODULOS }),
    });

    expect((await fetch(`${api.url}/salud`)).status).toBe(200);
    expect(await auditados()).toEqual([]);
  }, 60_000);

  it("REQ-STC-002: el proceso en producción, antes de la TdP y sin sistema conectado en las líneas, arranca sin degradarlas", async () => {
    base = await crearBaseDePrueba();
    await marcarBase(base);
    await base.migrar(RAIZ_DEL_MONOREPO);
    const { salida } = lanzar({
      NODE_ENV: "production",
      DATABASE_URL: base.urlApp,
      PUERTO_API: "0",
      HOST_API: "127.0.0.1",
      LOG_LEVEL: "info",
      ...OIDC_DE_PRODUCCION,
      ...CONCESION_DE_PRODUCCION,
      // La TdP lejos en el futuro: «sin-sistema» todavía no degrada.
      CONCESION_TOMA_DE_POSESION: "2099-03-01T00:00:00-03:00",
      CONCESION_FIN: "2149-02-28",
    });

    await vi.waitFor(() => expect(salida.stdout).toContain('"msg":"api escuchando"'), {
      timeout: 45_000,
      interval: 200,
    });
    expect(salida.stdout).not.toContain("modo degradado");
    expect(salida.stdout).not.toContain("no tiene un sistema conectado vigente");
    expect((await auditados()).map((r) => r.despues)).toEqual([
      expect.objectContaining({ momento: "arranque", lineasDegradadas: [] }),
    ]);
  }, 60_000);

  it("REQ-STC-002: el proceso en producción, desde la TdP y sin sistema conectado en las líneas, arranca degradado y nombra cada una", async () => {
    base = await crearBaseDePrueba();
    await marcarBase(base);
    await base.migrar(RAIZ_DEL_MONOREPO);
    const { salida } = lanzar({
      NODE_ENV: "production",
      DATABASE_URL: base.urlApp,
      PUERTO_API: "0",
      HOST_API: "127.0.0.1",
      LOG_LEVEL: "info",
      ...OIDC_DE_PRODUCCION,
      ...CONCESION_DE_PRODUCCION,
      CONCESION_TOMA_DE_POSESION: "2026-03-01T00:00:00-03:00",
    });

    await vi.waitFor(() => expect(salida.stdout).toContain('"msg":"api escuchando"'), {
      timeout: 45_000,
      interval: 200,
    });
    expect(salida.stdout).toContain("modo degradado");
    for (const linea of ["belgrano", "san-martin", "urquiza"]) {
      expect(salida.stdout).toContain(`La línea ${linea} no tiene un sistema conectado vigente`);
    }
    const [registro] = await auditados();
    expect(registro?.despues).toMatchObject({
      momento: "arranque",
      lineasDegradadas: ["belgrano", "san-martin", "urquiza"].map((linea) => ({ linea, motivo: "sin-sistema" })),
    });
  }, 60_000);
});

// La marca de la base (T1-385): producción arranca solo sobre una base marcada `entorno=produccion`. Es del despliegue,
// así que frena el arranque; la configuración del STC, no (ADR 0019).
describe("proceso de la API y la marca de producción", () => {
  const enProduccion = (databaseUrl: string) =>
    lanzar({
      NODE_ENV: "production",
      DATABASE_URL: databaseUrl,
      PUERTO_API: "0",
      HOST_API: "127.0.0.1",
      LOG_LEVEL: "info",
      ...OIDC_DE_PRODUCCION,
      ...CONCESION_DE_PRODUCCION,
    });

  /** El proceso sale con 1 sin escuchar ni mostrar la clave de la conexión. Devuelve el mensaje del error. */
  async function noArranca(databaseUrl: string, clave?: string): Promise<string> {
    const { proceso, salida } = enProduccion(databaseUrl);
    const [codigo] = await once(proceso, "close");
    expect(codigo).toBe(1);
    expect(salida.stdout).not.toContain("api escuchando");
    expect(salida.stdout + salida.stderr).not.toContain(databaseUrl);
    if (clave) expect(salida.stdout + salida.stderr).not.toContain(clave);
    const linea = salida.stdout.split("\n").find((l) => l.includes("la api no pudo arrancar"));
    const escrita = JSON.parse(linea ?? "{}") as { motivo: string };
    expect(escrita).not.toHaveProperty("err");
    return escrita.motivo;
  }

  /** Lo que el arranque escribe en la base: la evaluación del STC. Si la marca lo frena, no llega a escribirla. */
  async function auditoriaDelArranque() {
    const { rows } = await (base as BaseDePrueba).pool.query("select 1 from auditoria.registro");
    return rows.length;
  }

  it("REQ-PLA-003: en producción, sobre una base migrada sin la marca, no arranca y dice qué crear y qué permisos dar", async () => {
    base = await crearBaseDePrueba();
    await base.migrar(RAIZ_DEL_MONOREPO);
    const mensaje = await noArranca(base.urlApp);
    expect(mensaje).toContain("la base no tiene la marca datos_de_prueba.marca");
    expect(mensaje).toContain("podría tener datos de prueba");
    expect(mensaje).toMatch(/crm_app .*USAGE del esquema datos_de_prueba y SELECT de la tabla/);
    expect(mensaje).toContain("apps/api/README.md");
    expect(await auditoriaDelArranque()).toBe(0);
  }, 60_000);

  it("REQ-PLA-003: en producción, sin migrar y sin la marca, pide la marca antes que la migración", async () => {
    base = await crearBaseDePrueba();
    const mensaje = await noArranca(base.urlApp);
    expect(mensaje).toContain("la base no tiene la marca datos_de_prueba.marca");
    expect(mensaje).not.toContain("db:migrar");
  }, 60_000);

  it("REQ-PLA-003: en producción, sobre una base con la marca vacía, no arranca", async () => {
    base = await crearBaseDePrueba();
    await marcarBase(base);
    await base.pool.query("delete from datos_de_prueba.marca");
    expect(await noArranca(base.urlApp)).toContain("la marca datos_de_prueba.marca está vacía");
  }, 60_000);

  it("REQ-PLA-003: en producción, sobre una base marcada entorno=pruebas, no arranca ni escribe en la auditoría", async () => {
    base = await crearBaseDePrueba();
    await marcarBase(base, "pruebas");
    await base.migrar(RAIZ_DEL_MONOREPO);
    expect(await noArranca(base.urlApp)).toContain("la base está marcada como entorno=pruebas");
    expect(await auditoriaDelArranque()).toBe(0);
  }, 60_000);

  it.each([
    ["USAGE del esquema", `revoke usage on schema datos_de_prueba from ${ROLES.app}`],
    ["SELECT de la tabla", `revoke select on table datos_de_prueba.marca from ${ROLES.app}`],
  ])(
    "REQ-PLA-003: en producción, si crm_app no tiene %s, no arranca y dice qué permisos faltan",
    async (_, revocar) => {
      base = await crearBaseDePrueba();
      await marcarBase(base);
      await base.pool.query(revocar);
      const mensaje = await noArranca(base.urlApp);
      expect(mensaje).toContain("crm_app no tiene permiso para leer la marca");
      expect(mensaje).toContain("USAGE del esquema datos_de_prueba y SELECT de la tabla");
    },
    60_000,
  );

  it("REQ-PLA-003: en producción, sobre una base con datos de prueba, que crm_app no puede leer, manda a revisar DATABASE_URL y no a crear la marca", async () => {
    base = await crearBaseDePrueba();
    await marcarBase(base, "pruebas");
    // Así quedó una base cargada antes de T1-402: la marca no le daba ningún permiso a crm_app.
    await base.pool.query(`revoke all on table datos_de_prueba.marca from ${ROLES.app}`);
    await base.pool.query(`revoke all on schema datos_de_prueba from ${ROLES.app}`);
    const mensaje = await noArranca(base.urlApp);
    expect(mensaje).toContain("Puede ser una base con datos de prueba: revisá primero DATABASE_URL");
    expect(mensaje).toContain("Si dice pruebas, no cambies la marca ni le des permisos: usá otra base");
    expect(mensaje).not.toContain("La crea el administrador");
  }, 60_000);

  it("REQ-PLA-003: en producción, si la base no responde, no arranca y el error no muestra la clave", async () => {
    // Puerto sin nadie escuchando: la marca no se puede leer.
    const mensaje = await noArranca(
      "postgres://crm_app:clave-que-no-se-muestra@127.0.0.1:1/crm",
      "clave-que-no-se-muestra",
    );
    expect(mensaje).toContain("no se pudo leer la marca datos_de_prueba.marca (ECONNREFUSED)");
  }, 60_000);

  it("REQ-PLA-003: en producción, con una clave sin escapar en DATABASE_URL, no arranca y el error no la muestra", async () => {
    // `pg` lanza al armar el cliente, antes de conectarse.
    const mensaje = await noArranca("postgres://crm_app:mal/clave-sin-escapar@127.0.0.1:1/crm", "clave-sin-escapar");
    expect(mensaje).toContain("no se pudo leer la marca datos_de_prueba.marca (ERR_INVALID_URL)");
  }, 60_000);

  /** Deja la tabla de la marca bloqueada hasta el final del test: leerla espera. */
  async function bloquearMarca(enUso: BaseDePrueba) {
    const bloqueo = await enUso.pool.connect();
    alCerrar.push(async () => {
      await bloqueo.query("rollback");
      bloqueo.release();
    });
    await bloqueo.query("begin; lock table datos_de_prueba.marca in access exclusive mode");
  }

  /** Un intermediario que deja de contestar: desde el principio, o cuando pasa la consulta de la marca. */
  async function conBaseQueCalla(databaseUrl: string, desde: "conexion" | "consulta") {
    // Aparte de la URL que se devuelve: si fuera la misma, el intermediario se conectaría a sí mismo.
    const { hostname, port } = new URL(databaseUrl);
    const visto = { consulta: false };
    const abiertos = new Set<Socket>();
    const servidor = crearServidorTcp((cliente) => {
      abiertos.add(cliente);
      cliente.on("error", () => {});
      if (desde === "conexion") return;
      const servidorReal = conectar(Number(port || 5432), hostname);
      abiertos.add(servidorReal);
      servidorReal.on("error", () => {});
      cliente.on("data", (datos) => {
        visto.consulta ||= datos.includes("datos_de_prueba.marca");
        if (!visto.consulta) servidorReal.write(datos);
      });
      servidorReal.on("data", (datos) => cliente.write(datos));
      cliente.on("close", () => servidorReal.destroy());
    });
    await new Promise<void>((listo) => servidor.listen(0, "127.0.0.1", listo));
    alCerrar.push(async () => {
      for (const s of abiertos) s.destroy();
      await new Promise((listo) => servidor.close(listo));
    });
    const intermediario = new URL(databaseUrl);
    intermediario.hostname = "127.0.0.1";
    intermediario.port = String((servidor.address() as AddressInfo).port);
    return { url: intermediario.toString(), visto };
  }

  /** El error de una marca que no se pudo leer: no la da por ausente, no manda a crearla y no lleva la conexión. */
  function esperarSinRespuesta(mensaje: string, detalle: string) {
    expect(mensaje).toContain(`no se pudo leer la marca datos_de_prueba.marca (${detalle})`);
    expect(mensaje).toContain("No quiere decir que la marca falte: no la crees ni la cambies por este error");
    expect(mensaje).toContain("DATABASE_URL");
    expect(mensaje).not.toContain("no tiene la marca");
    expect(mensaje).not.toContain("La crea el administrador");
    expect(mensaje).not.toMatch(/127\.0\.0\.1|localhost|postgres:|clave/);
  }

  it("REQ-PLA-003: en producción, con la tabla de la marca bloqueada, no se cuelga: sale con 1 y dice que no la pudo leer", async () => {
    base = await crearBaseDePrueba();
    await marcarBase(base);
    await base.migrar(RAIZ_DEL_MONOREPO);
    await bloquearMarca(base);
    // 57014: la base cortó la consulta por su tope.
    esperarSinRespuesta(await noArranca(base.urlApp), "57014");
    expect(await auditoriaDelArranque()).toBe(0);
  }, 60_000);

  it.each([
    ["no contesta la conexión", "conexion"],
    ["deja de contestar en la consulta", "consulta"],
  ] as const)(
    "REQ-PLA-003: en producción, con una base que %s, no se cuelga: sale con 1 y no escribe nada",
    async (_, desde) => {
      base = await crearBaseDePrueba();
      await marcarBase(base);
      await base.migrar(RAIZ_DEL_MONOREPO);
      const { url, visto } = await conBaseQueCalla(base.urlApp, desde);
      esperarSinRespuesta(await noArranca(url), "sin respuesta a tiempo");
      expect(visto.consulta).toBe(desde === "consulta");
      expect(await auditoriaDelArranque()).toBe(0);
    },
    60_000,
  );

  it.each([
    ["production", OIDC_DE_PRODUCCION],
    [undefined, {}],
  ])(
    "REQ-PLA-003: con NODE_ENV %s, el error de una base que no responde es distinto del de una marca ausente y no lleva datos de la conexión",
    async (nodeEnv, oidc) => {
      const { verificar } = await identidadDePrueba();
      for (const [url, codigo] of [
        ["postgres://crm_app:clave-secreta@127.0.0.1:1/crm", "ECONNREFUSED"],
        // `pg` lanza al armar el cliente, y su error trae la URL entera.
        ["postgres://crm_app:mal/clave-secreta@127.0.0.1:1/crm", "ERR_INVALID_URL"],
      ] as const) {
        const configuracion = configuracionDePrueba(url, { NODE_ENV: nodeEnv, ...oidc });
        const error = await iniciarApi({ configuracion, log: crearLog("silent"), verificar }).then(
          () => undefined,
          (e: unknown) => e as Error,
        );
        expect(error?.name).toBe("MarcaSinRespuesta");
        esperarSinRespuesta(error?.message ?? "", codigo);
        expect(error?.cause).toBeUndefined();
        expect(JSON.stringify({ ...error }) + error?.stack).not.toContain("clave-secreta");
      }
    },
  );

  it("REQ-PLA-003: una base que contesta y no da el SSL que pide la URL no se informa como una que no responde a tiempo", async () => {
    // Al pedido de SSL, PostgreSQL contesta «N» si no lo ofrece: `pg` corta en el momento, con un error sin código.
    const servidor = crearServidorTcp((cliente) => {
      cliente.on("error", () => {});
      cliente.once("data", () => cliente.write("N"));
    });
    await new Promise<void>((listo) => servidor.listen(0, "127.0.0.1", listo));
    alCerrar.push(() => new Promise((listo) => servidor.close(listo)));
    const { port } = servidor.address() as AddressInfo;
    const { verificar } = await identidadDePrueba();
    const configuracion = configuracionDePrueba(
      `postgres://crm_app:clave-secreta@127.0.0.1:${port}/crm?sslmode=require`,
    );
    const error = await iniciarApi({ configuracion, log: crearLog("silent"), verificar }).then(
      () => undefined,
      (e: unknown) => e as Error,
    );
    expect(error?.name).toBe("MarcaSinRespuesta");
    esperarSinRespuesta(error?.message ?? "", "la conexión falló sin dar un código; puede ser la contraseña o el SSL");
  });

  it("REQ-PLA-003: en producción, marcada entorno=produccion antes de migrar, arranca y responde la salud", async () => {
    base = await crearBaseDePrueba();
    await marcarBase(base);
    await base.migrar(RAIZ_DEL_MONOREPO);
    const { salida } = enProduccion(base.urlApp);
    await vi.waitFor(() => expect(salida.stdout).toContain('"msg":"api escuchando"'), {
      timeout: 45_000,
      interval: 200,
    });
    const linea = salida.stdout.split("\n").find((l) => l.includes("api escuchando"));
    const { url } = JSON.parse(linea ?? "{}") as { url: string };
    expect((await fetch(`${url}/salud`)).status).toBe(200);
  }, 60_000);

  it.each([
    ["ausente", undefined],
    ["mal escrito", "Production"],
  ])(
    "REQ-PLA-003: con NODE_ENV %s, sobre una base marcada entorno=produccion, no arranca ni migra",
    async (_, nodeEnv) => {
      base = await crearBaseDePrueba();
      await marcarBase(base);
      const { verificar } = await identidadDePrueba();
      await expect(
        iniciarApi({
          configuracion: configuracionDePrueba(base.urlApp, {
            NODE_ENV: nodeEnv,
            // Con la credencial del migrador a mano, sin este control migraría.
            DATABASE_URL_MIGRACION: base.urlMigrador,
          }),
          log: crearLog("silent"),
          verificar,
        }),
      ).rejects.toThrow(/la base está marcada como entorno=produccion y NODE_ENV no es production/);
      expect(await esquemaYDueño(base.pool, "plataforma")).toBeUndefined();
      expect(await esquemaYDueño(base.pool, "auditoria")).toBeUndefined();
    },
    60_000,
  );

  it("REQ-PLA-003: crm_app lee la marca y no la puede cambiar, borrar ni agregar", async () => {
    base = await crearBaseDePrueba();
    await marcarBase(base);
    const { poolApp } = base;
    expect((await poolApp.query("select entorno from datos_de_prueba.marca")).rows).toEqual([
      { entorno: "produccion" },
    ]);
    for (const sentencia of [
      "update datos_de_prueba.marca set entorno = 'pruebas'",
      "delete from datos_de_prueba.marca",
      "truncate datos_de_prueba.marca",
      "insert into datos_de_prueba.marca (unica, entorno, semilla, referencia) values (null, 'pruebas', 'x', now())",
      "drop table datos_de_prueba.marca",
      "create table datos_de_prueba.otra (id int)",
    ]) {
      await expect(poolApp.query(sentencia), sentencia).rejects.toMatchObject({ code: "42501" });
    }
  }, 60_000);

  /** Como la deja la carga de datos de prueba: la marca es del migrador, y crm_app la puede leer (T1-402). */
  async function basePruebasCargada() {
    const nueva = await crearBaseDePrueba();
    base = nueva;
    await marcarBase(nueva, "pruebas");
    await nueva.pool.query(`alter schema datos_de_prueba owner to ${ROLES.migrador}`);
    await nueva.pool.query(`alter table datos_de_prueba.marca owner to ${ROLES.migrador}`);
    return nueva;
  }

  /** Arranca fuera de producción con la credencial del migrador a mano: si nada la frena, migra. */
  async function iniciarFueraDeProduccion(enUso: BaseDePrueba, nodeEnv?: string) {
    const { verificar } = await identidadDePrueba();
    const { log, lineas } = logCapturado();
    const configuracion = configuracionDePrueba(enUso.urlApp, {
      NODE_ENV: nodeEnv,
      DATABASE_URL_MIGRACION: enUso.urlMigrador,
    });
    api = await iniciarApi({ configuracion, log, verificar });
    return { url: api.url, lineas };
  }

  it("REQ-PLA-003: fuera de producción, una base con datos de prueba, con la marca legible, migra y arranca sin avisar", async () => {
    const { url, lineas } = await iniciarFueraDeProduccion(await basePruebasCargada());
    expect((await fetch(`${url}/salud`)).status).toBe(200);
    expect(await esquemaYDueño((base as BaseDePrueba).pool, "plataforma")).toBe(ROLES.migrador);
    expect(lineas.filter((l) => /marca/i.test(l.msg))).toEqual([]);
  }, 60_000);

  it("REQ-PLA-003: fuera de producción, sin la marca, migra y arranca sin avisar", async () => {
    base = await crearBaseDePrueba();
    const { url, lineas } = await iniciarFueraDeProduccion(base);
    expect((await fetch(`${url}/salud`)).status).toBe(200);
    expect(await esquemaYDueño(base.pool, "plataforma")).toBe(ROLES.migrador);
    expect(lineas.filter((l) => /marca/i.test(l.msg))).toEqual([]);
  }, 60_000);

  const SIN_USAGE = `revoke usage on schema datos_de_prueba from ${ROLES.app}`;
  const SIN_SELECT = `revoke select on table datos_de_prueba.marca from ${ROLES.app}`;
  it.each([
    ["produccion", "USAGE del esquema", undefined, SIN_USAGE],
    ["produccion", "SELECT de la tabla", "Production", SIN_SELECT],
    ["pruebas", "USAGE del esquema", undefined, SIN_USAGE],
    ["pruebas", "SELECT de la tabla", "development", SIN_SELECT],
  ] as const)(
    "REQ-PLA-003: fuera de producción, con la marca entorno=%s y crm_app sin %s (NODE_ENV %s), no arranca ni migra y dice cómo dar los permisos",
    async (entorno, _, nodeEnv, revocar) => {
      base = await crearBaseDePrueba();
      await marcarBase(base, entorno);
      await base.pool.query(revocar);
      const error = await iniciarFueraDeProduccion(base, nodeEnv).then(
        () => undefined,
        (e: unknown) => e as Error,
      );
      expect(error?.name).toBe("MarcaIlegibleFueraDeProduccion");
      const mensaje = error?.message ?? "";
      expect(mensaje).toContain("crm_app no tiene permiso para leer la marca datos_de_prueba.marca");
      expect(mensaje).toContain("USAGE del esquema datos_de_prueba y SELECT de la tabla");
      expect(mensaje).toContain("repetí la carga con la misma semilla");
      expect(mensaje).toContain("Si la marca es de otro dueño, los da él");
      expect(mensaje).toContain("NODE_ENV=production");
      expect(await esquemaYDueño(base.pool, "plataforma")).toBeUndefined();
      expect(await esquemaYDueño(base.pool, "auditoria")).toBeUndefined();
    },
    60_000,
  );

  it("REQ-PLA-003: fuera de producción, con la tabla de la marca bloqueada, no se cuelga, no arranca y no migra", async () => {
    const cargada = await basePruebasCargada();
    await bloquearMarca(cargada);
    const error = await iniciarFueraDeProduccion(cargada).then(
      () => undefined,
      (e: unknown) => e as Error,
    );
    expect(error?.name).toBe("MarcaSinRespuesta");
    esperarSinRespuesta(error?.message ?? "", "57014");
    expect(await esquemaYDueño(cargada.pool, "plataforma")).toBeUndefined();
    expect(await esquemaYDueño(cargada.pool, "auditoria")).toBeUndefined();
  }, 60_000);

  it("REQ-PLA-003: fuera de producción, los permisos que nombra el error alcanzan para arrancar una base cargada antes", async () => {
    const cargada = await basePruebasCargada();
    await cargada.pool.query(SIN_USAGE);
    await cargada.pool.query(SIN_SELECT);
    const mensaje = await iniciarFueraDeProduccion(cargada).then(
      () => "",
      (e: Error) => e.message,
    );
    const permisos = [...mensaje.matchAll(/`(grant [^`]+)`/g)].map((m) => m[1] as string);
    expect(permisos).toHaveLength(2);
    // Los da el dueño de la marca, sin ser superusuario.
    await cargada.pool.query(`begin; set local role ${ROLES.migrador}; ${permisos.join("; ")}; commit`);
    const { url } = await iniciarFueraDeProduccion(cargada);
    expect((await fetch(`${url}/salud`)).status).toBe(200);
  }, 60_000);
});

// Alcance por ramal de los subcontratistas (ADR 0009 §4, REQ-RED-006): el proceso real inyecta la implementación de la
// red ferroviaria en el plugin de identidad (T1-84). Un subcontratista al que la red no le asigna el ramal no puede
// dar de alta un bien ahí aunque su token lo traiga.
describe("proceso de la API y las asignaciones de red", () => {
  it("REQ-RED-006: el proceso inyecta las asignaciones de red: sin el ramal asignado, el subcontratista no lo alcanza", async () => {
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
      });
      await vi.waitFor(() => expect(salida.stdout).toContain('"msg":"api escuchando"'), {
        timeout: 45_000,
        interval: 200,
      });
      const linea = salida.stdout.split("\n").find((l) => l.includes("api escuchando"));
      const { url } = JSON.parse(linea ?? "{}") as { url: string };
      // La red del ramal, ya migrada por el proceso: un tramo del anexo I y ningún responsable asignado a via-norte.
      await base.db.transaction().execute(async (trx) => {
        await darDeAltaLinea(trx, { codigo: "belgrano", nombre: "Belgrano" });
        await darDeAltaRamal(trx, { id: "c3", linea: "belgrano", nombre: "Ramal C-3" });
      });
      await base.pool.query(`
        insert into red_ferroviaria.tramos
          (linea, ramal, km_desde, km_hasta, origen_tipo, origen_linea, origen_pagina, origen_fila, vigente_desde)
        values ('belgrano', 'c3', 0, 100, 'anexo-i', 'belgrano', 30, 1, '2024-01-01')`);
      const alta = (usuario: Usuario) =>
        fetch(`${url}/bienes/inventario`, {
          method: "POST",
          headers: { authorization: `Bearer ${realm.tokenDe(usuario)}`, "content-type": "application/json" },
          body: JSON.stringify({
            clase: "transferido",
            linea: "belgrano",
            tipo: "otro",
            descripcion: "Galpón",
            ramal: "c3",
            km: 5,
          }),
        });
      const subcontratista: Usuario = {
        ...USUARIOS_DE_EJEMPLO.subcontratista,
        alcance: { empresas: ["via-norte"], lineas: ["belgrano"], ramales: ["c3"] },
      };

      const sinAsignar = await alta(subcontratista);
      expect(sinAsignar.status).toBe(404);
      const delConcesionario = await alta(USUARIOS_DE_EJEMPLO.concesionario);
      expect(delConcesionario.status).toBe(201);
    } finally {
      await realm.cerrar();
    }
  }, 60_000);
});

describe("proceso de la API y un error que nadie atendió", () => {
  it.each([
    ["uncaughtException", "throw error"],
    ["unhandledRejection", "Promise.reject(error)"],
  ])(
    "REQ-PLA-003: %s: sale con 1 y no queda el mensaje ni el detalle en ninguna salida",
    async (origen, falla) => {
      base = await crearBaseDePrueba();
      // Se carga antes que la API y falla cuando el test se lo pide, con la API ya escuchando.
      const provocar = `process.on("SIGUSR2", () => {
        const error = Object.assign(new RangeError("Juana Inventada"), { detail: "Key (dni)=(99111222)" });
        ${falla};
      });`;
      const { proceso, salida } = lanzar({
        DATABASE_URL: base.url,
        PUERTO_API: "0",
        HOST_API: "127.0.0.1",
        LOG_LEVEL: "info",
        NODE_OPTIONS: `--import=data:text/javascript,${encodeURIComponent(provocar)}`,
      });
      await vi.waitFor(() => expect(salida.stdout).toContain('"msg":"api escuchando"'), {
        timeout: 45_000,
        interval: 200,
      });
      proceso.kill("SIGUSR2");
      const [codigo] = await once(proceso, "close");

      expect(codigo).toBe(1);
      for (const dato of ["Juana", "99111222"]) expect(salida.stdout + salida.stderr).not.toContain(dato);
      const linea = salida.stdout.split("\n").find((l) => l.includes("error sin atender"));
      expect(JSON.parse(linea ?? "{}")).toMatchObject({ level: 60, origen, falla: { clase: "RangeError" } });
    },
    60_000,
  );
});

describe("fallaDelArranque", () => {
  it("REQ-PLA-003: el motivo va solo en los errores que escribe la API para quien despliega", () => {
    const propio = fallaDelArranque(new BaseDesactualizada([{ esquema: "bienes", nombre: "0001.sql", huella: "x" }]));
    expect(propio).toMatchObject({
      falla: { clase: "BaseDesactualizada" },
      motivo: expect.stringContaining("bienes/"),
    });
    const ajeno = fallaDelArranque(new Error("duplicate key: Juana Inventada"));
    expect(ajeno).not.toHaveProperty("motivo");
    expect(JSON.stringify(ajeno)).not.toContain("Juana");
  });
});
