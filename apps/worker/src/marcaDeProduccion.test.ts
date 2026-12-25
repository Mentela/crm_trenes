// La marca de la base al arrancar el worker (T1-386), con las mismas reglas que la API (T1-385 y T1-403; su tabla de
// casos está en apps/api/src/arranque.test.ts). Contra bases efímeras reales, como crm_worker y con pg-boss real. Cada
// rechazo comprueba que no corrió nada: el worker lleva un suscriptor, una tarea y un trabajo, y hay un evento esperando.
import { connect as conectar, createServer, type Socket } from "node:net";
import { crearPool, enTransaccion, type Kysely } from "@crm/db";
import { type BaseDePrueba, crearBaseDePrueba } from "@crm/db/pruebas";
import { publicar, type TablasDeEventos } from "@crm/eventos";
import pino from "pino";
import { afterEach, describe, expect, it, vi } from "vitest";
import { MarcaNoAdmitida } from "./marcaDeProduccion.ts";
import { marcarBase } from "./pruebas.test-utils.ts";
import type { TrabajoADemanda } from "./trabajos.ts";
import { crearWorker, RAIZ_DEL_MONOREPO, type Worker } from "./worker.ts";

let base: BaseDePrueba | undefined;
let worker: Worker | undefined;
const alCerrar: (() => Promise<unknown>)[] = [];

afterEach(async () => {
  await worker?.detener();
  worker = undefined;
  for (const cerrar of alCerrar.splice(0)) await cerrar();
  await base?.cerrar();
  base = undefined;
});

async function nuevaBase({ migrada = false } = {}) {
  const nueva = await crearBaseDePrueba();
  base = nueva;
  if (migrada) await nueva.migrar(RAIZ_DEL_MONOREPO);
  return nueva;
}

/** Un worker con algo de cada clase para correr; `corridas` anota lo que corrió. */
function armar(databaseUrl: string, opciones: { produccion: boolean; databaseUrlMigracion?: string }) {
  const corridas: string[] = [];
  worker = crearWorker({
    configuracion: {
      databaseUrl,
      ...opciones,
      despachoCadaMs: 50,
      sondeoSegundos: 0.5,
      cronSegundos: 1,
      apagadoMaxMs: 10_000,
      nivelDeLog: "silent",
    },
    suscriptores: [
      {
        nombre: "regulatorio.hechos-relevantes",
        tipos: ["sucesos.*"],
        async manejar() {
          corridas.push("suscriptor");
        },
      },
    ],
    tareas: [
      {
        nombre: "plazos.recordatorios",
        cron: "* * * * * *",
        async manejar() {
          corridas.push("tarea");
        },
      },
    ],
    trabajos: [
      {
        nombre: "regulatorio.aviso-de-suceso",
        validar: (payload: unknown) => payload,
        cola: { politica: "standard", vencimientoSegundos: 60, reintentos: 0, esperaSegundos: 0 },
        encoladoPor: { suscriptor: "regulatorio.encola-aviso", tipo: "sucesos.suceso-registrado", version: 1 },
        async manejar() {
          corridas.push("trabajo");
        },
      } as TrabajoADemanda,
    ],
    log: pino({ level: "silent" }),
  });
  return { worker, corridas };
}

const publicarSuceso = (enBase: BaseDePrueba) =>
  enTransaccion(enBase.db as unknown as Kysely<TablasDeEventos>, (trx) =>
    publicar(trx, { tipo: "sucesos.suceso-registrado", version: 1, datos: { sucesoId: "s1" } }),
  );

/** Lo que el worker deja en la base cuando arranca: colas, cron, trabajos y eventos despachados. */
async function rastros(enBase: BaseDePrueba) {
  const { rows } = await enBase.pool.query(`
    select (select array_agg(name order by name) from pgboss.queue) as colas,
           (select count(*)::int from pgboss.schedule) as cron,
           (select count(*)::int from pgboss.job) as trabajos,
           (select count(*)::int from eventos.outbox where despachado_en is null) as sin_despachar`);
  return rows[0];
}

const conexionesDelWorker = async (enBase: BaseDePrueba) =>
  (
    await enBase.pool.query(
      `select pid from pg_stat_activity where datname = current_database() and usename = 'crm_worker'
         and backend_type = 'client backend'`,
    )
  ).rows.length;

