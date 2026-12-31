// Integración contra PostgreSQL real (base efímera de `pnpm infra`) y pg-boss real: cada test arma su base,
// la migra con el arranque del worker y la borra al final.
import { crearDb, crearPool, enTransaccion, type Kysely, sql } from "@crm/db";
import { type BaseDePrueba, crearBaseDePrueba } from "@crm/db/pruebas";
import { publicar, type Suscriptor, type TablasDeEventos } from "@crm/eventos";
import pino from "pino";
import { afterEach, describe, expect, it, onTestFailed, vi } from "vitest";
import type { Configuracion } from "./configuracion.ts";
import { EsquemaDesactualizado, PgBossDesactualizado } from "./esquema.ts";
import { marcarBase } from "./pruebas.test-utils.ts";
import { type TareaProgramada, validarTareas } from "./tareas.ts";
import type { TrabajoADemanda } from "./trabajos.ts";
import { crearWorker, RAIZ_DEL_MONOREPO, type Worker } from "./worker.ts";

const log = pino({ level: "silent" });
const bases: BaseDePrueba[] = [];
const workers: Worker[] = [];

afterEach(async () => {
  for (const w of workers.splice(0)) await w.detener();
  for (const b of bases.splice(0)) await b.cerrar();
});

async function nuevaBase() {
  const base = await crearBaseDePrueba();
  bases.push(base);
  return base;
}

function configuracionDe(base: BaseDePrueba, cambios: Partial<Configuracion> = {}): Configuracion {
  return {
    produccion: false,
    databaseUrl: base.url,
    despachoCadaMs: 100,
    sondeoSegundos: 0.5,
    cronSegundos: 1,
    apagadoMaxMs: 10_000,
    nivelDeLog: "silent",
    ...cambios,
  };
}

function nuevoWorker(
  base: BaseDePrueba,
  opciones: { suscriptores?: Suscriptor[]; tareas?: TareaProgramada[]; configuracion?: Partial<Configuracion> } = {},
) {
  const worker = crearWorker({
    configuracion: configuracionDe(base, opciones.configuracion),
    suscriptores: opciones.suscriptores ?? [],
    tareas: opciones.tareas ?? [],
    log,
  });
  workers.push(worker);
  return worker;
}

const comoEventos = (base: BaseDePrueba) => base.db as unknown as Kysely<TablasDeEventos>;

/** Promesa que se resuelve desde afuera: marca en qué punto está un handler. */
function senal() {
  let resolver!: () => void;
  const promesa = new Promise<void>((listo) => (resolver = listo));
  return { promesa, resolver };
}

type ConexionContada = {
  pid: number;
  backend_type: string;
  application_name: string;
  usename: string | null;
  state: string | null;
  query: string;
};

/**
 * Conexiones de cliente que quedan en la base efímera del test, sin contar la de esta consulta (T1-242). Solo
 * `client backend`: `pg_stat_activity` también lista con `datname` procesos de fondo del servidor (autovacuum,
 * procesos paralelos de otra consulta), que no son conexiones del worker. Si el test falla, el mensaje del fallo
 * lista qué filas contó, para distinguir una fuga del worker de un proceso ajeno.
 */
const detallesDelConteo = new Map<string, string>();

async function conexionesAbiertas(base: BaseDePrueba): Promise<number> {
  const { rows } = await base.pool.query<ConexionContada>(
    `select pid, backend_type, application_name, usename, state, query from pg_stat_activity
     where datname = current_database() and pid <> pg_backend_pid() and backend_type = 'client backend'`,
  );
  // Un solo aviso por base, con el último conteo distinto de 0 (un `expect.poll` cuenta varias veces).
  if (rows.length > 0 && !detallesDelConteo.has(base.nombre)) {
    onTestFailed(({ task }) => {
      for (const error of task.result?.errors ?? []) error.message += detallesDelConteo.get(base.nombre) ?? "";
    });
  }
  if (rows.length > 0) {
    detallesDelConteo.set(base.nombre, `\nConexiones contadas en ${base.nombre}:\n${JSON.stringify(rows, null, 2)}`);
  }
  return rows.length;
}

