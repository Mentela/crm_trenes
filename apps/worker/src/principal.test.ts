// El proceso real, como lo levanta `pnpm --filter @crm/worker dev` (sin el modo watch): arranca contra el
// PostgreSQL de `docker compose`, migra, levanta pg-boss y avisa en el log que está listo.
import { type ChildProcess, spawn } from "node:child_process";
import { once } from "node:events";
import { closeSync, openSync } from "node:fs";
import { type AddressInfo, createServer } from "node:net";
import path from "node:path";
import { type BaseDePrueba, crearBaseDePrueba } from "@crm/db/pruebas";
import { afterEach, describe, expect, it, vi } from "vitest";
import { marcarBase } from "./pruebas.test-utils.ts";
import { RAIZ_DEL_MONOREPO } from "./worker.ts";

const carpeta = path.resolve(import.meta.dirname, "..");
let base: BaseDePrueba | undefined;
let hijo: ChildProcess | undefined;

afterEach(async () => {
  if (hijo && hijo.exitCode === null && hijo.signalCode === null) {
    const salida = once(hijo, "exit");
    hijo.kill("SIGTERM");
    await salida;
  }
  hijo = undefined;
  await base?.cerrar();
  base = undefined;
});

/** Lo que los módulos necesitan en producción (configuracionDeLosModulos.ts). */
const CONCESION_DE_PRODUCCION = {
  CONCESION_EMPRESA: "concesionaria",
  CONCESION_TOMA_DE_POSESION: "2027-03-01T00:00:00-03:00",
  CONCESION_FIN: "2077-02-28",
  CONCESION_FIRMA_DEL_CONTRATO: "2026-11-01",
};

/** Lo que la exportación completa necesita en producción (configuracionDeExportacion.ts, ADR 0015; T1-126), con la
 * máquina y la carpeta del id de su disco (configuracionDelDisco.ts, ADR 0024; T1-427). */
const EXPORTACION_DE_PRODUCCION = {
  DATABASE_URL_EXPORTACION: "postgres://crm_exportacion:clave@localhost:5432/crm",
  ARCHIVOS_S3_BUCKET: "crm-archivos",
  WORKER_MAQUINA: "worker-1",
  WORKER_CARPETA_DEL_DISCO: "/datos/worker/id",
};

type OpcionesDeLanzar = {
  /** Un módulo que se carga antes que el worker, ya con tsx. */
  antes?: string;
  /** Adónde va la salida estándar, si no la lee el test. */
  stdout?: number;
};
const comoModulo = (codigo: string) => `data:text/javascript,${encodeURIComponent(codigo)}`;

function lanzar(entorno: Record<string, string | undefined>, { antes, stdout }: OpcionesDeLanzar = {}) {
  // Sin las credenciales ni el modo del entorno de quien corre los tests: cada caso pone los suyos.
  const {
    DATABASE_URL: _,
    DATABASE_URL_WORKER: ______,
    DATABASE_URL_MIGRACION: ___,
    DATABASE_URL_EXPORTACION: ____,
    ARCHIVOS_S3_BUCKET: _____,
    WORKER_MAQUINA: _______,
    WORKER_CARPETA_DEL_DISCO: ________,
    NODE_ENV: __,
    ...heredado
  } = process.env;
  const precarga = antes ? ["--import", comoModulo(antes)] : [];
  const proceso = spawn(process.execPath, ["--import", "tsx", ...precarga, "src/principal.ts"], {
    cwd: carpeta,
    env: { ...heredado, ...entorno },
    stdio: ["ignore", stdout ?? "pipe", "pipe"],
  });
  const salida = { stdout: "", stderr: "" };
  proceso.stdout?.on("data", (parte: Buffer) => (salida.stdout += parte.toString("utf8")));
  proceso.stderr?.on("data", (parte: Buffer) => (salida.stderr += parte.toString("utf8")));
  hijo = proceso;
  return { proceso, salida };
}

