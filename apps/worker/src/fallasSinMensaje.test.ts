// Lo que queda guardado cuando falla algo del worker que no es un evento (T1-540; Ley 25.326, art. 4; contrato 24.3.3):
// una tarea programada, un trabajo a demanda y el mantenimiento. El mensaje de un error puede citar el dato de una
// persona: va solo al log, y pg-boss guarda la clase y el código. PostgreSQL y pg-boss reales, con el worker en modo
// producción como `crm_worker`.
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import http from "node:http";
import { type AddressInfo, createServer, type Server, type Socket } from "node:net";
import { inspect } from "node:util";
import {
  configuracionDeExportacionesDesdeEntorno,
  configuracionDesdeEntorno,
  crearAlmacenDeExportaciones,
} from "@crm/archivos";
import { enTransaccion, type Kysely, sql } from "@crm/db";
import { type BaseDePrueba, crearBaseDePrueba } from "@crm/db/pruebas";
import { publicar, type Suscriptor, type TablasDeEventos } from "@crm/eventos";
import { PgBoss } from "pg-boss";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { crearTrabajoDeExportacionCompleta } from "./exportacion/exportacionCompleta.ts";
import { type LineaDeLog, logDePrueba, pedidoAprobado } from "./exportacion/pruebas.test-utils.ts";
import type { Log } from "./log.ts";
import { marcarBase } from "./pruebas.test-utils.ts";
import type { TareaProgramada } from "./tareas.ts";
import type { TrabajoADemanda } from "./trabajos.ts";
import { crearWorker, RAIZ_DEL_MONOREPO, type Worker } from "./worker.ts";

const VALOR = "Juana Pérez, DNI 20111222";
const MENSAJE = `invalid input syntax for type integer: "${VALOR}"`;
const TAREA = "regulatorio.recordatorio";
const TRABAJO = "regulatorio.aviso";
const EN_EL_LOG = "El mensaje del error quedó en el log del worker";

let base: BaseDePrueba;
const workers: Worker[] = [];

beforeAll(async () => {
  base = await crearBaseDePrueba();
  await base.migrar(RAIZ_DEL_MONOREPO);
  await marcarBase(base);
}, 120_000);

afterEach(async () => {
  for (const worker of workers.splice(0)) await worker.detener();
  vi.restoreAllMocks();
  await base.pool.query("delete from pgboss.job");
});

afterAll(() => base?.cerrar());

type Partes = { tareas?: TareaProgramada[]; trabajos?: TrabajoADemanda[]; suscriptores?: Suscriptor[]; log?: Log };

async function iniciar({ log, ...partes }: Partes) {
  const dePrueba = logDePrueba();
  const worker = crearWorker({
    configuracion: {
      produccion: true,
      databaseUrl: base.urlWorker,
      despachoCadaMs: 100,
      sondeoSegundos: 0.5,
      cronSegundos: 1,
      apagadoMaxMs: 10_000,
      nivelDeLog: "silent",
    },
    ...partes,
    log: log ?? dePrueba.log,
  });
  workers.push(worker);
  await worker.iniciar();
  return { worker, lineas: dePrueba.lineas };
}

/** PostgreSQL rechaza un texto que no es un entero y lo cita en su mensaje. */
const consultaQueCita = async ({ db }: { db: Kysely<object> }) => {
  await sql`select ${VALOR}::text::integer`.execute(db);
};

const tareaCon = (manejar: TareaProgramada["manejar"], reintentos = 0): TareaProgramada => ({
  nombre: TAREA,
  cron: "0 3 1 1 *",
  reintentos,
  manejar,
});

const trabajoCon = (cambios: Partial<TrabajoADemanda>): TrabajoADemanda => ({
  nombre: TRABAJO,
  validar: (payload) => payload,
  cola: { politica: "standard", vencimientoSegundos: 60, reintentos: 0, esperaSegundos: 0 },
  manejar: async () => {},
  ...cambios,
});

type Fila = { id: string; state: string; retry_count: number; output: Record<string, string> | null };

