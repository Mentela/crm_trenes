// Lo que queda guardado cuando falla un trabajo del despachador (T1-541; Ley 25.326, art. 4; contrato 24.3.3). El mensaje
// de un error de la base puede citar un valor, por ejemplo el nombre de una persona: va solo al log (`alFallar`), y
// pg-boss guarda la clase y el código. PostgreSQL y pg-boss reales, con los roles de producción: publica crm_app y
// despacha crm_worker.
import { once } from "node:events";
import { createRequire } from "node:module";
import { type AddressInfo, createServer, type Socket } from "node:net";
import path from "node:path";
import { inspect } from "node:util";
import { crearDb, crearPool, enTransaccion, sql, type Transaction } from "@crm/db";
import { type BaseDePrueba, crearBaseDePrueba } from "@crm/db/pruebas";
import { PgBoss } from "pg-boss";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { eventoExterno } from "./definicion.ts";
import {
  COLA_INTERNA,
  COLA_WEBHOOKS,
  crearDespachador,
  type Despachador,
  type OpcionesDeDespachador,
} from "./despachador.ts";
import { crearReceptor, desarrollo } from "./pruebas.test-utils.ts";
import { publicar } from "./publicar.ts";
import { cambiarActividad, crearSuscripcion } from "./suscripciones.ts";
import type { TablasDeEventos } from "./tablas.ts";

// Los eventos de estos tests salen por webhook: se declaran externos, como en el contrato de un módulo (T1-550).
eventoExterno({ tipo: "sucesos.suceso-registrado", version: 1, motivo: "Evento de prueba que sale por webhook" });

const VALOR = "Juana Pérez, DNI 20111222";
const PARTES = [VALOR, "Juana", "20111222"];
const SUSCRIPTOR = "regulatorio.hechos";

/** El pino del worker, que es quien escribe estos avisos: este paquete no depende de él. */
const pino: (
  opciones: object,
  destino: { write(linea: string): void },
) => { error(objeto: object, texto: string): void } = createRequire(
  new URL("../../../apps/worker/package.json", import.meta.url),
)("pino");

let base: BaseDePrueba<TablasDeEventos>;
let poolWorker: ReturnType<typeof crearPool>;
let boss: PgBoss;
let receptor: Awaited<ReturnType<typeof crearReceptor>>;
let suscripcionId: string;
let despachador: Despachador | undefined;
let avisos: unknown[] = [];

beforeAll(async () => {
  base = await crearBaseDePrueba<TablasDeEventos>();
  await base.migrar([{ esquema: "eventos", carpeta: path.resolve(import.meta.dirname, "../db/migraciones") }]);
  poolWorker = crearPool({ url: base.urlWorker, max: 5 });
  boss = new PgBoss({ connectionString: base.urlWorker, max: 4, migrate: false, schedule: false, supervise: false });
  boss.on("error", () => {});
  await boss.start();
  receptor = await crearReceptor();
  const suscripcion = await crearSuscripcion(
    base.db,
    { nombre: "Sistema externo", url: receptor.url, tipos: ["sucesos.*"] },
    { permitirHttp: true },
  );
  suscripcionId = suscripcion.id;
}, 60_000);

beforeEach(() => {
  avisos = [];
});

afterEach(async () => {
  await despachador?.detener();
  despachador = undefined;
  vi.restoreAllMocks();
  await base.pool.query("update eventos.suscripciones set url = $1", [receptor.url]);
  await base.pool.query(`drop trigger if exists romper on eventos.entregas;
    drop function if exists public.romper();
    drop schema if exists datos_de_prueba cascade;
    delete from pgboss.job;
    update pgboss.queue set dead_letter = null, expire_seconds = 900;
    truncate eventos.entregas, eventos.recepciones, eventos.outbox cascade`);
});

afterAll(async () => {
  await boss?.stop({ graceful: false, close: true });
  await receptor?.cerrar();
  await poolWorker?.end();
  await base?.cerrar();
});

type Manejar = (trx: Transaction<object>) => Promise<void>;

