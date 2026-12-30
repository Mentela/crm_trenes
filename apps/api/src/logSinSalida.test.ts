// Las últimas líneas de la API cuando el log no se puede escribir (T1-636): el proceso real, con la salida estándar en un
// disco lleno (/dev/full) o sin nadie que la lea. No usa la base: el error lo provoca un módulo de más o la precarga.
import { type ChildProcess, spawn } from "node:child_process";
import { once } from "node:events";
import { closeSync, openSync } from "node:fs";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";

/**
 * Cuánto se espera a que el proceso termine solo. Es para reconocer al que no termina nunca, no para medir: con la máquina
 * cargada, cargar la API con tsx lleva muchos segundos.
 */
const PLAZO_DEL_PROCESO_MS = 90_000;
const PLAZO_DEL_TEST_MS = PLAZO_DEL_PROCESO_MS + 30_000;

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

/** «trabada»: hay quien la lea, pero no la está leyendo. */
type Salida = "sana" | "llena" | "cerrada" | "trabada";
const discoLleno = () => {
  const abierto = openSync("/dev/full", "w");
  abiertos.push(abierto);
  return abierto;
};

/** Corre la API hasta que termina, con `antes` cargado primero, y devuelve cómo salió y lo que escribió. */
async function correr(antes: string, stdout: Salida, { nivel = "info", stderr = "sana" as "sana" | "llena" } = {}) {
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
  if (stdout === "sana") proceso.stdout?.on("data", (parte: Buffer) => (escrito.stdout += parte.toString("utf8")));
  proceso.stderr?.on("data", (parte: Buffer) => (escrito.stderr += parte.toString("utf8")));
  // Sin esto, «close» no llega: queda lo que nadie leyó.
  if (stdout === "trabada") proceso.once("exit", () => proceso.stdout?.destroy());
  // Antes de que el proceso llegue a escribir: la primera línea ya no tiene quien la lea.
  if (stdout === "cerrada") proceso.stdout?.destroy();
  const limite = setTimeout(() => proceso.kill("SIGKILL"), PLAZO_DEL_PROCESO_MS);
  try {
    const [codigo, senal] = await once(proceso, "close");
    return { termino: { codigo, senal }, ...escrito };
  } finally {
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
// Más de una: la primera está escribiéndose y la otra espera. Al salir, pino reintenta sin fin la que espera.
const LINEAS_SIN_ESCRIBIR = `for (const paso of [1, 2, 3]) app.log.info({ paso }, "antes de fallar");`;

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

  it.each(casos)(
    "con las dos salidas en un disco lleno, %s termina igual con 1",
    async (_, antes) => {
      const { termino } = await correr(antes, "llena", { stderr: "llena" });
      expect(termino).toEqual({ codigo: 1, senal: null });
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
      const escritas = lineas(stdout);
      // Sin mirar el orden: las anteriores las escribe pino por su cuenta, y puede terminar después.
      expect(escritas).toHaveLength(4);
      expect(escritas).toEqual(
        expect.arrayContaining([
          { ...anterior, paso: 1 },
          { ...anterior, paso: 2 },
          { ...anterior, paso: 3 },
          { ...LINEA_COMUN, level: 50, msg: "la api no pudo arrancar" },
        ]),
      );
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