/** Espera a que el único trabajo de `cola` quede en `estado`. */
const trabajoEn = (cola: string, estado: string) =>
  vi.waitFor(
    async () => {
      const { rows } = await base.pool.query<Fila>(
        "select id, state::text, retry_count, output from pgboss.job where name = $1",
        [cola],
      );
      expect(rows.map((r) => r.state)).toEqual([estado]);
      return rows[0] as Fila;
    },
    { timeout: 30_000, interval: 100 },
  );

/** Las tablas de toda la base, con las de pg-boss, que tienen `valor` en alguna fila. */
async function tablasCon(valor: string): Promise<string[]> {
  const { rows } = await base.pool.query<{ tabla: string }>(
    `select format('%I.%I', schemaname, tablename) as tabla from pg_tables
      where schemaname not in ('pg_catalog', 'information_schema') order by 1`,
  );
  const con: string[] = [];
  for (const { tabla } of rows) {
    const { rowCount } = await base.pool.query(
      `select 1 from ${tabla} t where position($1 in to_jsonb(t)::text) > 0 limit 1`,
      [valor],
    );
    if (rowCount) con.push(tabla);
  }
  return con;
}

async function sinRastros(...otros: string[]) {
  for (const parte of [VALOR, "Juana", "20111222", ...otros]) {
    expect({ parte, tablas: await tablasCon(parte) }).toEqual({ parte, tablas: [] });
  }
}

/** Lo único que puede quedar en la cola: un error propio, sin ninguna propiedad del original. */
function soloElCodigo({ output }: Fila, que: string, codigo: string) {
  expect(output?.message).toBe(`falló ${que}: ${codigo}. ${EN_EL_LOG}`);
  expect(Object.keys(output ?? {}).sort()).toEqual(["message", "name", "stack"]);
}

type LineaDeError = LineaDeLog & { err: Record<string, unknown>; causas?: Record<string, unknown>[] };
const errores = (lineas: readonly LineaDeLog[]) => lineas.filter((l) => l.level === 50) as LineaDeError[];

/** Un log cuyo `error` falla y cita lo que tenía que escribir. */
function logCaido(): Log {
  const { log } = logDePrueba();
  return Object.assign(Object.create(log), {
    error: () => {
      throw new Error(`no se pudo escribir ${VALOR}`);
    },
  });
}

/** Un error que falla, citando el dato, cuando se le lee la causa o el código. */
function ilegible() {
  const lanzar = () => {
    throw new Error(VALOR);
  };
  return Object.defineProperties(new Error("se pudo leer"), {
    cause: { get: lanzar },
    code: { get: lanzar, enumerable: true },
  });
}