async function rechazo(iniciado: Promise<void>): Promise<MarcaNoAdmitida> {
  const error = await iniciado.then(
    () => undefined,
    (e: unknown) => e,
  );
  expect(error).toBeInstanceOf(MarcaNoAdmitida);
  return error as MarcaNoAdmitida;
}

/** Arranca como crm_worker en producción sobre una base al día: rechaza, no corre nada y no deja conexiones. */
async function rechazaEnProduccion(enBase: BaseDePrueba, databaseUrl = enBase.urlWorker) {
  await publicarSuceso(enBase);
  const antes = await rastros(enBase);
  expect(antes).toMatchObject({ cron: 0, trabajos: 0, sin_despachar: 1 });
  const { worker: nuevo, corridas } = armar(databaseUrl, { produccion: true });
  const error = await rechazo(nuevo.iniciar());
  // Sin conexiones no puede correr nada después.
  await expect.poll(() => conexionesDelWorker(enBase)).toBe(0);
  expect(corridas).toEqual([]);
  expect(await rastros(enBase)).toEqual(antes);
  expect(error.message).toContain("El worker no arranca");
  return error;
}

const REVOCAR = [
  ["USAGE del esquema", "revoke usage on schema datos_de_prueba from crm_app"],
  ["SELECT de la tabla", "revoke select on table datos_de_prueba.marca from crm_app"],
] as const;

