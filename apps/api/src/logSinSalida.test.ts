// Las últimas líneas de la API cuando el log no se puede escribir (T1-636): el proceso real, con la salida estándar en un
// disco lleno (/dev/full) o sin nadie que la lea. No usa la base: el error lo provoca un módulo de más o la precarga.
import { type ChildProcess, spawn } from "node:child_process";
import { once } from "node:events";
import { closeSync, openSync } from "node:fs";
import path from "node:path";
import { PLAZO_DE_SALIDA_MS } from "@crm/observabilidad";
import { afterEach, describe, expect, it } from "vitest";

/**
 * Cuánto se espera a que el proceso termine solo. Es para reconocer al que no termina nunca, no para medir: con la máquina
 * cargada, cargar la API con tsx lleva muchos segundos.
 */
const PLAZO_DEL_PROCESO_MS = 90_000;
const PLAZO_DEL_TEST_MS = PLAZO_DEL_PROCESO_MS + 30_000;

/** Lo que se le perdona a la máquina cargada por encima de `PLAZO_DE_SALIDA_MS`. */
const HOLGURA_MS = 30_000;
/** Lo que tarda el lector atrasado desde el aviso: menos que lo que la API espera al salir (`PLAZO_DE_SALIDA_MS`). */
const ATRASO_DEL_LECTOR_MS = 1_000;
/** Lo que escribe el proceso en la salida de error cuando está por fallar: ahí empieza a contar el atraso. */
const AVISO = "por fallar\n";

const carpeta = path.resolve(import.meta.dirname, "..");
const abiertos: number[] = [];
let hijo: ChildProcess | undefined;

afterEach(async () => {
  if (hijo && hijo.exitCode === null && hijo.signalCode === null) {
    const salida = once(hijo, "exit");
    hijo.kill("SIGKILL");
    await salida;
  }
  hijo = undefined;
  for (const abierto of abiertos.splice(0)) closeSync(abierto);
});

/**
 * «trabada»: hay quien la lea, pero no la está leyendo. «atrasada»: empieza a leer un rato después de que el proceso avisa
 * (`AVISA`). «abandonada»: a ese rato, se va sin haber leído.
 */
type Salida = "sana" | "llena" | "cerrada" | "trabada" | "atrasada" | "abandonada";
const discoLleno = () => {
  const abierto = openSync("/dev/full", "w");
  abiertos.push(abierto);
  return abierto;
};

/**
 * Corre la API hasta que termina, con `antes` cargado primero, y devuelve cómo salió y lo que escribió. Con `hasta`, la
 * mata apenas escribe eso en la salida estándar: así lo que llegó salió mientras corría, y no al terminar.
 */
async function correr(
  antes: string,
  stdout: Salida,
  { nivel = "info", stderr = "sana" as "sana" | "llena" | "cerrada", hasta = undefined as string | undefined } = {},
) {
  const { DATABASE_URL: _, DATABASE_URL_MIGRACION: __, NODE_ENV: ___, ...heredado } = process.env;
  const precarga = `data:text/javascript,${encodeURIComponent(antes)}`;
  const proceso = spawn(process.execPath, ["--import", "tsx", "--import", precarga, "src/servidor.ts"], {
    cwd: carpeta,
    env: {
      ...heredado,
      NODE_ENV: "development",
      DATABASE_URL: "postgres://nadie@127.0.0.1:1/nada",
      PUERTO_API: "0",
      HOST_API: "127.0.0.1",
      LOG_LEVEL: nivel,
    },
    stdio: ["ignore", stdout === "llena" ? discoLleno() : "pipe", stderr === "llena" ? discoLleno() : "pipe"],
  });
  hijo = proceso;
  const escrito = { stdout: "", stderr: "" };
  const leer = () =>
    proceso.stdout?.setEncoding("utf8").on("data", (parte: string) => {
      escrito.stdout += parte;
      if (hasta && escrito.stdout.endsWith(hasta)) proceso.kill("SIGKILL");
    });
  if (stdout === "sana") leer();
  let avisoEn: number | undefined;
  let atraso: NodeJS.Timeout | undefined;
  const alAvisar = () => {
    avisoEn = performance.now();
    if (stdout !== "atrasada" && stdout !== "abandonada") return;
    atraso = setTimeout(() => {
      if (stdout === "abandonada") proceso.stdout?.destroy();
      else leer();
    }, ATRASO_DEL_LECTOR_MS);
  };
  proceso.stderr?.on("data", (parte: Buffer) => {
    escrito.stderr += parte.toString("utf8");
    if (avisoEn === undefined && escrito.stderr.includes(AVISO)) alAvisar();
  });
  let tardo = Number.NaN;
  proceso.once("exit", () => (tardo = performance.now() - (avisoEn ?? Number.NaN)));
  // Sin esto, «close» no llega: queda lo que nadie leyó.
  if (stdout === "trabada") proceso.once("exit", () => proceso.stdout?.destroy());
  // Antes de que el proceso llegue a escribir: la primera línea ya no tiene quien la lea.
  if (stdout === "cerrada") proceso.stdout?.destroy();
  if (stderr === "cerrada") proceso.stderr?.destroy();
  const limite = setTimeout(() => proceso.kill("SIGKILL"), PLAZO_DEL_PROCESO_MS);
  try {
    const [codigo, senal] = await once(proceso, "close");
    return { termino: { codigo, senal }, tardo, ...escrito };
  } finally {
    clearTimeout(atraso);
    clearTimeout(limite);
  }
}

