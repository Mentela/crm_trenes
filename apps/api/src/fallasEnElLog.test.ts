// Qué queda en el log cuando algo falla (T1-581): se lee cada línea ya escrita, no el objeto que se le pasa a pino. Los
// errores son de PostgreSQL de verdad, con la credencial de la aplicación (crm_app), y citan a una persona inventada.
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Readable } from "node:stream";
import { inspect } from "node:util";
import { crearDb, crearPool, type Kysely, sql } from "@crm/db";
import { type BaseDePrueba, crearBaseDePrueba, ROLES } from "@crm/db/pruebas";
import { ErrorDeDominio } from "@crm/nucleo";
import type { FastifyInstance, FastifyPluginAsync } from "fastify";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { cerrarConTope, instalarApagado } from "./apagado.ts";
import { crearApp } from "./app.ts";
import { type Api, iniciarApi } from "./arranque.ts";
import { leerConfiguracion } from "./configuracion.ts";
import { instalarFallasDelProceso } from "./fallasDelProceso.ts";
import { crearLog } from "./log.ts";
import { identidadDePrueba } from "./pruebas.test-utils.ts";

const NOMBRE = "Juana Inventada";
const DNI = "99111222";
const publica = { config: { permiso: "publico" as const } };

/**
 * Cuánto se espera lo que ya tiene que haber pasado (T1-620). Solo acota la espera: ningún test mide cuánto tarda. Con la
 * máquina cargada no alcanzan ni el segundo de `vi.waitFor` ni el minuto por test de vitest.config.ts para el que crea una
 * base y le aplica todas las migraciones.
 */
const PLAZO_DEL_LOG_MS = 15_000;
const PLAZO_CON_MIGRACIONES_MS = 240_000;

type Linea = Record<string, unknown> & { msg?: string; falla?: Record<string, unknown> };

let base: BaseDePrueba<object>;
let db: Kysely<object>;
let app: FastifyInstance | undefined;
let api: Api | undefined;
let otraBase: BaseDePrueba<object> | undefined;
let escrito = "";
/** Todo lo que escribió el test, también al cerrar: `escrito` se vacía antes de saber si falló. */
let registro = "";

beforeAll(async () => {
  base = await crearBaseDePrueba<object>();
  db = crearDb<object>(base.poolApp);
  await base.pool.query(`
    create schema fallas_de_prueba;
    create table fallas_de_prueba.personas (
      nombre text constraint personas_nombre_unico unique,
      dni text constraint personas_dni_de_prueba check (dni <> '${DNI}')
    );
    grant usage on schema fallas_de_prueba to ${ROLES.app};
    grant select, insert on fallas_de_prueba.personas to ${ROLES.app};
    insert into fallas_de_prueba.personas values ('${NOMBRE}', '1');`);
});
// Si un test falla, su error completo y lo que escribió la API quedan en un archivo y en la salida (T1-620): un test que
// se pasa de tiempo no dice en qué paso estaba, y las líneas del log tienen su hora. Los datos son inventados.
beforeEach(({ onTestFailed }) => {
  registro = "";
  onTestFailed(({ task }) => {
    const errores = inspect(task.result?.errors, { depth: 10, maxStringLength: null, maxArrayLength: null });
    const detalle = `${task.name}\n\n${errores}\n\nLo que escribió la API:\n${registro}`;
    const archivo = join(mkdtempSync(join(tmpdir(), "crm-fallas-en-el-log-")), "falla.txt");
    writeFileSync(archivo, detalle);
    console.error(`Falla guardada en ${archivo}\n${detalle}`);
  });
});
afterEach(async () => {
  await app?.close();
  app = undefined;
  await api?.detener();
  api = undefined;
  await otraBase?.cerrar();
  otraBase = undefined;
  escrito = "";
});
afterAll(() => base?.cerrar());

const logDePrueba = () =>
  crearLog("trace", {
    write: (texto: string) => {
      escrito += texto;
      registro += texto;
    },
  });
const lineas = (): Linea[] =>
  escrito
    .split("\n")
    .filter(Boolean)
    .map((linea) => JSON.parse(linea));
const linea = (msg: string) => {
  const hallada = lineas().find((l) => l.msg === msg);
  if (!hallada) throw new Error(`No se escribió «${msg}»: ${lineas().map((l) => l.msg)}`);
  return hallada;
};