async function trabajosDe(base: BaseDePrueba, cola: string) {
  const { rows } = await sql<{ state: string }>`select state from pgboss.job where name = ${cola}`.execute(base.db);
  return rows.map((r) => r.state);
}

describe("worker", () => {
  it("despacha el outbox a los handlers registrados de cada módulo", async () => {
    const base = await nuevaBase();
    const recibidos: string[] = [];
    const worker = nuevoWorker(base, {
      suscriptores: [
        {
          nombre: "regulatorio.hechos-relevantes",
          tipos: ["sucesos.*"],
          async manejar(evento) {
            recibidos.push(evento.id);
          },
        },
      ],
    });
    await worker.iniciar();

    const evento = await enTransaccion(comoEventos(base), (trx) =>
      publicar(trx, { tipo: "sucesos.suceso-registrado", version: 1, datos: { sucesoId: "s1" } }),
    );

    await vi.waitFor(() => expect(recibidos).toEqual([evento.id]), { timeout: 15_000, interval: 100 });
  });

  it("dos workers simultáneos no duplican una tarea programada", async () => {
    const base = await nuevaBase();
    // Una ocurrencia por hora, a un segundo exacto unos segundos adelante: en toda la prueba hay una sola
    // ocurrencia vencida, así que cualquier ejecución de más es un duplicado.
    const momento = new Date(Date.now() + 4000);
    const cron = `${momento.getUTCSeconds()} ${momento.getUTCMinutes()} * * * *`;
    const ejecuciones: { worker: string; trabajoId: string }[] = [];
    const tareaPara = (worker: string): TareaProgramada => ({
      nombre: "regulatorio.informe-diario",
      cron,
      zonaHoraria: "UTC",
      async manejar({ trabajoId }) {
        ejecuciones.push({ worker, trabajoId });
        await new Promise((listo) => setTimeout(listo, 300));
      },
    });
    const a = nuevoWorker(base, { tareas: [tareaPara("a")] });
    const b = nuevoWorker(base, { tareas: [tareaPara("b")] });
    await Promise.all([a.iniciar(), b.iniciar()]);

    await vi.waitFor(() => expect(ejecuciones).toHaveLength(1), { timeout: 30_000, interval: 100 });
    // La ocurrencia sigue vencida 60 s: los dos workers hacen varias pasadas del cron más (una por segundo)
    // y ninguna la vuelve a encolar.
    await new Promise((listo) => setTimeout(listo, 5000));

    expect(ejecuciones).toHaveLength(1);
    expect(await trabajosDe(base, "regulatorio.informe-diario")).toEqual(["completed"]);
  }, 60_000);

  it("una tarea larga no corre dos veces a la vez aunque se encole de nuevo", async () => {
    const base = await nuevaBase();
    let enCurso = 0;
    let maximo = 0;
    const tarea: TareaProgramada = {
      nombre: "peaje.liquidacion",
      cron: "0 3 1 1 *",
      async manejar() {
        enCurso++;
        maximo = Math.max(maximo, enCurso);
        await new Promise((listo) => setTimeout(listo, 1500));
        enCurso--;
      },
    };
    const a = nuevoWorker(base, { tareas: [tarea] });
    const b = nuevoWorker(base, { tareas: [tarea] });
    await Promise.all([a.iniciar(), b.iniciar()]);

    await a.ejecutarAhora("peaje.liquidacion");
    await b.ejecutarAhora("peaje.liquidacion");

    await vi.waitFor(
      async () => expect(await trabajosDe(base, "peaje.liquidacion")).toEqual(["completed", "completed"]),
      { timeout: 20_000, interval: 200 },
    );
    expect(maximo).toBe(1);
  }, 40_000);

  it("una tarea sin `reintentos` conserva los de pg-boss y una con reintentos inválidos no arma el worker", async () => {
    const base = await nuevaBase();
    const tarea: TareaProgramada = { nombre: "peaje.liquidacion", cron: "0 3 1 1 *", async manejar() {} };
    const worker = nuevoWorker(base, { tareas: [tarea] });
    await worker.iniciar();
    await worker.ejecutarAhora("peaje.liquidacion");
    const { rows } = await sql<{ retry_limit: number }>`
      select retry_limit from pgboss.job where name = 'peaje.liquidacion'`.execute(base.db);
    expect(rows).toEqual([{ retry_limit: 2 }]);

    for (const reintentos of [-1, 1.5]) {
      expect(() => nuevoWorker(base, { tareas: [{ ...tarea, reintentos }] })).toThrow(
        "La tarea peaje.liquidacion tiene una cantidad de reintentos inválida",
      );
    }
  }, 40_000);

  it("una tarea con una espera que pg-boss rechazaría, o sin reintentos que esperar, no arma el worker (T1-667)", () => {
    const tarea: TareaProgramada = { nombre: "peaje.liquidacion", cron: "0 3 1 1 *", async manejar() {} };
    const espera = { inicialSegundos: 60, maximaSegundos: 1800 };
    for (const mal of [
      { espera },
      { espera, reintentos: 0 },
      { reintentos: 2, espera: { ...espera, inicialSegundos: 0 } },
      { reintentos: 2, espera: { ...espera, inicialSegundos: 1.5 } },
      { reintentos: 2, espera: { ...espera, maximaSegundos: 59 } },
    ]) {
      expect(() => validarTareas([{ ...tarea, ...mal }]), JSON.stringify(mal)).toThrow(
        "La tarea peaje.liquidacion tiene una espera inválida",
      );
    }
    expect(() => validarTareas([{ ...tarea, reintentos: 2, espera }])).not.toThrow();
  });

  it("apagado prolijo: termina el handler del outbox en curso y confirma su efecto", async () => {
    const base = await nuevaBase();
    const empezo = senal();
    let termino = false;
    const worker = nuevoWorker(base, {
      suscriptores: [
        {
          nombre: "regulatorio.hechos-relevantes",
          tipos: ["sucesos.*"],
          async manejar() {
            empezo.resolver();
            await new Promise((listo) => setTimeout(listo, 1500));
            termino = true;
          },
        },
      ],
    });
    await worker.iniciar();
    const evento = await enTransaccion(comoEventos(base), (trx) =>
      publicar(trx, { tipo: "sucesos.suceso-registrado", version: 1, datos: {} }),
    );
    await empezo.promesa;

    await worker.detener();

    expect(termino).toBe(true);
    const recepciones = await comoEventos(base)
      .selectFrom("eventos.recepciones")
      .selectAll()
      .where("evento_id", "=", evento.id)
      .execute();
    expect(recepciones).toHaveLength(1);
    expect(await trabajosDe(base, "eventos-internos")).toEqual(["completed"]);
  }, 40_000);

  it("apagado prolijo: termina la tarea programada en curso", async () => {
    const base = await nuevaBase();
    const empezo = senal();
    let termino = false;
    const worker = nuevoWorker(base, {
      tareas: [
        {
          nombre: "plazos.recordatorios",
          cron: "0 3 1 1 *",
          async manejar() {
            empezo.resolver();
            await new Promise((listo) => setTimeout(listo, 1500));
            termino = true;
          },
        },
      ],
    });
    await worker.iniciar();
    await worker.ejecutarAhora("plazos.recordatorios");
    await empezo.promesa;

    await worker.detener();

    expect(termino).toBe(true);
    expect(await trabajosDe(base, "plazos.recordatorios")).toEqual(["completed"]);
  }, 40_000);

  it("después de detener no toma trabajo nuevo y detener dos veces no falla", async () => {
    const base = await nuevaBase();
    const recibidos: string[] = [];
    const worker = nuevoWorker(base, {
      suscriptores: [
        {
          nombre: "regulatorio.hechos-relevantes",
          tipos: ["sucesos.*"],
          async manejar(evento) {
            recibidos.push(evento.id);
          },
        },
      ],
    });
    await worker.iniciar();
    await Promise.all([worker.detener(), worker.detener()]);

    await enTransaccion(comoEventos(base), (trx) =>
      publicar(trx, { tipo: "sucesos.suceso-registrado", version: 1, datos: {} }),
    );
    await new Promise((listo) => setTimeout(listo, 800));

    expect(recibidos).toEqual([]);
    const pendientes = await comoEventos(base)
      .selectFrom("eventos.outbox")
      .select("id")
      .where("despachado_en", "is", null)
      .execute();
    expect(pendientes).toHaveLength(1);
  });

  it("al arrancar quita el cron de una tarea que ya no está registrada", async () => {
    const base = await nuevaBase();
    const vieja: TareaProgramada = { nombre: "obras.aviso-viejo", cron: "0 3 * * *", async manejar() {} };
    const nueva: TareaProgramada = { nombre: "obras.aviso-nuevo", cron: "0 4 * * *", async manejar() {} };
    const antes = nuevoWorker(base, { tareas: [vieja, nueva] });
    await antes.iniciar();
    await antes.detener();

    const despues = nuevoWorker(base, { tareas: [nueva] });
    await despues.iniciar();

    const { rows } = await sql<{ name: string; cron: string; timezone: string }>`
      select name, cron, timezone from pgboss.schedule order by name`.execute(base.db);
    expect(rows).toEqual([
      { name: "obras.aviso-nuevo", cron: "0 4 * * *", timezone: "America/Argentina/Buenos_Aires" },
    ]);
  });

  it("ejecutarAhora rechaza una tarea que no está registrada", async () => {
    const base = await nuevaBase();
    const worker = nuevoWorker(base);
    await worker.iniciar();
    await expect(worker.ejecutarAhora("obras.no-existe")).rejects.toThrow(/obras\.no-existe/);
  });

  it("si la base no responde, iniciar falla y no deja nada abierto", async () => {
    const base = await nuevaBase();
    const url = new URL(base.url);
    url.port = "1";
    const worker = nuevoWorker(base, { configuracion: { databaseUrl: url.toString() } });
    await expect(worker.iniciar()).rejects.toThrow();
    await worker.detener();
  });

  it("REQ-PLA-003: el conteo de conexiones abiertas no esconde una conexión que abriría el worker", async () => {
    const base = await nuevaBase();
    // Como la abre el worker: un pool de @crm/db sobre la misma cadena de conexión.
    const pool = crearPool({ url: base.url, max: 1 });
    const conexion = await pool.connect();
    try {
      expect(await conexionesAbiertas(base)).toBe(1);
    } finally {
      conexion.release();
      await pool.end();
    }
    // El servidor saca el proceso de pg_stat_activity cuando termina de cerrarlo, no cuando el cliente se va.
    await expect.poll(() => conexionesAbiertas(base)).toBe(0);
  });

  it("una señal en medio del arranque espera a que termine y cierra todo lo que abrió", async () => {
    const base = await nuevaBase();
    const worker = nuevoWorker(base);
    const arranque = worker.iniciar();
    await worker.detener();
    await arranque;

    // Sin conexiones del worker: borrar la base (afterEach) fallaría con 55006 si pg-boss o el pool siguieran.
    await expect.poll(() => conexionesAbiertas(base), { timeout: 5_000 }).toBe(0);
    await expect(worker.iniciar()).rejects.toThrow(/deteniendo/);
  });
});