describe("proceso del worker", () => {
  it("arranca contra la base de docker compose y avisa que está listo", async () => {
    base = await crearBaseDePrueba();
    const { salida } = lanzar({ DATABASE_URL: base.url, NODE_ENV: "development", LOG_LEVEL: "info" });

    await vi.waitFor(() => expect(salida.stdout).toContain('"msg":"worker iniciado"'), {
      timeout: 45_000,
      interval: 200,
    });
    const listo = salida.stdout.split("\n").find((linea) => linea.includes("worker iniciado"));
    expect(JSON.parse(listo ?? "{}")).toMatchObject({ proceso: "worker", level: 30 });
    // Fuera de producción, sin DATABASE_URL_EXPORTACION, la exportación completa no se registra y lo avisa (T1-126).
    const aviso = salida.stdout.split("\n").find((linea) => linea.includes("exportacion.completa no se registra"));
    expect(JSON.parse(aviso ?? "{}")).toMatchObject({ proceso: "worker", level: 40 });
    // Migró el esquema de eventos y pg-boss instaló el suyo.
    const { rows } = await base.pool.query<{ esquema: string }>(
      "select schema_name as esquema from information_schema.schemata where schema_name in ('eventos', 'pgboss') order by 1",
    );
    expect(rows.map((r) => r.esquema)).toEqual(["eventos", "pgboss"]);
  }, 60_000);

  it("REQ-BIE-006: arranca con un ARCHIVOS_TAMANO_MAXIMO_MB distinto de 50", async () => {
    base = await crearBaseDePrueba();
    const { salida } = lanzar({
      DATABASE_URL: base.url,
      NODE_ENV: "development",
      LOG_LEVEL: "info",
      ARCHIVOS_TAMANO_MAXIMO_MB: "51",
    });

    await vi.waitFor(() => expect(salida.stdout).toContain('"msg":"worker iniciado"'), {
      timeout: 45_000,
      interval: 200,
    });
  }, 60_000);

  it("REQ-BIE-006: con un ARCHIVOS_TAMANO_MAXIMO_MB inválido, el worker no arranca y lo nombra", async () => {
    const { proceso, salida } = lanzar({
      ...CONCESION_DE_PRODUCCION,
      ...EXPORTACION_DE_PRODUCCION,
      DATABASE_URL_WORKER: "postgres://crm_worker:clave@localhost:5432/crm",
      NODE_ENV: "production",
      ARCHIVOS_TAMANO_MAXIMO_MB: "0",
    });
    const [codigo] = await once(proceso, "exit");
    expect(codigo).toBe(1);
    expect(salida.stderr).toContain("  - ARCHIVOS_TAMANO_MAXIMO_MB debe ser un entero positivo\n");
  }, 30_000);

  it("en producción, sin DATABASE_URL_WORKER, sale con 1 y un mensaje claro", async () => {
    const { proceso, salida } = lanzar({ NODE_ENV: "production" });
    const [codigo] = await once(proceso, "exit");
    expect(codigo).toBe(1);
    expect(salida.stderr).toContain("DATABASE_URL");
  }, 30_000);

  it("en producción, sin la concesión, sale con 1 y nombra juntas las variables de las dos configuraciones", async () => {
    const { proceso, salida } = lanzar({ NODE_ENV: "production", LOG_LEVEL: "verboso" });
    const [codigo] = await once(proceso, "exit");
    expect(codigo).toBe(1);
    for (const variable of ["DATABASE_URL", "LOG_LEVEL", ...Object.keys(CONCESION_DE_PRODUCCION)]) {
      expect(salida.stderr).toContain(variable);
    }
  }, 30_000);

  it("REQ-BIE-003: en producción, sin CONCESION_FIRMA_DEL_CONTRATO, el worker no arranca y la nombra", async () => {
    const { CONCESION_FIRMA_DEL_CONTRATO: _, ...sinFirma } = CONCESION_DE_PRODUCCION;
    const { proceso, salida } = lanzar({
      ...sinFirma,
      ...EXPORTACION_DE_PRODUCCION,
      DATABASE_URL: "postgres://crm_app:clave@localhost:5432/crm",
      NODE_ENV: "production",
    });
    const [codigo] = await once(proceso, "exit");
    expect(codigo).toBe(1);
    expect(salida.stderr).toContain("CONCESION_FIRMA_DEL_CONTRATO: obligatoria en producción");
  }, 30_000);

  it("REQ-TRA-002: con la TdP el día de la firma y otra línea, el worker no arranca y lo dice junto con lo demás", async () => {
    const { proceso, salida } = lanzar({
      ...CONCESION_DE_PRODUCCION,
      ...EXPORTACION_DE_PRODUCCION,
      CONCESION_FIRMA_DEL_CONTRATO: "2027-03-01",
      CONCESION_LINEAS: "belgrano,mitre",
      NODE_ENV: "production",
    });
    const [codigo] = await once(proceso, "exit");
    expect(codigo).toBe(1);
    expect(salida.stderr.match(/Configuración inválida del worker/g)).toHaveLength(1);
    expect(salida.stderr).toContain("  - DATABASE_URL_WORKER: obligatoria en producción\n");
    expect(salida.stderr).toContain(
      "  - CONCESION_TOMA_DE_POSESION: el día, en hora argentina, tiene que ser posterior",
    );
    expect(salida.stderr).toContain("  - CONCESION_LINEAS: solo admite líneas de la concesión");
  }, 30_000);

  it("REQ-BIE-005: en producción, sin el almacén de archivos, el worker no arranca y nombra la variable que falta", async () => {
    const { ARCHIVOS_S3_BUCKET: _, ...sinBucket } = EXPORTACION_DE_PRODUCCION;
    const { proceso, salida } = lanzar({
      ...CONCESION_DE_PRODUCCION,
      ...sinBucket,
      DATABASE_URL_WORKER: "postgres://crm_worker:clave@localhost:5432/crm",
      NODE_ENV: "production",
    });
    const [codigo] = await once(proceso, "exit");
    expect(codigo).toBe(1);
    expect(salida.stderr).toContain("  - ARCHIVOS_S3_BUCKET: obligatoria en producción\n");
    expect(salida.stderr).not.toContain("DATABASE_URL");
  }, 30_000);

  it("REQ-PLA-004: en producción, sin DATABASE_URL_WORKER, no arranca con la de crm_app y la nombra sin mostrarla", async () => {
    const { proceso, salida } = lanzar({
      ...CONCESION_DE_PRODUCCION,
      ...EXPORTACION_DE_PRODUCCION,
      DATABASE_URL: "postgres://crm_app:secreta@localhost:5432/crm",
      NODE_ENV: "production",
    });
    const [codigo] = await once(proceso, "exit");
    expect(codigo).toBe(1);
    expect(salida.stderr).toContain("DATABASE_URL_WORKER: obligatoria en producción");
    expect(salida.stderr).not.toContain("secreta");
  }, 30_000);

  it("REQ-PLA-011: en producción, sin DATABASE_URL_EXPORTACION, el worker no arranca y la nombra", async () => {
    const { DATABASE_URL_EXPORTACION: _, ...sinCredencial } = EXPORTACION_DE_PRODUCCION;
    const { proceso, salida } = lanzar({
      ...CONCESION_DE_PRODUCCION,
      ...sinCredencial,
      // La credencial del worker en producción desde T1-249 (ADR 0018), para que solo falte la de la exportación.
      DATABASE_URL_WORKER: "postgres://crm_worker:clave@localhost:5432/crm",
      NODE_ENV: "production",
    });
    const [codigo] = await once(proceso, "exit");
    expect(codigo).toBe(1);
    expect(salida.stderr).toContain("DATABASE_URL_EXPORTACION: obligatoria en producción");
    expect(salida.stderr).not.toContain("CONCESION_");
  }, 30_000);

  it("REQ-PLA-011: en producción, sin el nombre de la máquina ni la carpeta de su disco, no arranca y las nombra con lo demás", async () => {
    const { WORKER_MAQUINA: _, WORKER_CARPETA_DEL_DISCO: __, ...sinDisco } = EXPORTACION_DE_PRODUCCION;
    const { proceso, salida } = lanzar({ ...CONCESION_DE_PRODUCCION, ...sinDisco, NODE_ENV: "production" });
    const [codigo] = await once(proceso, "exit");
    expect(codigo).toBe(1);
    expect(salida.stderr.match(/Configuración inválida del worker/g)).toHaveLength(1);
    for (const variable of ["DATABASE_URL_WORKER", "WORKER_MAQUINA", "WORKER_CARPETA_DEL_DISCO"]) {
      expect(salida.stderr).toContain(`  - ${variable}: obligatoria en producción`);
    }
  }, 30_000);

  it("REQ-PLA-003: en producción, con migraciones pendientes, no migra, sale con 1 y dice cómo migrar", async () => {
    base = await crearBaseDePrueba();
    await marcarBase(base);
    const { proceso, salida } = lanzar({
      ...CONCESION_DE_PRODUCCION,
      // Obligatorias en producción desde T1-126: sin ellas no se llega a comprobar el esquema.
      ...EXPORTACION_DE_PRODUCCION,
      // Desde T1-249 el worker de producción atiende como crm_worker (DATABASE_URL_WORKER, ADR 0018), no como crm_app.
      DATABASE_URL_WORKER: base.urlWorker,
      NODE_ENV: "production",
      LOG_LEVEL: "info",
    });

    const [codigo] = await once(proceso, "exit");

    expect(codigo).toBe(1);
    const linea = salida.stdout.split("\n").find((l) => l.includes("no está al día"));
    expect(JSON.parse(linea ?? "{}")).toMatchObject({ proceso: "worker", level: 50 });
    expect(linea).toContain("pnpm --filter @crm/db db:migrar");
    const { rows } = await base.pool.query("select to_regnamespace('eventos') as esquema");
    expect(rows).toEqual([{ esquema: null }]);
  }, 60_000);

  // Los demás casos, con el worker sin proceso aparte, en marcaDeProduccion.test.ts.
  it.each([
    ["sin la marca", async () => {}, "la base no tiene la marca datos_de_prueba.marca"],
    [
      "con entorno=pruebas",
      (nueva: BaseDePrueba) => marcarBase(nueva, "pruebas"),
      "la base está marcada como entorno=pruebas",
    ],
    [
      "con la marca ilegible",
      async (nueva: BaseDePrueba) => {
        await marcarBase(nueva);
        await nueva.pool.query("revoke select on table datos_de_prueba.marca from crm_app");
      },
      "no tiene permiso para leer la marca datos_de_prueba.marca",
    ],
  ])(
    "REQ-PLA-003: en producción, %s, el proceso sale con 1, lo dice y no corre ninguna tarea",
    async (_, preparar, mensaje) => {
      base = await crearBaseDePrueba();
      await base.migrar(RAIZ_DEL_MONOREPO);
      await preparar(base);
      const { proceso, salida } = lanzar({
        ...CONCESION_DE_PRODUCCION,
        ...EXPORTACION_DE_PRODUCCION,
        DATABASE_URL_WORKER: base.urlWorker,
        NODE_ENV: "production",
        LOG_LEVEL: "info",
      });

      const [codigo] = await once(proceso, "close");

      expect(codigo).toBe(1);
      const linea = salida.stdout.split("\n").find((l) => l.includes("El worker no arranca"));
      expect(JSON.parse(linea ?? "{}")).toMatchObject({ proceso: "worker", level: 50 });
      expect(linea).toContain(mensaje);
      expect(salida.stdout).not.toContain("worker iniciado");
      expect(salida.stdout + salida.stderr).not.toContain(base.urlWorker);
      const { rows } = await base.pool.query(
        "select (select count(*)::int from pgboss.schedule) as cron, (select count(*)::int from pgboss.job) as trabajos",
      );
      expect(rows).toEqual([{ cron: 0, trabajos: 0 }]);
    },
    60_000,
  );

  it.each([
    ["uncaughtException", "throw error"],
    ["unhandledRejection", "Promise.reject(error)"],
  ])(
    "REQ-PLA-003: un error que nadie atendió (%s) cierra el proceso con 1 y no deja su mensaje ni su detalle en ninguna salida",
    async (origen, falla) => {
      base = await crearBaseDePrueba();
      // Se carga antes que el worker y falla cuando el test se lo pide, ya iniciado.
      const provocar = `process.on("SIGUSR2", () => {
        const error = Object.assign(new RangeError("Juana Inventada"), { detail: "Key (dni)=(99111222)" });
        ${falla};
      });`;
      const { proceso, salida } = lanzar({
        DATABASE_URL: base.url,
        NODE_ENV: "development",
        LOG_LEVEL: "info",
        NODE_OPTIONS: `--import=data:text/javascript,${encodeURIComponent(provocar)}`,
      });
      await vi.waitFor(() => expect(salida.stdout).toContain('"msg":"worker iniciado"'), {
        timeout: 45_000,
        interval: 200,
      });
      proceso.kill("SIGUSR2");
      const [codigo] = await once(proceso, "close");

      expect(codigo).toBe(1);
      for (const dato of ["Juana", "99111222"]) expect(salida.stdout + salida.stderr).not.toContain(dato);
      const linea = salida.stdout.split("\n").find((l) => l.includes("error sin atender"));
      expect(JSON.parse(linea ?? "{}")).toMatchObject({
        proceso: "worker",
        level: 60,
        origen,
        falla: { clase: "RangeError" },
      });
    },
    60_000,
  );

  it.each<[string, () => { stdout?: number; soltar(proceso: ChildProcess): void }]>([
    [
      "con el disco lleno",
      () => {
        const stdout = openSync("/dev/full", "w");
        return { stdout, soltar: () => closeSync(stdout) };
      },
    ],
    ["sin nadie que la lea", () => ({ soltar: (proceso) => void proceso.stdout?.destroy() })],
  ])(
    "REQ-PLA-003: con la salida estándar %s, el resumen de un error sin atender va a la de error, sin el mensaje",
    async (_, abrir) => {
      const { stdout, soltar } = abrir();
      const { proceso, salida } = lanzar(
        { NODE_ENV: "development", LOG_LEVEL: "fatal", DATABASE_URL: "postgres://nadie@127.0.0.1:1/nada" },
        {
          ...(stdout === undefined ? {} : { stdout }),
          // Falla apenas el worker empieza a atender los errores del proceso, y ya sin quien lea la salida.
          antes: `process.on("newListener", (evento) => {
            if (evento !== "unhandledRejection") return;
            Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 500);
            process.nextTick(() => {
              throw Object.assign(new RangeError("Juana Inventada"), { detail: "Key (dni)=(99111222)" });
            });
          });`,
        },
      );
      soltar(proceso);
      const [codigo] = await once(proceso, "exit");

      expect(codigo).toBe(1);
      await vi.waitFor(() => expect(salida.stderr).toContain("Worker: error sin atender: el worker se cierra"));
      expect(salida.stderr).toContain('"falla":{"clase":"RangeError"');
      expect(salida.stderr).toContain('"origen":"uncaughtException"');
      for (const dato of ["Juana", "99111222"]) expect(salida.stderr).not.toContain(dato);
    },
    30_000,
  );

  it("REQ-PLA-003: con el disco lleno y líneas del log sin escribir, el proceso sale igual con 1 y dice por qué", async () => {
    // Una base que no contesta: lo único que falla es escribir el aviso del arranque.
    const muda = createServer(() => {}).listen(0, "127.0.0.1");
    await once(muda, "listening");
    const { port } = muda.address() as AddressInfo;
    const stdout = openSync("/dev/full", "w");
    try {
      const { proceso, salida } = lanzar(
        { NODE_ENV: "development", LOG_LEVEL: "info", DATABASE_URL: `postgres://nadie@127.0.0.1:${port}/nada` },
        { stdout },
      );
      // Al salir, pino reintenta sin fin lo que le quedó sin escribir.
      const limite = setTimeout(() => proceso.kill("SIGKILL"), 15_000);
      const [codigo] = await once(proceso, "close");
      clearTimeout(limite);

      expect(codigo).toBe(1);
      expect(salida.stderr).toContain('"falla":{"clase":"Error","codigo":"ENOSPC"');
    } finally {
      closeSync(stdout);
      muda.close();
    }
  }, 30_000);

  it.each([
    [
      "una tarea repetida",
      'const tarea = { nombre: "prueba.aviso", cron: "0 3 * * *", manejar }; const partes = { tareas: () => [tarea, tarea] };',
      "Tarea repetida: prueba.aviso",
    ],
    [
      "un trabajo repetido",
      `const cola = { politica: "standard", vencimientoSegundos: 60, reintentos: 0, esperaSegundos: 0 };
       const trabajo = { nombre: "prueba.trabajo", cola, validar: (p) => p, manejar }; const partes = { trabajos: () => [trabajo, trabajo] };`,
      "Trabajo repetido: prueba.trabajo",
    ],
    [
      "un cron que no se puede leer",
      'const partes = { tareas: () => [{ nombre: "prueba.aviso", cron: "a las tres", manejar }] };',
      'La tarea prueba.aviso tiene un cron que no se puede leer ("a las tres")',
    ],
    [
      "una zona horaria que no existe",
      'const partes = { tareas: () => [{ nombre: "prueba.aviso", cron: "0 3 * * *", zonaHoraria: "Marte/Olympus", manejar }] };',
      'La tarea prueba.aviso tiene una zona horaria inexistente: "Marte/Olympus"',
    ],
    [
      "un suscriptor con un filtro inválido",
      'const partes = { suscriptores: () => [{ nombre: "prueba.hechos", tipos: ["sucesos.**"], manejar }] };',
      "El suscriptor prueba.hechos tiene un filtro inválido",
    ],
    [
      "un suscriptor con un nombre inválido",
      'const partes = { suscriptores: () => [{ nombre: "prueba.Hechos_1", tipos: ["sucesos.*"], manejar }] };',
      'Suscriptor con nombre inválido "prueba.Hechos_1"',
    ],
  ])(
    "REQ-PLA-003: con %s el worker no arranca, y el log dice cuál fue",
    async (_, partes, mensaje) => {
      const registro = JSON.stringify(new URL("./registro.ts", import.meta.url).href);
      const { proceso, salida } = lanzar(
        { NODE_ENV: "development", LOG_LEVEL: "error" },
        {
          antes: `import { modulos } from ${registro};
            const manejar = async () => {};
            ${partes}
            modulos.push({ nombre: "prueba", ...partes });`,
        },
      );
      const [codigo] = await once(proceso, "close");

      expect(codigo).toBe(1);
      const lineas = salida.stdout
        .split("\n")
        .filter(Boolean)
        .map((linea) => JSON.parse(linea));
      expect(lineas).toEqual([expect.objectContaining({ level: 50, msg: expect.stringContaining(mensaje) })]);
    },
    30_000,
  );

  it("REQ-PLA-003: si una migración falla al arrancar, el log dice que fue una migración y no cita lo que dijo la base", async () => {
    base = await crearBaseDePrueba();
    await base.pool.query("create schema eventos; create table eventos.outbox (juana_inventada text)");
    const { proceso, salida } = lanzar({ DATABASE_URL: base.url, NODE_ENV: "development", LOG_LEVEL: "error" });
    const [codigo] = await once(proceso, "close");

    expect(codigo).toBe(1);
    const linea = JSON.parse(salida.stdout.trim().split("\n").at(-1) ?? "{}");
    expect(linea).toMatchObject({
      msg: "el worker no pudo arrancar",
      falla: { clase: "ErrorDeMigracion", causa: { clase: "DatabaseError", codigo: "42P07" } },
    });
    for (const parte of ["already exists", "se revirtió"]) expect(salida.stdout + salida.stderr).not.toContain(parte);
  }, 60_000);

  it.each<[string, string, object]>([
    [
      "una cola con otra política, y el log la nombra",
      `select pgboss.create_queue('exportacion.completa', '{"policy":"standard"}')`,
      { msg: expect.stringContaining("La cola exportacion.completa existe con la política standard") },
    ],
    [
      "un permiso que falta, y el log dice qué código dio la base",
      "revoke select on pgboss.version from crm_worker",
      { msg: "el worker no pudo arrancar", falla: { clase: "DatabaseError", codigo: "42501" } },
    ],
  ])(
    "REQ-PLA-003: en producción no arranca con %s",
    async (_, preparar, queda) => {
      base = await crearBaseDePrueba();
      await base.migrar(RAIZ_DEL_MONOREPO);
      await marcarBase(base);
      await base.pool.query(preparar);
      const { proceso, salida } = lanzar({
        ...CONCESION_DE_PRODUCCION,
        ...EXPORTACION_DE_PRODUCCION,
        DATABASE_URL_WORKER: base.urlWorker,
        NODE_ENV: "production",
        LOG_LEVEL: "info",
      });
      const [codigo] = await once(proceso, "close");

      expect(codigo).toBe(1);
      const errores = salida.stdout
        .split("\n")
        .filter(Boolean)
        .map((l) => JSON.parse(l))
        .filter((l) => l.level === 50);
      expect(errores.at(-1)).toMatchObject(queda);
      for (const linea of errores) expect(linea).not.toHaveProperty("err");
    },
    60_000,
  );
});