/** Ni el dato ni nada del texto del error, en ninguna línea; y nunca con la clave `err`, que pino escribe entera. */
function sinDatos(texto = escrito) {
  for (const dato of ["Juana", "Inventada", DNI, "invalid input", "duplicate key", "Failing row", "already exists"]) {
    expect(texto).not.toContain(dato);
  }
  for (const l of lineas()) expect(l).not.toHaveProperty("err");
}

const ILEGIBLE_COMO_NUMERO = () => sql`select ${NOMBRE}::text::int`.execute(db);
const REPETIDO = () => sql`insert into fallas_de_prueba.personas values (${NOMBRE}, '2')`.execute(db);
const RECHAZADO = () => sql`insert into fallas_de_prueba.personas values ('otra', ${DNI})`.execute(db);

/** El error tal cual llega, con el dato: si dejara de traerlo, los tests no probarían nada. */
async function errorReal(consulta: () => Promise<unknown> = REPETIDO): Promise<Error> {
  const error = await consulta().then(
    () => undefined,
    (e: unknown) => e as Error & { detail?: string },
  );
  if (!error) throw new Error("la consulta tenía que fallar");
  expect(`${error.message} ${error.detail}`).toMatch(new RegExp(`${NOMBRE}|${DNI}`));
  return error;
}

async function crear(rutas: (app: FastifyInstance) => void) {
  const { verificar } = await identidadDePrueba();
  // Las rutas entran como las de un módulo: con el log que les da la API.
  const modulo: FastifyPluginAsync = async (instancia) => rutas(instancia);
  app = crearApp({ db, verificar, log: logDePrueba(), modulos: [modulo] });
  return app;
}