/** Arranca el despachador como el worker. Con `manejar` hay un suscriptor interno y nada sale por webhook. */
async function iniciar(manejar?: Manejar, opciones: Partial<OpcionesDeDespachador<TablasDeEventos>> = {}) {
  await cambiarActividad(base.db, suscripcionId, !manejar);
  despachador = crearDespachador<TablasDeEventos>({
    ...desarrollo,
    db: crearDb<TablasDeEventos>(poolWorker),
    boss,
    esperaBaseSegundos: 1,
    maxIntentos: 1,
    alFallar: (error) => avisos.push(error),
    suscriptores: manejar
      ? [{ nombre: SUSCRIPTOR, tipos: ["sucesos.*"], manejar: (_evento, trx) => manejar(trx) }]
      : [],
    ...opciones,
  });
  await despachador.iniciar({ cadaMs: 100, sondeoSegundos: 0.5 });
}

const publicarComoApp = () =>
  enTransaccion(base.dbApp, (trx) =>
    publicar(trx, { tipo: "sucesos.suceso-registrado", version: 1, datos: { sucesoId: "suc_1" } }),
  );

/** PostgreSQL rechaza un texto que no es un entero y lo cita: `invalid input syntax … "<valor>"`. */
const consultaQueCita: Manejar = async (trx) => {
  await sql`select ${VALOR}::text::integer`.execute(trx);
};
const MENSAJE = `invalid input syntax for type integer: "${VALOR}"`;

type Trabajo = {
  id: string;
  state: string;
  retry_count: number;
  retry_limit: number;
  output: { name: string; message: string } | null;
  espera: number;
};

async function trabajosDe(cola: string) {
  const { rows } = await base.pool.query<Trabajo>(
    `select id, state::text, retry_count, retry_limit, output,
            extract(epoch from start_after - now())::float as espera from pgboss.job where name = $1`,
    [cola],
  );
  return rows;
}

/** Espera a que el único trabajo de `cola` quede en `estado`. */
const trabajoEn = (cola: string, estado: string) =>
  vi.waitFor(
    async () => {
      const trabajos = await trabajosDe(cola);
      expect(trabajos.map((t) => t.state)).toEqual([estado]);
      return trabajos[0] as Trabajo;
    },
    { timeout: 30_000, interval: 50 },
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
  for (const parte of [...PARTES, ...otros])
    expect({ parte, tablas: await tablasCon(parte) }).toEqual({ parte, tablas: [] });
}

/** Lo que el log recibe de cada intento fallido: el trabajo y el error original con sus causas. */
const enElLog = () => avisos as (AggregateError & { cola: string; trabajoId: string; datos: unknown })[];

const salida = (que: string, codigo: string) => ({
  name: "IntentoFallido",
  message: `Falló ${que}: ${codigo}. En el log del worker quedó dónde falló, sin el mensaje del error`,
});

/** Al guardar el resultado de una entrega, PostgreSQL falla y cita el valor. */
const romperAlGuardar = () =>
  base.pool.query(`create function public.romper() returns trigger language plpgsql as $$
      declare n integer; begin n := '${VALOR}'::text::integer; return new; end $$;
    create trigger romper before update on eventos.entregas for each row execute function public.romper()`);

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