const ERROR = `Object.assign(new RangeError("Juana Inventada"), { detail: "Key (dni)=(99111222)" })`;
const conUnModulo = (alMontarlo: string) => `
  import { modulos } from ${JSON.stringify(new URL("./registro.ts", import.meta.url).href)};
  modulos.push({ nombre: "prueba", prefijo: "/prueba", plugin: () => async (app) => { ${alMontarlo} } });`;

const EN_EL_ARRANQUE = conUnModulo(`throw ${ERROR};`);
/** Falla apenas la API empieza a atender los errores del proceso, antes de leer la configuración. */
const alEmpezarAAtender = (hacer: string) => `process.on("newListener", (evento) => {
  if (evento === "unhandledRejection") process.nextTick(() => { ${hacer} });
});`;
const SIN_ATENDER = alEmpezarAAtender(`throw ${ERROR};`);
/**
 * Lo mismo, con la salida ya llena hasta donde aguanta sin que la lean. De a menos, y varias veces: Node le lee un poco al
 * proceso aunque el test todavía no haya pedido nada.
 */
const SIN_ATENDER_CON_LA_SALIDA_OCUPADA = `import { writeSync } from "node:fs";
const llenar = (cuantos) => {
  try { for (;;) writeSync(1, "\\n".repeat(cuantos)); } catch (error) { if (error.code !== "EAGAIN") throw error; }
};
${alEmpezarAAtender(`
  for (let vuelta = 0; vuelta < 5; vuelta++) {
    for (const cuantos of [1024, 1]) llenar(cuantos);
    Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 100);
  }
  throw ${ERROR};`)}`;
// Más de una: con la salida de pino, la primera está escribiéndose y la otra espera, y al salir la reintenta sin fin.
const LINEAS_SIN_ESCRIBIR = `for (const paso of [1, 2, 3]) app.log.info({ paso }, "antes de fallar");`;

/** Mucho más de lo que entra en la salida sin que nadie lea (en Linux, unos cientos de KB): el resto queda en memoria. */
const CUANTAS = 3_000;
const muchasLineas = (cuantas: number) => `
  for (let paso = 1; paso <= ${cuantas}; paso++) app.log.info({ paso, relleno: "ñ".repeat(300) }, "antes de fallar");
  (await import("node:fs")).writeSync(2, ${JSON.stringify(AVISO)});`;
const MUCHAS_LINEAS = muchasLineas(CUANTAS);
const CON_MUCHAS_PENDIENTES = [
  ["el error del arranque", `${MUCHAS_LINEAS} throw ${ERROR};`, "la api no pudo arrancar"],
  [
    "un error sin atender",
    `${MUCHAS_LINEAS} process.nextTick(() => { throw ${ERROR}; }); await new Promise(() => {});`,
    "error sin atender: la api se cierra",
  ],
] as const;
const pasosHasta = (cuantos: number) => Array.from({ length: cuantos }, (_, indice) => indice + 1);
const PASOS = pasosHasta(CUANTAS);
/** Unos 40 MB: mucho más de lo que salía en el plazo cuando se esperaban 20 ms cada vez que la salida se llenaba. */
const MUCHISIMAS = 60_000;
/** Como la API que ya atiende: no termina sola. */
const SEGUIR_CORRIENDO = "setInterval(() => {}, 1_000); await new Promise(() => {});";