describe("falla una tarea programada", () => {
  it("REQ-PLA-003 y REQ-PLA-011: un error de la base que cita a una persona no queda en ninguna tabla y sí en el log, en cada intento", async () => {
    const manejar = vi.fn(consultaQueCita);
    const { worker, lineas } = await iniciar({ tareas: [tareaCon(manejar, 1)] });
    const id = await worker.ejecutarAhora(TAREA);

    const fila = await trabajoEn(TAREA, "failed");

    soloElCodigo(fila, TAREA, "DatabaseError 22P02");
    expect(fila.retry_count).toBe(1);
    expect(manejar).toHaveBeenCalledTimes(2);
    await sinRastros("invalid input syntax");
    // La tarea sí está: la búsqueda recorre las tablas de pg-boss.
    expect(await tablasCon(TAREA)).toContain("pgboss.job");

    expect(errores(lineas)).toHaveLength(2);
    for (const linea of errores(lineas)) {
      expect(linea).toMatchObject({ tarea: TAREA, trabajoId: id, err: { message: MENSAJE, code: "22P02" } });
      expect(linea.msg).toContain(TAREA);
    }
  }, 60_000);

  it("REQ-PLA-003: las causas van al log con su detalle, y a la cola no va ninguna", async () => {
    const causa = Object.assign(new Error("fila repetida"), { detail: `Key (nombre)=(${VALOR}) already exists.` });
    const { worker, lineas } = await iniciar({
      tareas: [
        tareaCon(async () => {
          throw new Error(`no se pudo avisar a ${VALOR}`, { cause: causa });
        }),
      ],
    });
    await worker.ejecutarAhora(TAREA);

    soloElCodigo(await trabajoEn(TAREA, "failed"), TAREA, "Error");
    await sinRastros("fila repetida");
    expect(errores(lineas)).toHaveLength(1);
    expect(errores(lineas)[0]?.causas).toMatchObject([{ message: "fila repetida", detail: causa.detail }]);
  }, 40_000);

  it.each([
    ["que falla al leerlo", ilegible, "error ilegible"],
    ["lanzado de forma síncrona", () => new RangeError(VALOR), "RangeError"],
    ["que es un texto", () => VALOR, "string"],
  ])(
    "REQ-PLA-003: un error %s tampoco llega a la cola",
    async (_caso, crear, codigo) => {
      const { worker, lineas } = await iniciar({
        tareas: [
          tareaCon(() => {
            throw crear();
          }),
        ],
      });
      await worker.ejecutarAhora(TAREA);

      soloElCodigo(await trabajoEn(TAREA, "failed"), TAREA, codigo);
      await sinRastros("se pudo leer");
      expect(errores(lineas)).toHaveLength(1);
    },
    40_000,
  );

  it("REQ-PLA-003: con el log caído, el error sale por la consola y a la cola va el código del original", async () => {
    const consola = vi.spyOn(console, "error").mockImplementation(() => {});
    const { worker } = await iniciar({ tareas: [tareaCon(consultaQueCita)], log: logCaido() });
    await worker.ejecutarAhora(TAREA);

    soloElCodigo(await trabajoEn(TAREA, "failed"), TAREA, "DatabaseError 22P02");
    await sinRastros();
    expect(inspect(consola.mock.calls, { depth: 8 })).toContain(MENSAJE);
  }, 40_000);
});