// ADR 0011: en producción migrar es un paso del despliegue (`pnpm --filter @crm/db db:migrar` con la credencial
// del migrador), nunca del worker.
describe("arranque en producción", () => {
  const migraciones = async (base: BaseDePrueba) =>
    (await base.pool.query<{ n: number }>("select count(*)::int as n from plataforma.migraciones")).rows[0]?.n;

  it("REQ-PLA-003: con migraciones pendientes no arranca, lo dice y no migra ni deja nada abierto", async () => {
    const base = await nuevaBase();
    await marcarBase(base);
    const worker = nuevoWorker(base, { configuracion: { produccion: true, databaseUrl: base.urlApp } });

    await expect(worker.iniciar()).rejects.toBeInstanceOf(EsquemaDesactualizado);
    await expect(worker.detener()).resolves.toBeUndefined();

    const { rows } = await base.pool.query<{ esquema: string }>(
      "select schema_name as esquema from information_schema.schemata where schema_name in ('plataforma', 'eventos', 'pgboss')",
    );
    expect(rows).toEqual([]);
    await expect.poll(() => conexionesAbiertas(base), { timeout: 5_000 }).toBe(0);
  });

  it("REQ-PLA-003, REQ-PLA-004: con el esquema ya migrado por el despliegue, arranca como crm_worker sin migrar", async () => {
    const base = await nuevaBase();
    await marcarBase(base);
    await base.migrar(RAIZ_DEL_MONOREPO);
    const antes = await migraciones(base);
    // ADR 0018 (B + ii): la credencial del worker (crm_worker, DATABASE_URL_WORKER) y el esquema de pg-boss que
    // instaló el migrador. Antes de T1-249 este test usaba la de administración porque pg-boss instalaba su esquema
    // al arrancar (Notas de T0-41).
    const worker = nuevoWorker(base, { configuracion: { produccion: true, databaseUrl: base.urlWorker } });

    await worker.iniciar();

    expect(await migraciones(base)).toBe(antes);
    const { rows } = await base.pool.query<{ n: number }>(
      "select count(*)::int as n from information_schema.schemata where schema_name = 'pgboss'",
    );
    expect(rows).toEqual([{ n: 1 }]);
  });

  it("REQ-PLA-004: de punta a punta como crm_worker: un evento de crm_app llega al suscriptor y al trabajo, la tarea corre y el apagado no deja conexiones", async () => {
    const base = await nuevaBase();
    await marcarBase(base);
    await base.migrar(RAIZ_DEL_MONOREPO);
    const recibidos: string[] = [];
    const trabajados: unknown[] = [];
    const tareaCorrio = senal();
    const trabajo: TrabajoADemanda<{ sucesoId: string }> = {
      nombre: "regulatorio.aviso-de-suceso",
      validar(payload) {
        const { sucesoId } = payload as { sucesoId?: unknown };
        if (typeof sucesoId !== "string") throw new Error("sucesoId: obligatorio");
        return { sucesoId };
      },
      cola: { politica: "standard", vencimientoSegundos: 60, reintentos: 0, esperaSegundos: 0 },
      encoladoPor: { suscriptor: "regulatorio.encola-aviso", tipo: "sucesos.suceso-registrado", version: 1 },
      async manejar(payload) {
        trabajados.push(payload);
      },
    };
    const worker = crearWorker({
      configuracion: configuracionDe(base, { produccion: true, databaseUrl: base.urlWorker }),
      suscriptores: [
        {
          nombre: "regulatorio.hechos-relevantes",
          tipos: ["sucesos.*"],
          async manejar(evento) {
            recibidos.push(evento.id);
          },
        },
      ],
      tareas: [
        {
          nombre: "plazos.recordatorios",
          cron: "0 3 1 1 *",
          async manejar() {
            tareaCorrio.resolver();
          },
        },
      ],
      trabajos: [trabajo as TrabajoADemanda],
      log,
    });
    workers.push(worker);
    await worker.iniciar();

    // Las colas de las tareas y de los trabajos (createQueue sin `partition`) las creó crm_worker: es la única
    // credencial con la que el worker se conecta.
    const { rows: colas } = await base.pool.query<{ name: string; partition: boolean }>(
      "select name, partition from pgboss.queue where name in ('plazos.recordatorios', 'regulatorio.aviso-de-suceso') order by name",
    );
    expect(colas).toEqual([
      { name: "plazos.recordatorios", partition: false },
      { name: "regulatorio.aviso-de-suceso", partition: false },
    ]);
    const { rows: usuarios } = await base.pool.query<{ usename: string }>(
      `select distinct usename from pg_stat_activity
       where datname = current_database() and pid <> pg_backend_pid() and backend_type = 'client backend'`,
    );
    expect(usuarios).toEqual([{ usename: "crm_worker" }]);

    // La API publica como crm_app (solo INSERT en eventos.outbox, T1-227), con un pool propio que se cierra acá
    // para que el conteo final mire solo las conexiones del worker.
    const poolApp = crearPool({ url: base.urlApp, max: 1 });
    const evento = await enTransaccion(crearDb<TablasDeEventos>(poolApp), (trx) =>
      publicar(trx, { tipo: "sucesos.suceso-registrado", version: 1, datos: { sucesoId: "s1" } }),
    ).finally(() => poolApp.end());
    await worker.ejecutarAhora("plazos.recordatorios");

    await vi.waitFor(() => expect(recibidos).toEqual([evento.id]), { timeout: 15_000, interval: 100 });
    await vi.waitFor(() => expect(trabajados).toEqual([{ sucesoId: "s1" }]), { timeout: 15_000, interval: 100 });
    await tareaCorrio.promesa;
    await vi.waitFor(async () => expect(await trabajosDe(base, "plazos.recordatorios")).toEqual(["completed"]), {
      timeout: 15_000,
      interval: 100,
    });

    await worker.detener();
    await expect.poll(() => conexionesAbiertas(base)).toBe(0);
  }, 60_000);

  it("REQ-PLA-004: sin el esquema de pg-boss no arranca, dice cómo migrar, no lo crea y no deja nada abierto", async () => {
    const base = await nuevaBase();
    await marcarBase(base);
    await base.migrar(RAIZ_DEL_MONOREPO);
    // Todas las migraciones aplicadas pero sin `pgboss` (por ejemplo, alguien lo borró): el worker no lo instala.
    await base.pool.query("drop schema pgboss cascade");
    const worker = nuevoWorker(base, { configuracion: { produccion: true, databaseUrl: base.urlWorker } });

    const error = await worker.iniciar().catch((e: unknown) => e);

    expect(error).toBeInstanceOf(PgBossDesactualizado);
    expect((error as Error).message).toContain("pnpm --filter @crm/db db:migrar");
    expect((error as Error).message).toContain("DATABASE_URL_MIGRACION");
    const { rows } = await base.pool.query("select to_regnamespace('pgboss') as esquema");
    expect(rows).toEqual([{ esquema: null }]);
    await expect.poll(() => conexionesAbiertas(base)).toBe(0);
  });

  it("REQ-PLA-004: con el esquema de pg-boss en otra versión no arranca ni lo migra", async () => {
    const base = await nuevaBase();
    await marcarBase(base);
    await base.migrar(RAIZ_DEL_MONOREPO);
    const { rows: antes } = await base.pool.query<{ version: number }>("select version from pgboss.version");
    await base.pool.query("update pgboss.version set version = version - 1");
    const worker = nuevoWorker(base, { configuracion: { produccion: true, databaseUrl: base.urlWorker } });

    await expect(worker.iniciar()).rejects.toBeInstanceOf(PgBossDesactualizado);

    const { rows } = await base.pool.query<{ version: number }>("select version from pgboss.version");
    expect(rows).toEqual([{ version: (antes[0]?.version ?? 0) - 1 }]);
  });
});