const lineas = (texto: string) =>
  texto
    .split("\n")
    .filter(Boolean)
    .map((linea) => JSON.parse(linea));

function sinDatos(texto: string) {
  for (const dato of ["Juana", "99111222"]) expect(texto).not.toContain(dato);
}

const RESUMEN = { clase: "RangeError", pila: expect.any(Array) };
const LINEA_COMUN = { time: expect.any(Number), proceso: "api", falla: RESUMEN };

describe("las últimas líneas de la API cuando el log no se puede escribir", () => {
  const casos = [
    ["el error del arranque", EN_EL_ARRANQUE, "la api no pudo arrancar"],
    ["un error sin atender", SIN_ATENDER, "error sin atender: la api se cierra"],
  ] as const;
  const salidas = [
    ["con el disco lleno", "llena", "ENOSPC"],
    ["sin nadie que la lea", "cerrada", "EPIPE"],
  ] as const;

  it.each(casos.flatMap((caso) => salidas.map((salida) => [caso[0], salida[0], caso, salida] as const)))(
    "REQ-PLA-003: %s, con la salida estándar %s, va a la de error sin el mensaje ni el detalle, y sale con 1",
    async (_, __, [, antes, texto], [, stdout, codigo]) => {
      const { termino, stderr } = await correr(antes, stdout);

      expect(termino).toEqual({ codigo: 1, senal: null });
      const linea = stderr.split("\n").find((l) => l.startsWith(`API: ${texto} `));
      expect(linea, stderr).toBeDefined();
      expect(JSON.parse(linea?.slice(`API: ${texto} `.length) ?? "{}")).toMatchObject({
        falla: RESUMEN,
        falloDelLog: { clase: "Error", codigo },
      });
      sinDatos(stderr);
    },
    PLAZO_DEL_TEST_MS,
  );

  it.each([
    ["en el arranque", `${LINEAS_SIN_ESCRIBIR} throw ${ERROR};`],
    [
      "en un error sin atender",
      `${LINEAS_SIN_ESCRIBIR} process.nextTick(() => { throw ${ERROR}; }); await new Promise(() => {});`,
    ],
  ])(
    "REQ-PLA-003: con el disco lleno y líneas anteriores sin escribir, %s, sale igual con 1 y dice por qué",
    async (_, alMontarlo) => {
      const { termino, stderr } = await correr(conUnModulo(alMontarlo), "llena");

      expect(termino).toEqual({ codigo: 1, senal: null });
      expect(stderr).toContain("API: ");
      expect(stderr).toContain('"codigo":"ENOSPC"');
      sinDatos(stderr);
    },
    PLAZO_DEL_TEST_MS,
  );

  it(
    "REQ-PLA-003: si quien lee el log no lo está leyendo, un error sin atender va a la salida de error, y sale con 1",
    async () => {
      const { termino, stderr } = await correr(SIN_ATENDER_CON_LA_SALIDA_OCUPADA, "trabada");
      expect(termino).toEqual({ codigo: 1, senal: null });
      expect(stderr).toContain("API: error sin atender: la api se cierra ");
      expect(stderr).toContain('"falloDelLog":{"clase":"Error","codigo":"EAGAIN"');
      sinDatos(stderr);
    },
    PLAZO_DEL_TEST_MS,
  );

  it.each(CON_MUCHAS_PENDIENTES)(
    "REQ-PLA-003: si quien lee el log se atrasa y vuelve, llegan todas las líneas pendientes, enteras y en orden, y al final %s",
    async (_, alMontarlo, texto) => {
      const { termino, stdout, stderr } = await correr(conUnModulo(alMontarlo), "atrasada");

      expect(termino).toEqual({ codigo: 1, senal: null });
      const escritas = lineas(stdout);
      expect(escritas.slice(0, -1).map((linea) => linea.paso)).toEqual(PASOS);
      expect(escritas.at(-1)).toMatchObject({ ...LINEA_COMUN, msg: texto });
      expect(stderr).toBe(AVISO);
      sinDatos(stdout);
    },
    PLAZO_DEL_TEST_MS,
  );

  it(
    "si quien lee el log se atrasa y vuelve, una salida cualquiera del proceso tampoco pierde líneas",
    async () => {
      const { termino, stdout, stderr } = await correr(conUnModulo(`${MUCHAS_LINEAS} process.exit(0);`), "atrasada");

      expect(termino).toEqual({ codigo: 0, senal: null });
      expect(lineas(stdout).map((linea) => linea.paso)).toEqual(PASOS);
      expect(stderr).toBe(AVISO);
    },
    PLAZO_DEL_TEST_MS,
  );

  it(
    "con 60.000 líneas pendientes y quien lee al día, al salir llegan todas",
    async () => {
      const alMontarlo = `${muchasLineas(MUCHISIMAS)} process.exit(0);`;
      const { termino, stdout, stderr } = await correr(conUnModulo(alMontarlo), "sana");

      expect(stderr).toBe(AVISO);
      expect(termino).toEqual({ codigo: 0, senal: null });
      const pasos = lineas(stdout).map((linea) => linea.paso);
      expect(pasos).toHaveLength(MUCHISIMAS);
      expect(pasos).toEqual(pasosHasta(MUCHISIMAS));
    },
    PLAZO_DEL_TEST_MS,
  );

  it.each(
    CON_MUCHAS_PENDIENTES.flatMap((caso) => [
      [caso[0], "no vuelve nunca", caso, "trabada", "EAGAIN"] as const,
      [caso[0], "se va mientras se lo espera", caso, "abandonada", "EPIPE"] as const,
    ]),
  )(
    "REQ-PLA-003: %s, con líneas pendientes y un lector que %s, va a la salida de error, que dice que se descartaron líneas, y sale con 1 en el plazo",
    async (_, __, [, alMontarlo, texto], lector, codigo) => {
      const { termino, tardo, stderr } = await correr(conUnModulo(alMontarlo), lector);

      expect(termino).toEqual({ codigo: 1, senal: null });
      expect(tardo).toBeLessThan(PLAZO_DE_SALIDA_MS + HOLGURA_MS);
      expect(stderr).toContain(`API: ${texto} `);
      expect(stderr).toContain(`"falloDelLog":{"clase":"Error","codigo":"${codigo}"`);
      const descartadas = Number(/API: se descartaron (\d+) líneas del log sin escribir\n/.exec(stderr)?.[1]);
      expect(descartadas, stderr).toBeGreaterThan(0);
      expect(descartadas).toBeLessThanOrEqual(CUANTAS);
      // Solo cuántas: nada de lo que decían.
      expect(stderr).not.toContain("antes de fallar");
      expect(stderr).not.toContain("ñ");
      sinDatos(stderr);
    },
    PLAZO_DEL_TEST_MS,
  );

  it.each(casos)(
    "con las dos salidas en un disco lleno, %s termina igual con 1",
    async (_, antes) => {
      const { termino } = await correr(antes, "llena", { stderr: "llena" });
      expect(termino).toEqual({ codigo: 1, senal: null });
    },
    PLAZO_DEL_TEST_MS,
  );
});