describe("falla un trabajo a demanda", () => {
  it("REQ-PLA-003: un `manejar` que lanza de forma síncrona deja solo el código, y el error en el log", async () => {
    const { worker, lineas } = await iniciar({
      trabajos: [
        trabajoCon({
          manejar() {
            throw new RangeError(VALOR);
          },
        }),
      ],
    });
    const id = await worker.encolar(TRABAJO, {});

    soloElCodigo(await trabajoEn(TRABAJO, "failed"), TRABAJO, "RangeError");
    await sinRastros();
    expect(errores(lineas)).toMatchObject([
      { msg: "falló un intento del trabajo", trabajo: TRABAJO, trabajoId: id, err: { message: VALOR } },
    ]);
  }, 40_000);

  it("REQ-PLA-003: un error que falla al leerlo deja un texto fijo en la cola", async () => {
    const { worker, lineas } = await iniciar({ trabajos: [trabajoCon({ manejar: () => Promise.reject(ilegible()) })] });
    await worker.encolar(TRABAJO, {});

    soloElCodigo(await trabajoEn(TRABAJO, "failed"), TRABAJO, "error ilegible");
    await sinRastros("se pudo leer");
    expect(errores(lineas)).toMatchObject([{ err: { message: "se pudo leer" } }]);
  }, 40_000);

  it("REQ-PLA-003: con el log caído, su error no llega a la cola y el original sale por la consola", async () => {
    const consola = vi.spyOn(console, "error").mockImplementation(() => {});
    const { worker } = await iniciar({
      trabajos: [trabajoCon({ manejar: (_, c) => consultaQueCita(c) })],
      log: logCaido(),
    });
    await worker.encolar(TRABAJO, {});

    soloElCodigo(await trabajoEn(TRABAJO, "failed"), TRABAJO, "DatabaseError 22P02");
    await sinRastros();
    expect(inspect(consola.mock.calls, { depth: 8 })).toContain(MENSAJE);
  }, 40_000);

  const invalido = () =>
    trabajoCon({
      validar: vi
        .fn((payload: unknown) => payload)
        .mockImplementationOnce((payload) => payload)
        .mockImplementation(() => {
          throw new Error("payload inválido");
        }),
    });

  it("REQ-PLA-003: si no se puede cancelar un trabajo con el payload inválido, el error de la base no llega a la cola", async () => {
    vi.spyOn(PgBoss.prototype, "cancel").mockRejectedValue(new Error(`la base falló con ${VALOR}`));
    const { worker, lineas } = await iniciar({ trabajos: [invalido()] });
    await worker.encolar(TRABAJO, {});

    soloElCodigo(await trabajoEn(TRABAJO, "failed"), TRABAJO, "Error");
    await sinRastros();
    expect(errores(lineas)).toMatchObject([
      { msg: "payload inválido: trabajo rechazado", err: { message: "payload inválido" } },
      { msg: "falló un intento del trabajo", err: { message: `la base falló con ${VALOR}` } },
    ]);
  }, 40_000);

  it("REQ-PLA-003: con el log caído, un payload inválido se cancela igual y no deja nada en la cola", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const { worker } = await iniciar({ trabajos: [invalido()], log: logCaido() });
    await worker.encolar(TRABAJO, {});

    expect((await trabajoEn(TRABAJO, "cancelled")).output).toBeNull();
    await sinRastros();
  }, 40_000);

  it("REQ-PLA-003: los datos del trabajo no van al log ni a la consola, por si traen un texto escrito a mano", async () => {
    const consola = vi.spyOn(console, "error").mockImplementation(() => {});
    const datos = { motivo: "Lo pidió Juana", correo: "juana@ejemplo.ar", url: "https://ana:clave@ejemplo.ar" };
    const manejar = async () => {
      throw new Error("sin conexión");
    };
    const { worker, lineas } = await iniciar({ trabajos: [trabajoCon({ manejar })] });
    const id = await worker.encolar(TRABAJO, datos);
    await trabajoEn(TRABAJO, "failed");

    expect(errores(lineas)).toMatchObject([{ trabajo: TRABAJO, trabajoId: id }]);
    for (const dato of Object.values(datos)) expect(JSON.stringify(lineas)).not.toContain(dato);

    await workers.pop()?.detener();
    await base.pool.query("delete from pgboss.job");
    const otro = await iniciar({ trabajos: [trabajoCon({ manejar })], log: logCaido() });
    await otro.worker.encolar(TRABAJO, datos);
    await trabajoEn(TRABAJO, "failed");
    expect(consola).toHaveBeenCalled();
    for (const dato of Object.values(datos)) expect(inspect(consola.mock.calls, { depth: 8 })).not.toContain(dato);
  }, 60_000);
});

describe("falla el mantenimiento de un proceso", () => {
  const COLA = `${TRABAJO}.limpiar`;
  const conMantenimiento = (correr: () => Promise<void>) =>
    trabajoCon({ enCadaProceso: { proposito: "limpiar", cadaMs: 60_000, correr } });

  it("REQ-PLA-003: el trabajo failed guarda solo el código, y el error queda una vez en el log", async () => {
    const { lineas } = await iniciar({
      trabajos: [conMantenimiento(() => Promise.reject(Object.assign(new Error(VALOR), { code: "EACCES" })))],
    });

    const { output } = await trabajoEn(COLA, "failed");
    expect(output).toEqual({ message: `falló ${COLA}: Error EACCES. ${EN_EL_LOG}` });
    await sinRastros();
    expect(errores(lineas)).toMatchObject([
      { msg: "falló el mantenimiento de este proceso", mantenimiento: COLA, err: { message: VALOR } },
    ]);
  }, 40_000);

  it("REQ-PLA-003: con el log caído, el worker arranca igual y a la cola va solo el código", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    await iniciar({ trabajos: [conMantenimiento(() => Promise.reject(new Error(VALOR)))], log: logCaido() });

    expect((await trabajoEn(COLA, "failed")).output).toEqual({ message: `falló ${COLA}: Error. ${EN_EL_LOG}` });
    await sinRastros();
  }, 40_000);
});