describe("validación de tareas", () => {
  const base = { cron: "0 3 * * *", async manejar() {} };

  it("rechaza un nombre que no es <modulo>.<proposito>", () => {
    expect(() =>
      crearWorker({
        configuracion: {} as Configuracion,
        tareas: [{ ...base, nombre: "InformeDiario" }],
        log,
      }),
    ).toThrow(/InformeDiario/);
  });

  it("rechaza tareas repetidas", () => {
    expect(() =>
      crearWorker({
        configuracion: {} as Configuracion,
        tareas: [
          { ...base, nombre: "obras.aviso" },
          { ...base, nombre: "obras.aviso" },
        ],
        log,
      }),
    ).toThrow(/repetida/);
  });

  it("rechaza un cron que no se puede leer", () => {
    expect(() =>
      crearWorker({
        configuracion: {} as Configuracion,
        tareas: [{ ...base, nombre: "obras.aviso", cron: "todos los días" }],
        log,
      }),
    ).toThrow(/cron/);
  });

  it("rechaza una zona horaria inexistente", () => {
    expect(() =>
      crearWorker({
        configuracion: {} as Configuracion,
        tareas: [{ ...base, nombre: "obras.aviso", zonaHoraria: "Marte/Olympus" }],
        log,
      }),
    ).toThrow(/zona horaria/);
  });
});