describe("el log de la API mientras corre", () => {
  it(
    "si quien lee se atrasa y vuelve, las líneas pendientes llegan sin esperar a que la API salga",
    async () => {
      const alMontarlo = `${MUCHAS_LINEAS} app.log.info("todas"); ${SEGUIR_CORRIENDO}`;
      const { termino, stdout, stderr } = await correr(conUnModulo(alMontarlo), "atrasada", {
        hasta: '"msg":"todas"}\n',
      });

      expect(termino).toEqual({ codigo: null, senal: "SIGKILL" });
      expect(lineas(stdout).map((linea) => linea.paso)).toEqual([...PASOS, undefined]);
      expect(stderr).toBe(AVISO);
    },
    PLAZO_DEL_TEST_MS,
  );

  it(
    "REQ-PLA-003: con el disco lleno, una línea cualquiera cierra la API con 1, y dice por qué",
    async () => {
      const alMontarlo = `app.log.info("Juana Inventada"); ${SEGUIR_CORRIENDO}`;
      const { termino, stderr } = await correr(conUnModulo(alMontarlo), "llena");

      expect(termino).toEqual({ codigo: 1, senal: null });
      expect(stderr).toContain("API: error sin atender: la api se cierra ");
      expect(stderr).toContain('"codigo":"ENOSPC"');
      expect(stderr).toContain("API: se descartaron 1 líneas del log sin escribir\n");
      sinDatos(stderr);
    },
    PLAZO_DEL_TEST_MS,
  );

  it(
    "REQ-PLA-003: si quien lee se va, la API sigue y lo dice una sola vez en ese momento, sin citar ninguna línea",
    async () => {
      const alMontarlo = `
        const { writeSync } = await import("node:fs");
        for (const paso of [1, 2, 3]) {
          app.log.info({ paso }, "Juana Inventada");
          await new Promise((listo) => setTimeout(listo, 50));
          writeSync(2, "sigue " + paso + "\\n");
        }
        process.exit(0);`;
      const { termino, stderr } = await correr(conUnModulo(alMontarlo), "cerrada");

      expect(termino).toEqual({ codigo: 0, senal: null });
      expect(stderr.split("\n")).toEqual([
        "API: ya nadie lee el log (EPIPE): lo que se escriba desde ahora se descarta",
        "sigue 1",
        "sigue 2",
        "sigue 3",
        "API: se descartaron 3 líneas del log sin escribir",
        "",
      ]);
    },
    PLAZO_DEL_TEST_MS,
  );
});