describe("falla el despachador de eventos", () => {
  const publicarComoApp = () =>
    enTransaccion(base.dbApp as unknown as Kysely<TablasDeEventos>, (trx) =>
      publicar(trx, { tipo: "sucesos.suceso-registrado", version: 1, datos: { sucesoId: "suc_1" } }),
    );

  it("REQ-PLA-003: el texto del log dice qué trabajo falló y de qué cola, y no que falló el despacho", async () => {
    const { lineas } = await iniciar({
      suscriptores: [
        { nombre: "regulatorio.hechos", tipos: ["sucesos.*"], manejar: (_, trx) => consultaQueCita({ db: trx }) },
      ],
    });
    await publicarComoApp();

    await vi.waitFor(() => expect(errores(lineas)).toHaveLength(1), { timeout: 15_000, interval: 100 });
    const { rows } = await base.pool.query<{ id: string }>("select id from pgboss.job where name = 'eventos-internos'");
    const [linea] = errores(lineas);
    expect(linea?.msg).toBe(`Falló un intento del trabajo ${rows[0]?.id} de la cola eventos-internos`);
    expect(linea?.err.aggregateErrors).toMatchObject([{ message: MENSAJE }]);
  }, 40_000);

  it("REQ-PLA-003: si el almacén le falla a un suscriptor, el log no lleva la clave del objeto ni la de acceso", async () => {
    const objeto = "sucesos/suc_1/ev_540.pdf";
    const acceso = "IDDEACCESODELSUSCRIPTOR";
    const { lineas } = await iniciar({
      suscriptores: [
        {
          nombre: "regulatorio.hechos",
          tipos: ["sucesos.*"],
          manejar: async () => {
            throw Object.assign(new Error(`${acceso} no puede leer ${objeto}`), {
              name: "SignatureDoesNotMatch",
              $fault: "client",
              $metadata: { httpStatusCode: 403 },
              Key: objeto,
              AWSAccessKeyId: acceso,
            });
          },
        },
      ],
    });
    await publicarComoApp();

    await vi.waitFor(() => expect(errores(lineas)).toHaveLength(1), { timeout: 15_000, interval: 100 });
    const escrito = JSON.stringify(errores(lineas));
    expect(escrito).toContain("El almacén contestó SignatureDoesNotMatch (HTTP 403)");
    expect(escrito).not.toContain(objeto);
    expect(escrito).not.toContain(acceso);
    await sinRastros(objeto, acceso);
  }, 40_000);

  it("REQ-PLA-003: un error del barrido dice que falló el despacho", async () => {
    const { lineas } = await iniciar({});
    await base.pool.query("revoke select on eventos.outbox from crm_worker");
    try {
      await vi.waitFor(
        () =>
          expect(errores(lineas)).toContainEqual(expect.objectContaining({ msg: "falló el despacho de los eventos" })),
        { timeout: 15_000, interval: 100 },
      );
    } finally {
      await base.pool.query("grant select on eventos.outbox to crm_worker");
    }
  }, 40_000);
});