describe("un error no controlado en una ruta", () => {
  it.each([
    ["22P02, con el dato en el mensaje", ILEGIBLE_COMO_NUMERO, { codigo: "22P02" }],
    [
      "23505, con el dato en el detalle",
      REPETIDO,
      { codigo: "23505", restriccion: "personas_nombre_unico", tabla: "personas" },
    ],
    [
      "23514, con la fila entera en el detalle",
      RECHAZADO,
      { codigo: "23514", restriccion: "personas_dni_de_prueba", tabla: "personas" },
    ],
  ])(
    "REQ-PLA-003: %s: no aparece en el log ni en la respuesta, y se encuentra la falla",
    async (_, consulta, queda) => {
      await errorReal(consulta);
      const instancia = await crear((a) => a.post("/personas/:id", publica, async () => await consulta()));
      const respuesta = await instancia.inject({ method: "POST", url: "/personas/7?x=1", payload: {} });

      const traceId = respuesta.headers["x-trace-id"];
      expect(respuesta.statusCode).toBe(500);
      expect(respuesta.headers["content-type"]).toContain("application/problem+json");
      expect(respuesta.json()).toEqual({
        type: "https://crm-ferroviario.ar/problemas/error-interno",
        title: "Error interno",
        status: 500,
        detail: "Ocurrió un error inesperado. Ya quedó registrado.",
        codigo: "error-interno",
        instance: "/personas/7",
        traceId,
      });
      sinDatos(respuesta.body);
      sinDatos();
      const { falla, ...resto } = linea("error no controlado");
      expect(resto).toMatchObject({ level: 50, proceso: "api", traceId, ruta: "/personas/:id" });
      expect(falla).toMatchObject({ clase: "DatabaseError", ...queda });
      expect(JSON.stringify(falla?.pila)).toContain("apps/api/src/fallasEnElLog.test.ts:");
    },
  );

  it("REQ-PLA-003: el resumen va entero: las causas y los errores de un Promise.any", async () => {
    const instancia = await crear((a) => {
      a.get("/causa", publica, async () => {
        throw new TypeError(`no se pudo con ${NOMBRE}`, { cause: await errorReal() });
      });
      a.get("/varios", publica, async () => Promise.any([REPETIDO(), ILEGIBLE_COMO_NUMERO()]));
    });
    expect((await instancia.inject({ url: "/causa" })).statusCode).toBe(500);
    expect((await instancia.inject({ url: "/varios" })).statusCode).toBe(500);

    sinDatos();
    const [causa, varios] = lineas().filter((l) => l.msg === "error no controlado");
    expect(causa?.falla).toMatchObject({
      clase: "TypeError",
      causa: { codigo: "23505", restriccion: "personas_nombre_unico" },
    });
    expect(varios?.falla).toMatchObject({
      clase: "AggregateError",
      errores: [{ codigo: "23505" }, { codigo: "22P02" }],
    });
  });

  it("REQ-PLA-003: vale para lo que no es de la base, aunque no sea un Error", async () => {
    const instancia = await crear((a) => {
      a.get("/comun", publica, async () => {
        throw Object.assign(new Error(`falló ${NOMBRE}`), { persona: { dni: DNI } });
      });
      a.get("/texto", publica, async () => {
        throw NOMBRE;
      });
      a.get("/objeto", publica, async () => {
        throw { message: NOMBRE, detail: DNI };
      });
    });
    for (const url of ["/comun", "/texto", "/objeto"]) {
      const respuesta = await instancia.inject({ url });
      expect(respuesta.statusCode).toBe(500);
      sinDatos(respuesta.body);
    }
    sinDatos();
    expect(lineas().filter((l) => l.msg === "error no controlado")).toHaveLength(3);
    expect(linea("error no controlado").falla).toMatchObject({ clase: "Error" });
  });

  it("REQ-PLA-003: un error de dominio sigue como estaba: su código y su estado, sin el resumen", async () => {
    const instancia = await crear((a) =>
      a.get("/dominio", publica, async () => {
        throw new ErrorDeDominio({ codigo: "plazo-vencido", titulo: "El plazo venció", estado: 409 });
      }),
    );
    expect((await instancia.inject({ url: "/dominio" })).statusCode).toBe(409);
    expect(linea("solicitud rechazada")).toMatchObject({ codigo: "plazo-vencido", status: 409 });
    expect(linea("solicitud rechazada")).not.toHaveProperty("falla");
  });

  // Los módulos cuelgan ese fallo del error del pedido para que se vea en el log (T1-258): puede quedar un archivo que no
  // se puede borrar y sin auditoría.
  it("REQ-PLA-003: si además falló la auditoría del intento, el log dice las dos fallas, sin datos", async () => {
    const instancia = await crear((a) => {
      a.post("/quinientos", publica, async () => {
        throw Object.assign(await errorReal(RECHAZADO), { falloDeLaAuditoria: await errorReal() });
      });
      a.post("/dominio", publica, async () => {
        const rechazo = new ErrorDeDominio({ codigo: "plazo-vencido", titulo: "El plazo venció", estado: 409 });
        throw Object.assign(rechazo, { falloDeLaAuditoria: await errorReal() });
      });
    });
    for (const [url, estado] of [
      ["/quinientos", 500],
      ["/dominio", 409],
    ] as const) {
      const respuesta = await instancia.inject({ method: "POST", url, payload: {} });
      expect(respuesta.statusCode).toBe(estado);
      expect(respuesta.body).not.toContain("falloDeLaAuditoria");
      sinDatos(respuesta.body);
    }
    sinDatos();
    const falloDeLaAuditoria = { clase: "DatabaseError", codigo: "23505", restriccion: "personas_nombre_unico" };
    expect(linea("error no controlado")).toMatchObject({ falla: { codigo: "23514" }, falloDeLaAuditoria });
    expect(linea("solicitud rechazada")).toMatchObject({ codigo: "plazo-vencido", falloDeLaAuditoria });
  });
});