describe("el log de la API sin nadie que lea ninguna de las dos salidas", () => {
  it(
    "la API sigue: el aviso que nadie lee no la cierra",
    async () => {
      const alMontarlo = `
        for (const paso of [1, 2, 3]) {
          app.log.info({ paso }, "sin nadie");
          await new Promise((listo) => setTimeout(listo, 50));
        }
        process.exit(0);`;
      const { termino } = await correr(conUnModulo(alMontarlo), "cerrada", { stderr: "cerrada" });
      expect(termino).toEqual({ codigo: 0, senal: null });
    },
    PLAZO_DEL_TEST_MS,
  );
});

describe("las últimas líneas de la API con el log sano", () => {
  it(
    "REQ-PLA-003: el error del arranque deja su línea, sin perder las anteriores, y nada en la salida de error",
    async () => {
      const { termino, stdout, stderr } = await correr(conUnModulo(`${LINEAS_SIN_ESCRIBIR} throw ${ERROR};`), "sana");
      expect(termino).toEqual({ codigo: 1, senal: null });
      const anterior = { level: 30, time: expect.any(Number), proceso: "api", msg: "antes de fallar" };
      expect(lineas(stdout)).toEqual([
        { ...anterior, paso: 1 },
        { ...anterior, paso: 2 },
        { ...anterior, paso: 3 },
        { ...LINEA_COMUN, level: 50, msg: "la api no pudo arrancar" },
      ]);
      expect(stderr).toBe("");
      sinDatos(stdout);
    },
    PLAZO_DEL_TEST_MS,
  );

  it(
    "REQ-PLA-003: un error sin atender deja una sola línea, y nada en la salida de error",
    async () => {
      const { termino, stdout, stderr } = await correr(SIN_ATENDER, "sana");
      expect(termino).toEqual({ codigo: 1, senal: null });
      expect(lineas(stdout)).toEqual([
        { ...LINEA_COMUN, level: 60, origen: "uncaughtException", msg: "error sin atender: la api se cierra" },
      ]);
      expect(stderr).toBe("");
      sinDatos(stdout);
    },
    PLAZO_DEL_TEST_MS,
  );

  it(
    "el error del arranque respeta LOG_LEVEL: con fatal no deja su línea, y sale con 1",
    async () => {
      const { termino, stdout, stderr } = await correr(EN_EL_ARRANQUE, "sana", { nivel: "fatal" });
      expect(termino).toEqual({ codigo: 1, senal: null });
      expect(stdout + stderr).toBe("");
    },
    PLAZO_DEL_TEST_MS,
  );
});