describe("falla un suscriptor interno", () => {
  it("REQ-PLA-003 y REQ-PLA-011: un error de la base que cita a una persona no queda en ninguna tabla; el error entero, en el log en cada intento, y se reintenta igual", async () => {
    const original = vi.fn(consultaQueCita);
    await iniciar(original, { esperaBaseSegundos: 2 });
    const evento = await publicarComoApp();

    const enEspera = await trabajoEn(COLA_INTERNA, "retry");
    expect(enEspera.output).toMatchObject(salida(SUSCRIPTOR, "DatabaseError 22P02"));
    // La política no cambia: espera la del despachador, con backoff, y un solo reintento.
    expect(enEspera.retry_limit).toBe(1);
    expect(enEspera.espera).toBeGreaterThan(0);
    expect(enEspera.espera).toBeLessThanOrEqual(4);
    const fallido = await trabajoEn(COLA_INTERNA, "failed");
    expect(fallido.retry_count).toBe(1);
    expect(fallido.output).toMatchObject(salida(SUSCRIPTOR, "DatabaseError 22P02"));
    expect(original).toHaveBeenCalledTimes(2);

    await sinRastros("invalid input syntax");
    // El evento sí está: la búsqueda recorre las tablas que importan.
    expect(await tablasCon(evento.id)).toEqual(expect.arrayContaining(["eventos.outbox", "pgboss.job"]));

    expect(enElLog()).toHaveLength(2);
    for (const aviso of enElLog()) {
      expect(aviso).toMatchObject({
        cola: COLA_INTERNA,
        trabajoId: fallido.id,
        datos: { suscriptor: SUSCRIPTOR, eventoId: evento.id },
      });
      expect(aviso.message).toContain(fallido.id);
      expect(aviso.errors).toMatchObject([{ code: "22P02", message: MENSAJE }]);
    }
  }, 60_000);

  const conCausa = new Error(`no se pudo avisar a ${VALOR}`, {
    cause: Object.assign(new Error("fila repetida"), { detail: `Key (nombre)=(${VALOR}) already exists.` }),
  });
  const agregado = new AggregateError([new Error(VALOR), VALOR], `fallaron dos: ${VALOR}`);
  const conNombre = Object.assign(new Error("x"), { name: VALOR, code: VALOR, extra: { persona: VALOR } });
  it.each<[string, unknown, string, unknown[]]>([
    ["con una causa que cita el dato", conCausa, "Error", [conCausa, conCausa.cause]],
    ["AggregateError", agregado, "AggregateError", [agregado]],
    ["con el dato en el nombre, el código y otra propiedad", conNombre, "Error", [conNombre]],
    ["que es un texto", VALOR, "string", [VALOR]],
    ["que es un objeto común", { message: VALOR, persona: VALOR }, "Object", [{ message: VALOR, persona: VALOR }]],
    ["sin valor", undefined, "undefined", [undefined]],
  ])(
    "REQ-PLA-003: un error %s no deja texto en la cola, y llega entero al log",
    async (_caso, error, codigo, errores) => {
      await iniciar(
        async () => {
          throw error;
        },
        { maxIntentos: 0 },
      );
      await publicarComoApp();

      const { output, id } = await trabajoEn(COLA_INTERNA, "failed");
      expect(output).toMatchObject(salida(SUSCRIPTOR, codigo));
      expect(Object.keys(output ?? {}).sort()).toEqual(["message", "name", "stack"]);
      await sinRastros("fila repetida");
      expect(enElLog()).toHaveLength(1);
      const [aviso] = enElLog();
      expect(aviso?.trabajoId).toBe(id);
      expect(aviso?.errors[0]).toBe(error);
      expect(aviso?.errors).toEqual(errores);
    },
    40_000,
  );

  it("REQ-PLA-003: la copia en una cola de fallidos tampoco lleva el dato", async () => {
    await iniciar(consultaQueCita, { maxIntentos: 0 });
    await boss.createQueue("prueba.fallidos");
    await boss.updateQueue(COLA_INTERNA, { deadLetter: "prueba.fallidos" });
    await publicarComoApp();

    await trabajoEn(COLA_INTERNA, "failed");
    const { rows } = await base.pool.query("select source_output from pgboss.job where name = 'prueba.fallidos'");
    expect(rows).toMatchObject([{ source_output: salida(SUSCRIPTOR, "DatabaseError 22P02") }]);
    await sinRastros();
  }, 40_000);

  it("REQ-PLA-011: si el trabajo vence, pg-boss guarda un texto fijo y el error que llega después queda en el log", async () => {
    await iniciar(
      async () => {
        await new Promise((listo) => setTimeout(listo, 2500));
        throw new Error(`corte con ${VALOR}`);
      },
      { maxIntentos: 0 },
    );
    await boss.updateQueue(COLA_INTERNA, { expireInSeconds: 1 });
    await publicarComoApp();

    const { output, id } = await trabajoEn(COLA_INTERNA, "failed");
    expect(output?.message).toBe("handler execution exceeded 1s");
    await vi.waitFor(() => expect(avisos).toHaveLength(1), 10_000);
    expect(enElLog()[0]).toMatchObject({ trabajoId: id, errors: [{ message: `corte con ${VALOR}` }] });
    await sinRastros();
  }, 40_000);

  it("REQ-PLA-003: si el log falla, su error no va a la cola y por la consola sale el resumen del original, sin el dato", async () => {
    const consola = vi.spyOn(console, "error").mockImplementation(() => {});
    await iniciar(consultaQueCita, {
      maxIntentos: 0,
      alFallar: (error) => {
        throw new Error(`no se pudo escribir ${inspect(error)}`);
      },
    });
    await publicarComoApp();

    const { output } = await trabajoEn(COLA_INTERNA, "failed");
    expect(output).toMatchObject(salida(SUSCRIPTOR, "DatabaseError 22P02"));
    await sinRastros();
    const enLaConsola = inspect(consola.mock.calls, { depth: 8 });
    expect(enLaConsola).toContain('"clase":"DatabaseError","codigo":"22P02"');
    for (const parte of [...PARTES, "invalid input syntax"]) expect(enLaConsola).not.toContain(parte);
  }, 40_000);

  it("REQ-PLA-003: sin `alFallar`, la consola lleva el trabajo y el resumen, sin el dato", async () => {
    const consola = vi.spyOn(console, "error").mockImplementation(() => {});
    await iniciar(consultaQueCita, { maxIntentos: 0, alFallar: undefined });
    await publicarComoApp();

    const { id } = await trabajoEn(COLA_INTERNA, "failed");
    expect(consola).toHaveBeenCalledTimes(1);
    const [texto, linea] = consola.mock.calls[0] as [string, string];
    expect(texto).toBe(`Despachador de eventos: Falló un intento del trabajo ${id} de la cola ${COLA_INTERNA}`);
    expect(JSON.parse(linea)).toEqual({
      cola: COLA_INTERNA,
      trabajoId: id,
      falla: { clase: "DatabaseError", codigo: "22P02", pila: expect.any(Array) },
    });
    for (const parte of PARTES) expect(texto + linea).not.toContain(parte);
  }, 40_000);

  it.each([
    [
      "falla el log",
      () => {
        throw new Error(`no se pudo escribir: ${VALOR}`);
      },
    ],
    ["no hay `alFallar`", undefined],
  ])(
    "REQ-PLA-003 y REQ-PLA-011: si %s cuando falla el barrido, la consola lleva el resumen y el despacho sigue",
    async (_caso, alFallar) => {
      const consola = vi.spyOn(console, "error").mockImplementation(() => {});
      const manejar = vi.fn(async () => {});
      await base.pool.query(`create function public.romper() returns trigger language plpgsql as $$
        begin raise exception 'no se pudo despachar a ${VALOR}'; end $$;
      create trigger romper before update on eventos.outbox for each row execute function public.romper()`);
      try {
        await iniciar(manejar, { alFallar });
        await publicarComoApp();
        await vi.waitFor(() => expect(consola).toHaveBeenCalled(), 15_000);
      } finally {
        await base.pool.query("drop trigger romper on eventos.outbox");
      }
      const [texto, linea] = consola.mock.calls[0] as [string, string];
      expect(texto).toBe("Despachador de eventos: falló el despacho de los eventos");
      expect(JSON.parse(linea)).toMatchObject({ falla: { clase: "DatabaseError", codigo: "P0001" } });
      const enLaConsola = inspect(consola.mock.calls, { depth: 8 });
      for (const parte of PARTES) expect(enLaConsola).not.toContain(parte);
      // La pasada siguiente lo despacha.
      await vi.waitFor(() => expect(manejar).toHaveBeenCalledTimes(1), 15_000);
    },
    60_000,
  );

  it("REQ-PLA-003: un error que falla al leerle la causa o el código deja un texto fijo en la cola", async () => {
    await iniciar(
      async () => {
        throw ilegible();
      },
      { maxIntentos: 0 },
    );
    await publicarComoApp();

    const { output, id } = await trabajoEn(COLA_INTERNA, "failed");
    expect(output).toMatchObject(salida(SUSCRIPTOR, "error ilegible"));
    await sinRastros("se pudo leer");
    expect(enElLog()).toMatchObject([{ trabajoId: id, errors: [{ message: "se pudo leer" }, "no se pudo leer"] }]);
  }, 40_000);

  it("REQ-PLA-003: si no se puede leer nada del error, el log recibe el trabajo y un texto fijo", async () => {
    const lanzar = () => {
      throw new Error(VALOR);
    };
    const opaco = new Proxy(new Error(VALOR), { get: lanzar, ownKeys: lanzar, getPrototypeOf: lanzar });
    await iniciar(
      async () => {
        throw opaco;
      },
      { maxIntentos: 0 },
    );
    await publicarComoApp();

    const { output, id } = await trabajoEn(COLA_INTERNA, "failed");
    expect(output).toMatchObject(salida(SUSCRIPTOR, "error ilegible"));
    await sinRastros();
    expect(enElLog()).toMatchObject([{ trabajoId: id, errors: ["error ilegible"] }]);
  }, 40_000);

  it("REQ-PLA-003: si fallan el log y la consola, tampoco llega nada a la cola", async () => {
    const consola = vi.spyOn(console, "error").mockImplementation(() => {
      throw new Error(`no se pudo escribir ${VALOR}`);
    });
    await iniciar(consultaQueCita, {
      maxIntentos: 0,
      alFallar: () => {
        throw new Error(VALOR);
      },
    });
    await publicarComoApp();

    const { output } = await trabajoEn(COLA_INTERNA, "failed");
    expect(output).toMatchObject(salida(SUSCRIPTOR, "DatabaseError 22P02"));
    await sinRastros();
    expect(consola).toHaveBeenCalled();
  }, 40_000);
});