describe("lo que Fastify escribe por su cuenta", () => {
  it("REQ-PLA-003: una respuesta que se corta a la mitad", async () => {
    const error = await errorReal();
    const instancia = await crear((a) =>
      a.get("/descarga", publica, async (_, reply) =>
        reply.type("text/plain").send(
          Readable.from(
            (async function* () {
              yield "primera parte";
              await new Promise((listo) => setTimeout(listo, 50));
              throw error;
            })(),
          ),
        ),
      ),
    );
    const url = await instancia.listen({ port: 0, host: "127.0.0.1" });
    await fetch(`${url}/descarga`)
      .then((r) => r.text())
      .catch(() => undefined);
    await vi.waitFor(() => linea("response terminated with an error with headers already sent"), PLAZO_DEL_LOG_MS);
    sinDatos();
    expect(linea("response terminated with an error with headers already sent").falla).toMatchObject({
      codigo: "23505",
      restriccion: "personas_nombre_unico",
    });
  });

  it("REQ-PLA-003: un manejador que falla después de responder", async () => {
    const instancia = await crear((a) =>
      a.get("/tarde", publica, async (_, reply) => {
        reply.send("ya está");
        await REPETIDO();
      }),
    );
    await instancia.inject({ url: "/tarde" });
    await vi.waitFor(() => linea("Promise errored, but reply.sent = true was set"), PLAZO_DEL_LOG_MS);
    sinDatos();
    expect(linea("Promise errored, but reply.sent = true was set").falla).toMatchObject({ codigo: "23505" });
  });

  it("REQ-PLA-003: ganchos que fallan antes, durante y después de la respuesta", async () => {
    const instancia = await crear((a) => {
      for (const gancho of ["preHandler", "onSend", "onResponse"] as const) {
        let veces = 0;
        const fallar = async () => {
          veces += 1;
          if (veces === 1) await REPETIDO();
        };
        a.get(`/${gancho}`, { ...publica, [gancho]: fallar }, async () => "hola");
      }
      a.addHook("onListen", async () => {
        await REPETIDO();
      });
    });
    await instancia.listen({ port: 0, host: "127.0.0.1" });
    for (const [gancho, estado] of [
      ["preHandler", 500],
      ["onSend", 500],
      ["onResponse", 200],
    ] as const) {
      const respuesta = await instancia.inject({ url: `/${gancho}` });
      expect(respuesta.statusCode).toBe(estado);
      sinDatos(respuesta.body);
    }
    await vi.waitFor(
      () => expect(lineas().filter((l) => l.falla?.codigo === "23505")).toHaveLength(4),
      PLAZO_DEL_LOG_MS,
    );
    sinDatos();
    expect(linea("request errored")).toMatchObject({ falla: { codigo: "23505" }, traceId: expect.any(String) });
  });
});

describe("lo que alguien escribe a mano con el log de la API", () => {
  it("REQ-PLA-003: con cualquier forma de pasarle el error, queda solo el resumen", async () => {
    const error = await errorReal();
    const instancia = await crear((a) =>
      a.get("/a-mano", publica, async (request) => {
        request.log.error(error);
        request.log.error(error, "suelto con texto");
        request.log.warn({ err: error });
        request.log.warn({ err: error }, "con err");
        request.log.warn({ err: error, inventarioId: "7" }, error.message);
        request.log.warn({ err: error, msg: error.message });
        request.log.error({ error, otro: 1 }, "con otra clave");
        request.log.error({ fallas: [error, "texto"] }, "en una lista");
        request.log.error({ err: { message: NOMBRE, detail: DNI } }, "algo que no es un Error");
        request.log.error("con el error de argumento: %s", error);
        request.log.child({ hijo: true }).error({ err: error }, "de un log hijo");
        return "hola";
      }),
    );
    expect((await instancia.inject({ url: "/a-mano" })).statusCode).toBe(200);

    sinDatos();
    const escritas = lineas().filter((l) => !["incoming request", "request completed"].includes(l.msg ?? ""));
    expect(escritas).toHaveLength(11);
    const queda = { clase: "DatabaseError", codigo: "23505", restriccion: "personas_nombre_unico" };
    for (const msg of ["suelto con texto", "con err", "de un log hijo"]) expect(linea(msg).falla).toMatchObject(queda);
    expect(escritas.filter((l) => l.msg === "error sin descripción")).toHaveLength(4);
    expect(escritas.find((l) => l.inventarioId === "7")?.falla).toMatchObject(queda);
    expect(linea("con otra clave")).toMatchObject({ error: queda, otro: 1 });
    expect(linea("en una lista")).toMatchObject({ fallas: [queda, "texto"] });
    expect(linea("con el error de argumento: DatabaseError 23505")).toBeDefined();
  });

  it("REQ-PLA-003: un log hijo que lleva el error en sus datos escribe el resumen en cada línea", async () => {
    logDePrueba()
      .child({ err: await errorReal() })
      .info("del hijo");
    expect(linea("del hijo").err).toMatchObject({ clase: "DatabaseError", codigo: "23505" });
    for (const dato of ["Juana", DNI, "duplicate key", "already exists"]) expect(escrito).not.toContain(dato);
  });

  it("lo que no es un error se escribe como siempre", () => {
    const log = logDePrueba();
    log.info("solo texto");
    log.info({ migraciones: 3, ruta: null, error: { codigo: "x" } }, "con %s", "datos");
    log.warn({ err: undefined }, "sin error");
    expect(lineas()).toMatchObject([
      { level: 30, msg: "solo texto" },
      { migraciones: 3, ruta: null, error: { codigo: "x" }, msg: "con datos" },
      { level: 40, msg: "sin error" },
    ]);
  });
});