describe("worker y la marca de producción, en producción", () => {
  it("REQ-PLA-003: sin la marca no arranca, no corre nada y dice qué crear y qué permisos dar", async () => {
    const { motivo, message } = await rechazaEnProduccion(await nuevaBase({ migrada: true }));
    expect(motivo).toBe("ausente");
    expect(message).toContain("la base no tiene la marca datos_de_prueba.marca");
    expect(message).toContain("podría tener datos de prueba");
    expect(message).toContain("apps/api/README.md");
  });

  it("REQ-PLA-003: sin migrar y sin la marca, pide la marca antes que la migración", async () => {
    const enBase = await nuevaBase();
    const { message } = await rechazo(armar(enBase.urlWorker, { produccion: true }).worker.iniciar());
    expect(message).toContain("la base no tiene la marca datos_de_prueba.marca");
    expect(message).not.toContain("db:migrar");
  });

  it("REQ-PLA-003: con la marca entorno=pruebas no arranca ni corre nada", async () => {
    const enBase = await nuevaBase({ migrada: true });
    await marcarBase(enBase, "pruebas");
    const { motivo, message } = await rechazaEnProduccion(enBase);
    expect(motivo).toBe("otro-entorno");
    expect(message).toContain("la base está marcada como entorno=pruebas");
    expect(message).toContain("usá otra base");
  });

  it("REQ-PLA-003: con la marca vacía no arranca ni corre nada", async () => {
    const enBase = await nuevaBase({ migrada: true });
    await marcarBase(enBase);
    await enBase.pool.query("delete from datos_de_prueba.marca");
    const { motivo, message } = await rechazaEnProduccion(enBase);
    expect(motivo).toBe("vacia");
    expect(message).toContain("la marca datos_de_prueba.marca está vacía");
  });

  it("REQ-PLA-003: con una fila de más no arranca aunque una diga produccion", async () => {
    const enBase = await nuevaBase({ migrada: true });
    await marcarBase(enBase);
    // La tabla del README admite una sola fila: así sería una hecha a mano.
    await enBase.pool.query(`
      alter table datos_de_prueba.marca drop constraint marca_pkey;
      insert into datos_de_prueba.marca (entorno, semilla, referencia) values ('pruebas', 'x', now())`);
    expect((await rechazaEnProduccion(enBase)).motivo).toBe("otro-entorno");
  });

  it.each(REVOCAR)(
    "REQ-PLA-003, REQ-PLA-004: sin %s no arranca, no corre nada y dice qué falta",
    async (_, revocar) => {
      const enBase = await nuevaBase({ migrada: true });
      await marcarBase(enBase);
      // Alcanza con sacárselo a crm_app: crm_worker lee la marca solo por ser su miembro (ADR 0018).
      await enBase.pool.query(revocar);
      const { motivo, message } = await rechazaEnProduccion(enBase);
      expect(motivo).toBe("sin-permiso");
      expect(message).toContain("no tiene permiso para leer la marca datos_de_prueba.marca");
      expect(message).toContain("Si dice pruebas, no cambies la marca ni le des permisos: usá otra base");
      expect(message).toContain("dale a crm_app USAGE del esquema datos_de_prueba y SELECT de la tabla");
      expect(message).not.toContain("no tiene la marca");
    },
  );

  it("REQ-PLA-003: con la tabla de la marca bloqueada no se cuelga: no arranca y dice que no la pudo leer", async () => {
    const enBase = await nuevaBase({ migrada: true });
    await marcarBase(enBase);
    const bloqueo = await enBase.pool.connect();
    try {
      await bloqueo.query("begin; lock table datos_de_prueba.marca in access exclusive mode");
      const inicio = Date.now();
      const { motivo, message } = await rechazaEnProduccion(enBase);
      expect(Date.now() - inicio).toBeLessThan(15_000);
      expect(motivo).toBe("sin-respuesta");
      expect(message).toContain("no se pudo leer la marca datos_de_prueba.marca (57014)");
      expect(message).toContain("No quiere decir que la marca falte");
    } finally {
      await bloqueo.query("rollback");
      bloqueo.release();
    }
  });

  it("REQ-PLA-003: una base que no contesta no es una marca ausente, y el error no lleva datos de la conexión", async () => {
    for (const [url, codigo] of [
      ["postgres://crm_worker:clave-secreta@127.0.0.1:1/crm", "ECONNREFUSED"],
      // `pg` lanza al armar el cliente, y su error trae la URL entera.
      ["postgres://crm_worker:mal/clave-secreta@127.0.0.1:1/crm", "ERR_INVALID_URL"],
    ] as const) {
      const error = await rechazo(armar(url, { produccion: true }).worker.iniciar());
      expect(error.motivo).toBe("sin-respuesta");
      expect(error.message).toContain(`no se pudo leer la marca datos_de_prueba.marca (${codigo})`);
      expect(error.message).toContain("No quiere decir que la marca falte");
      expect(error.message).toContain("DATABASE_URL_WORKER");
      expect(error.message).not.toContain("127.0.0.1");
      expect(JSON.stringify({ ...error, causa: error.cause }) + error.stack).not.toContain("clave-secreta");
    }
  });

  /** Un intermediario que deja de contestar: desde el principio, o cuando pasa la consulta de la marca. */
  async function conBaseQueCalla(enBase: BaseDePrueba, desde: "conexion" | "consulta") {
    const destino = new URL(enBase.urlWorker);
    const abiertos = new Set<Socket>();
    const servidor = createServer((cliente) => {
      abiertos.add(cliente);
      cliente.on("error", () => {});
      if (desde === "conexion") return;
      const servidorReal = conectar(Number(destino.port || 5432), destino.hostname);
      abiertos.add(servidorReal);
      servidorReal.on("error", () => {});
      let calla = false;
      cliente.on("data", (datos) => {
        calla ||= datos.includes("datos_de_prueba.marca");
        if (!calla) servidorReal.write(datos);
      });
      servidorReal.on("data", (datos) => cliente.write(datos));
      cliente.on("close", () => servidorReal.destroy());
    });
    await new Promise<void>((listo) => servidor.listen(0, "127.0.0.1", listo));
    alCerrar.push(async () => {
      for (const s of abiertos) s.destroy();
      await new Promise((listo) => servidor.close(listo));
    });
    destino.hostname = "127.0.0.1";
    destino.port = String((servidor.address() as { port: number }).port);
    return destino.toString();
  }

  it.each([
    ["no contesta la conexión", "conexion"],
    ["deja de contestar en la consulta", "consulta"],
  ] as const)("REQ-PLA-003: con una base que %s, el arranque no se cuelga y no corre nada", async (_, desde) => {
    const enBase = await nuevaBase({ migrada: true });
    await marcarBase(enBase);
    const inicio = Date.now();
    const { motivo, message } = await rechazaEnProduccion(enBase, await conBaseQueCalla(enBase, desde));
    expect(Date.now() - inicio).toBeLessThan(20_000);
    expect(motivo).toBe("sin-respuesta");
    expect(message).toContain("(sin respuesta a tiempo)");
  });

  it("REQ-PLA-003, REQ-PLA-004: con entorno=produccion arranca como crm_worker, que lee la marca y no la puede cambiar", async () => {
    const enBase = await nuevaBase();
    // Como en el despliegue: la marca va antes de la primera migración.
    await marcarBase(enBase);
    await enBase.migrar(RAIZ_DEL_MONOREPO);
    await publicarSuceso(enBase);
    const { worker: nuevo, corridas } = armar(enBase.urlWorker, { produccion: true });
    await nuevo.iniciar();
    await vi.waitFor(() => expect(new Set(corridas)).toEqual(new Set(["suscriptor", "tarea", "trabajo"])), {
      timeout: 30_000,
      interval: 100,
    });
    const poolWorker = crearPool({ url: enBase.urlWorker, max: 1 });
    alCerrar.push(() => poolWorker.end());
    for (const sentencia of [
      "update datos_de_prueba.marca set entorno = 'pruebas'",
      "delete from datos_de_prueba.marca",
      "drop table datos_de_prueba.marca",
    ]) {
      await expect(poolWorker.query(sentencia), sentencia).rejects.toMatchObject({ code: "42501" });
    }
  });
});