describe("falla la entrega de un webhook", () => {
  it("REQ-PLA-003: si el receptor devuelve en crudo lo que recibe, el log lleva el código y no esos bytes", async () => {
    const abiertos = new Set<Socket>();
    let recibido = "";
    const eco = createServer((conexion) => {
      abiertos.add(conexion);
      conexion.on("error", () => {});
      conexion.on("data", (parte) => {
        recibido += parte;
        conexion.write(parte);
      });
    }).listen(0, "127.0.0.1");
    await once(eco, "listening");
    try {
      const { port } = eco.address() as AddressInfo;
      await base.pool.query("update eventos.suscripciones set url = $1", [
        `http://usuario:clave@127.0.0.1:${port}/webhooks?token=secreto`,
      ]);
      const lineas: string[] = [];
      const log = pino({}, { write: (linea) => void lineas.push(linea) });
      await iniciar(undefined, {
        maxIntentos: 1,
        alFallar: (error) => {
          avisos.push(error);
          log.error({ err: error }, "aviso");
        },
      });
      await publicarComoApp();

      await trabajoEn(COLA_WEBHOOKS, "completed");
      // El receptor recibió, y devolvió, lo que no puede estar en el log.
      for (const parte of [/token=secreto/, /authorization: Basic/i, /x-crm-firma/i, /suc_1/]) {
        expect(recibido).toMatch(parte);
      }
      expect(enElLog()).toHaveLength(1);
      expect(enElLog()[0]?.errors).toMatchObject([
        {
          code: expect.stringMatching(/^HPE_/),
          message: expect.stringContaining("Parse Error"),
          reason: expect.any(String),
        },
      ]);
      expect(enElLog()[0]?.errors[0]).not.toHaveProperty("rawPacket");
      expect(lineas).toHaveLength(1);
      expect(JSON.parse(lineas[0] as string).err.aggregateErrors[0].code).toMatch(/^HPE_/);
      // Ni con su nombre ni como lista de números.
      expect(lineas[0]).not.toMatch(/rawPacket|"Buffer"|\d+,\d+,\d+|token|secreto/);
    } finally {
      for (const conexion of abiertos) conexion.destroy();
      eco.close();
    }
  }, 40_000);

  it("REQ-PLA-003: un error de red que falla al leerlo deja un texto fijo en la cola, y la entrega sigue su curso", async () => {
    await base.pool.query("update eventos.suscripciones set url = 'http://receptor.prueba/webhooks'");
    await iniciar(undefined, {
      maxIntentos: 2,
      resolver: async () => {
        throw ilegible();
      },
    });
    await publicarComoApp();

    const { output } = await trabajoEn(COLA_WEBHOOKS, "retry");
    expect(output).toMatchObject({
      name: "ErrorDeEntrega",
      message: expect.stringMatching(/^Entrega ent_\S+: error ilegible$/),
    });
    await trabajoEn(COLA_WEBHOOKS, "completed");
    expect(
      await base.db.selectFrom("eventos.entregas").select(["estado", "intentos", "ultimo_error"]).execute(),
    ).toEqual([{ estado: "fallida", intentos: 2, ultimo_error: "Error de red" }]);
    await sinRastros("se pudo leer");
    expect(enElLog()).toHaveLength(2);
  }, 60_000);

  it("REQ-PLA-003 y REQ-PLA-011: una falla de la base al guardar el resultado no deja el dato en ninguna tabla; el error entero, en el log en cada intento, y se reintenta igual", async () => {
    await romperAlGuardar();
    await iniciar();
    const evento = await publicarComoApp();

    const { id: entregaId } = await vi.waitFor(
      () => base.db.selectFrom("eventos.entregas").select("id").executeTakeFirstOrThrow(),
      15_000,
    );
    const esperada = salida(`la entrega ${entregaId}`, "DatabaseError 22P02");
    expect((await trabajoEn(COLA_WEBHOOKS, "retry")).output).toMatchObject(esperada);
    const fallido = await trabajoEn(COLA_WEBHOOKS, "failed");
    expect(fallido).toMatchObject({ retry_count: 1, retry_limit: 1, output: esperada });

    await sinRastros("invalid input syntax");
    expect(await tablasCon(evento.id)).toContain("eventos.entregas");
    // La entrega queda como antes de esta tarea: nada pudo guardarse.
    expect(await base.db.selectFrom("eventos.entregas").select(["estado", "intentos"]).execute()).toEqual([
      { estado: "pendiente", intentos: 0 },
    ]);
    expect(enElLog()).toHaveLength(2);
    for (const aviso of enElLog()) {
      expect(aviso).toMatchObject({ cola: COLA_WEBHOOKS, trabajoId: fallido.id, datos: { entregaId } });
      expect(aviso.errors).toMatchObject([{ code: "22P02", message: MENSAJE }]);
    }
  }, 60_000);

  it("REQ-PLA-011: si la base no deja leer la marca, la cola lleva el código y el log el error original", async () => {
    // Una vista que falla al leerse y cita el valor: la base contesta con un error que no es de permisos ni de forma.
    await base.pool.query(`create schema datos_de_prueba;
      create view datos_de_prueba.marca as select ('${VALOR}'::text || random()::text)::integer::text as entorno;
      grant usage on schema datos_de_prueba to crm_app;
      grant select on datos_de_prueba.marca to crm_app`);
    await iniciar(undefined, { maxIntentos: 2 });
    await publicarComoApp();

    const { output, id } = await trabajoEn(COLA_WEBHOOKS, "retry");
    expect(output).toMatchObject({
      name: "ErrorDeEntrega",
      message: expect.stringMatching(/^Entrega ent_\S+: DatabaseError 22P02$/),
    });
    // El segundo intento agota la entrega y el trabajo termina, como siempre.
    await trabajoEn(COLA_WEBHOOKS, "completed");
    expect(await base.db.selectFrom("eventos.entregas").select(["estado", "intentos"]).execute()).toEqual([
      { estado: "fallida", intentos: 2 },
    ]);
    await sinRastros("invalid input syntax");
    expect(enElLog()).toHaveLength(2);
    for (const aviso of enElLog()) {
      expect(aviso).toMatchObject({ cola: COLA_WEBHOOKS, trabajoId: id });
      expect(aviso.errors).toMatchObject([
        { name: "MarcaSinRespuesta" },
        { code: "22P02", message: expect.stringContaining(VALOR) },
      ]);
    }
  }, 60_000);

  it("REQ-PLA-011: si la red falla y después la base, los dos errores quedan en el log", async () => {
    await romperAlGuardar();
    // Con un nombre y no una IP, para que la entrega pase por `resolver`.
    await base.pool.query("update eventos.suscripciones set url = 'http://receptor.prueba/webhooks'");
    await iniciar(undefined, {
      maxIntentos: 0,
      resolver: async () => {
        throw Object.assign(new Error(`no resuelve ${VALOR}`), { code: "ENOTFOUND" });
      },
    });
    await publicarComoApp();

    await trabajoEn(COLA_WEBHOOKS, "failed");
    await sinRastros();
    expect(enElLog().map((a) => a.errors.map((e: Error) => e.message))).toEqual([[`no resuelve ${VALOR}`], [MENSAJE]]);
  }, 40_000);
});