describe("el almacén devuelve lo que recibe", () => {
  const CLAVE_DE_ACCESO = "IDDEACCESO540";
  let servidor: Server | undefined;
  const conexiones = new Set<Socket>();

  afterEach(async () => {
    for (const conexion of conexiones) conexion.destroy();
    conexiones.clear();
    servidor?.close();
  });

  const escapado = (texto: string) => texto.replaceAll("&", "&amp;").replaceAll("<", "&lt;");
  const recibidoEn = (pedido: http.IncomingMessage) =>
    `${pedido.method} ${pedido.url} ${pedido.headers.authorization ?? ""}`;
  const casos: [string, string, (anotar: (texto: string) => void) => Server][] = [
    [
      "en crudo, sin ser HTTP",
      "Error",
      (anotar) =>
        createServer((conexion) => {
          conexion.on("error", () => {});
          conexion.on("data", (parte) => {
            anotar(String(parte));
            conexion.write(parte);
          });
        }),
    ],
    [
      "como texto, con un 400",
      "Error HTTP 400",
      (anotar) =>
        http.createServer((pedido, respuesta) => {
          anotar(recibidoEn(pedido));
          pedido.resume();
          respuesta.writeHead(400, { "content-type": "text/plain" }).end(recibidoEn(pedido));
        }),
    ],
    [
      // Lo que contesta S3 de verdad cuando la firma no coincide: cita la clave, la credencial y lo firmado.
      "en un error de S3 bien formado",
      "S3ServiceException HTTP 403",
      (anotar) =>
        http.createServer((pedido, respuesta) => {
          anotar(recibidoEn(pedido));
          pedido.resume();
          const eco = escapado(recibidoEn(pedido));
          respuesta
            .writeHead(403, { "content-type": "application/xml" })
            .end(
              `<?xml version="1.0" encoding="UTF-8"?><Error><Code>SignatureDoesNotMatch</Code><Message>${eco}</Message>` +
                `<AWSAccessKeyId>${CLAVE_DE_ACCESO}</AWSAccessKeyId><Key>${eco}</Key><StringToSign>${eco}</StringToSign></Error>`,
            );
        }),
    ],
  ];

  it.each(casos)(
    "REQ-PLA-003 y REQ-PLA-011: %s, y ni la clave del objeto ni el identificador de la clave de acceso llegan al log ni a la cola",
    async (_caso, codigo, crear) => {
      let recibido = "";
      servidor = crear((texto) => {
        recibido += texto;
      });
      servidor.on("connection", (conexion: Socket) => conexiones.add(conexion));
      servidor.listen(0, "127.0.0.1");
      await once(servidor, "listening");
      const secreto = randomUUID();
      const almacen = crearAlmacenDeExportaciones(
        configuracionDesdeEntorno({
          ARCHIVOS_S3_ENDPOINT: `http://127.0.0.1:${(servidor.address() as AddressInfo).port}`,
          ARCHIVOS_S3_ACCESS_KEY_ID: CLAVE_DE_ACCESO,
          ARCHIVOS_S3_SECRET_ACCESS_KEY: secreto,
          ARCHIVOS_S3_BUCKET: "crm-t1-540",
          ARCHIVOS_RETENCION_DIAS: "1",
        }),
        configuracionDeExportacionesDesdeEntorno({ ARCHIVOS_EXPORTACIONES_VENCIMIENTO_DIAS: "7" }),
      );
      const trabajo = crearTrabajoDeExportacionCompleta({
        databaseUrlExportacion: base.urlExportacion,
        almacen,
        vencimientoDias: 7,
        esquemas: async () => ["auditoria"],
        cola: { reintentos: 0 },
      });
      const { lineas } = await iniciar({ trabajos: [trabajo as TrabajoADemanda] });
      const pedidoId = await pedidoAprobado(base, { publicarEvento: true });

      const fila = await trabajoEn("exportacion.completa", "failed");

      // El servidor recibió, y devolvió, lo que no puede estar en el log.
      const clave = `exportaciones/pedidos/${pedidoId}/intento-1.tar`;
      expect(recibido).toContain(clave);
      expect(recibido).toContain(CLAVE_DE_ACCESO);
      soloElCodigo(fila, "exportacion.completa", codigo);
      const falla = errores(lineas).filter((l) => l.msg === "falló un intento del trabajo");
      expect(falla).toHaveLength(1);
      expect(falla[0]?.err.$metadata).toBeDefined();
      for (const parte of [clave, CLAVE_DE_ACCESO, secreto]) {
        expect(JSON.stringify(lineas)).not.toContain(parte);
        expect(await tablasCon(parte)).toEqual([]);
      }
      // Tampoco como lista de números.
      expect(JSON.stringify(lineas)).not.toMatch(/rawPacket|"Buffer"|\d+,\d+,\d+/);
    },
    60_000,
  );
});