describe("worker y la marca de producción, fuera de producción", () => {
  /** Con la credencial del migrador a mano: si nada lo frena, migra. */
  const desarrollo = (enBase: BaseDePrueba) =>
    armar(enBase.urlWorker, { produccion: false, databaseUrlMigracion: enBase.urlMigrador });

  const esquemas = async (enBase: BaseDePrueba) =>
    (
      await enBase.pool.query<{ esquema: string }>(
        "select nspname as esquema from pg_namespace where nspname in ('plataforma', 'eventos', 'pgboss') order by 1",
      )
    ).rows.map((r) => r.esquema);

  async function rechazaSinMigrar(enBase: BaseDePrueba) {
    const { worker: nuevo, corridas } = desarrollo(enBase);
    const error = await rechazo(nuevo.iniciar());
    await expect.poll(() => conexionesDelWorker(enBase)).toBe(0);
    expect(corridas).toEqual([]);
    expect(await esquemas(enBase)).toEqual([]);
    return error;
  }

  it("REQ-PLA-003: sobre una base marcada entorno=produccion no arranca ni migra", async () => {
    const enBase = await nuevaBase();
    await marcarBase(enBase);
    const { motivo, message } = await rechazaSinMigrar(enBase);
    expect(motivo).toBe("otro-entorno");
    expect(message).toContain("la base está marcada como entorno=produccion y NODE_ENV no es production");
  });

  it.each(
    REVOCAR.flatMap(([falta, revocar]) => [
      ["produccion", falta, revocar] as const,
      ["pruebas", falta, revocar] as const,
    ]),
  )("REQ-PLA-003: con la marca entorno=%s y sin %s, no arranca ni migra", async (entorno, _, revocar) => {
    const enBase = await nuevaBase();
    await marcarBase(enBase, entorno);
    await enBase.pool.query(revocar);
    const { motivo, message } = await rechazaSinMigrar(enBase);
    expect(motivo).toBe("sin-permiso");
    expect(message).toContain("la base podría ser la de producción");
    expect(message).toContain("`grant usage on schema datos_de_prueba to crm_app`");
    expect(message).toContain("`grant select on table datos_de_prueba.marca to crm_app`");
  });

  it("REQ-PLA-003: con la tabla de la marca bloqueada no se cuelga, no arranca y no migra", async () => {
    const enBase = await nuevaBase();
    await marcarBase(enBase, "pruebas");
    const bloqueo = await enBase.pool.connect();
    try {
      await bloqueo.query("begin; lock table datos_de_prueba.marca in access exclusive mode");
      expect((await rechazaSinMigrar(enBase)).motivo).toBe("sin-respuesta");
    } finally {
      await bloqueo.query("rollback");
      bloqueo.release();
    }
  });

  it.each([
    ["sin la marca", async () => {}],
    ["con entorno=pruebas", (enBase: BaseDePrueba) => marcarBase(enBase, "pruebas")],
    [
      "con la marca vacía",
      async (enBase: BaseDePrueba) => {
        await marcarBase(enBase);
        await enBase.pool.query("delete from datos_de_prueba.marca");
      },
    ],
  ])("REQ-PLA-003: %s, migra y arranca", async (_, preparar) => {
    const enBase = await nuevaBase();
    await preparar(enBase);
    await desarrollo(enBase).worker.iniciar();
    expect(await esquemas(enBase)).toEqual(["eventos", "pgboss", "plataforma"]);
  });
});