describe("los errores del proceso", () => {
  it("REQ-PLA-003: la salud escribe el resumen de lo que dijo la base", async () => {
    const pool = crearPool({
      url: "postgres://crm_app:clave-de-prueba@127.0.0.1:1/crm",
      connectionTimeoutMillis: 2000,
    });
    const { verificar } = await identidadDePrueba();
    app = crearApp({ db: crearDb<object>(pool), verificar, log: logDePrueba() });
    try {
      expect((await app.inject({ url: "/salud" })).statusCode).toBe(503);
      const escrita = linea("la base no responde al chequeo de salud");
      expect(escrita).not.toHaveProperty("err");
      expect(escrita).toMatchObject({ falla: { codigo: "ECONNREFUSED" }, traceId: expect.any(String) });
      expect(escrito).not.toContain("127.0.0.1:1");
    } finally {
      await pool.end();
    }
  });

  it("REQ-PLA-003: una conexión ociosa del pool que se corta", { timeout: PLAZO_CON_MIGRACIONES_MS }, async () => {
    // Base propia: se cortan sus conexiones de crm_app, y las de la común las usan los demás tests.
    otraBase = await crearBaseDePrueba<object>();
    const { verificar } = await identidadDePrueba();
    api = await iniciarApi({
      configuracion: leerConfiguracion({
        DATABASE_URL: otraBase.urlApp,
        DATABASE_URL_MIGRACION: otraBase.urlMigrador,
        PUERTO_API: "0",
        HOST_API: "127.0.0.1",
      }),
      log: logDePrueba(),
      verificar,
    });
    expect((await fetch(`${api.url}/salud`)).status).toBe(200);
    await otraBase.pool.query(
      `select pg_terminate_backend(pid) from pg_stat_activity
        where datname = current_database() and usename = $1 and pid <> pg_backend_pid()`,
      [new URL(otraBase.urlApp).username],
    );
    await vi.waitFor(() => linea("error en una conexión ociosa del pool"), PLAZO_DEL_LOG_MS);
    const escrita = linea("error en una conexión ociosa del pool");
    expect(escrita).not.toHaveProperty("err");
    expect(escrita.falla).toMatchObject({ clase: "DatabaseError", codigo: "57P01" });
    expect(escrito).not.toContain("terminating connection");
  });

  it("REQ-PLA-003: un apagado que falla", async () => {
    const error = await errorReal();
    const instancia = await crear((a) =>
      a.addHook("onClose", async () => {
        throw error;
      }),
    );
    await instancia.ready();
    let alRecibir: ((senal: "SIGTERM") => void) | undefined;
    const salir = vi.fn();
    instalarApagado({
      proceso: { on: (_, manejador) => (alRecibir = manejador), off: () => {} },
      detener: () => cerrarConTope(instancia, 5000),
      log: logDePrueba(),
      salir,
    });
    alRecibir?.("SIGTERM");
    await vi.waitFor(() => expect(salir).toHaveBeenCalledWith(1), PLAZO_DEL_LOG_MS);
    app = undefined;
    sinDatos();
    expect(linea("el apagado no terminó prolijo").falla).toMatchObject({ codigo: "23505" });
  });

  it.each(["uncaughtException", "unhandledRejection"] as const)(
    "REQ-PLA-003: %s: queda el resumen y el proceso sale con 1",
    async (evento) => {
      const manejadores = new Map<string, (error: unknown) => void>();
      const salir = vi.fn();
      instalarFallasDelProceso({
        proceso: { on: (nombre, manejador) => manejadores.set(nombre, manejador) },
        log: logDePrueba(),
        salir,
      });
      manejadores.get(evento)?.(await errorReal());
      sinDatos();
      expect(linea("error sin atender: la api se cierra")).toMatchObject({
        level: 60,
        origen: evento,
        falla: { codigo: "23505", restriccion: "personas_nombre_unico" },
      });
      expect(salir).toHaveBeenCalledExactlyOnceWith(1);
    },
  );
});
