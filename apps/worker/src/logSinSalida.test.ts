// Las últimas líneas del worker cuando el log no se puede escribir (T1-635; REQ-PLA-003): el proceso real, con la salida
// estándar en un disco lleno (/dev/full), sin nadie que la lea o con quien la lee atrasado. No usa la base: es una dirección
// que rechaza la conexión, o una que la acepta y no contesta. Los plazos y la cuenta de lo descartado los prueba
// @crm/observabilidad. Datos inventados.
import { execFileSync, spawn } from "node:child_process";
import { once } from "node:events";
import { closeSync, constants, mkdtempSync, openSync, readFileSync, rmSync } from "node:fs";
import { type AddressInfo, createServer, type Server, Socket } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import { text } from "node:stream/consumers";
import { PLAZO_DE_SALIDA_MS } from "@crm/observabilidad";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { AVISO_SIN_EXPORTACION } from "./configuracionDeExportacion.ts";
import { RAIZ_DEL_MONOREPO } from "./worker.ts";

const carpeta = path.resolve(import.meta.dirname, "..");
/** Es para reconocer al proceso que no termina nunca, no para medir. */
const PLAZO_DEL_PROCESO_MS = 45_000;
/** Desde la última señal hasta que el lector atrasado vuelve: menos que lo que el worker lo espera al salir (5 s). */
const ATRASO_DEL_LECTOR_MS = 500;
/** Lo que escribe la precarga en la salida de error cuando el worker ya atiende las señales. */
const AVISO = "por fallar\n";
/** Y cuando recibió la primera señal. */
const RECIBIDA = "recibida\n";

const RECHAZA = "postgres://nadie@127.0.0.1:1/nada";
let muda: Server;
let noContesta: string;
beforeAll(async () => {
  muda = createServer(() => {}).listen(0, "127.0.0.1");
  await once(muda, "listening");
  noContesta = `postgres://nadie@127.0.0.1:${(muda.address() as AddressInfo).port}/nada`;
});
afterAll(() => void muda.close());

/**
 * Una base que acepta la conexión y, recién cuando se le dice, rechaza todo lo que se le pide con un error que cita a una
 * persona. Con ese código la marca se da por ausente, y lo que falla es migrar.
 */
async function baseQueFalla() {
  let contestar!: () => void;
  const permiso = new Promise<void>((listo) => (contestar = listo));
  const mensaje = (tipo: string, cuerpo: Buffer) => {
    const largo = Buffer.alloc(4);
    largo.writeInt32BE(cuerpo.length + 4);
    return Buffer.concat([Buffer.from(tipo), largo, cuerpo]);
  };
  const lista = mensaje("Z", Buffer.from("I"));
  const adentro = Buffer.concat([mensaje("R", Buffer.alloc(4)), lista]);
  const campos = ["SERROR", "C42P01", "MJuana Inventada", "DKey (dni)=(99111222)", ""].join("\0");
  const rechazo = Buffer.concat([mensaje("E", Buffer.from(`${campos}\0`)), lista]);
  const servidor = createServer((conexion) => {
    conexion.on("error", () => {});
    conexion.once("data", async () => {
      await permiso;
      conexion.on("data", () => conexion.write(rechazo));
      conexion.write(adentro);
    });
  }).listen(0, "127.0.0.1");
  await once(servidor, "listening");
  const { port } = servidor.address() as AddressInfo;
  return { url: `postgres://nadie@127.0.0.1:${port}/nada`, contestar, cerrar: () => void servidor.close() };
}

/** Con esto el worker no avisa nada antes de conectarse: lo primero que escribe es lo que el test busca. */
const SIN_AVISOS = {
  DATABASE_URL_EXPORTACION: "postgres://crm_exportacion:clave@127.0.0.1:1/nada",
  ARCHIVOS_S3_BUCKET: "crm-archivos",
};

const FALLAR = `throw Object.assign(new RangeError("Juana Inventada"), { detail: "Key (dni)=(99111222)" });`;
/**
 * Corre `hacer` cuando el worker ya instaló todos sus manejadores y se está conectando a la base. Una sola vez: con el comando
 * `tsx`, el mismo módulo se carga dos veces.
 */
const alAtenderSenales = (hacer: string) => `
  import { writeSync } from "node:fs";
  let atiende = false;
  process.on("newListener", (evento) => {
    if (evento === "unhandledRejection") atiende = true;
    if (evento !== "SIGINT" || !atiende || globalThis.yaCorrio) return;
    globalThis.yaCorrio = true;
    process.nextTick(() => { ${hacer} });
  });
  const avisar = (texto) => writeSync(2, texto);`;
/**
 * Llena la tubería, que nadie lee todavía: desde ahí, todo lo que escribe el worker queda pendiente. Solo en el hilo principal:
 * `tsx` compila en otro hilo lo que no tiene en su caché, y ahí también se carga esto, pero no hay salida que llenar.
 */
const CON_LA_SALIDA_OCUPADA = `
  import { writeSync as escribirEnLaSalida } from "node:fs";
  import { isMainThread } from "node:worker_threads";
  const salida = process.stdout.fd;
  for (const cuantos of isMainThread ? [1024, 1] : []) {
    try { for (;;) escribirEnLaSalida(salida, "\\n".repeat(cuantos)); } catch (error) { if (error.code !== "EAGAIN") throw error; }
  }`;

/**
 * Una tubería con nombre para la salida estándar. De la que arma `spawn`, Node lee un poco aunque el test no haya pedido nada,
 * y no se sabe cuánto queda ocupado.
 */
function crearTuberia() {
  const suya = mkdtempSync(path.join(tmpdir(), "crm-tuberia-"));
  try {
    const ruta = path.join(suya, "log");
    execFileSync("mkfifo", [ruta]);
    const lectura = openSync(ruta, constants.O_RDONLY | constants.O_NONBLOCK);
    return { lectura, escritura: openSync(ruta, constants.O_WRONLY) };
  } finally {
    rmSync(suya, { recursive: true });
  }
}

/** «atrasada»: empieza a leer un rato después de la última señal. «abandonada»: a ese rato, se va sin haber leído. */
type Salida = "sana" | "llena" | "cerrada" | "atrasada" | "abandonada";
type Opciones = {
  entorno?: Record<string, string>;
  /** Un módulo que se carga antes que el worker. */
  antes?: string;
  /** Se mandan de a una: la primera con el `AVISO`, la segunda cuando el proceso dice que recibió la primera. */
  senales?: NodeJS.Signals[];
  /** Lo que se hace cuando el proceso dice que recibió la última. */
  alRecibirlas?: () => void;
  /** Lo levanta con el script `start` del paquete, como en producción. */
  conStart?: boolean;
};

async function correr(
  stdout: Salida,
  { entorno = {}, antes, senales = [], alRecibirlas, conStart = false }: Opciones = {},
) {
  const heredado = Object.fromEntries(
    Object.entries(process.env).filter(
      ([nombre]) => !/^(DATABASE_URL|ARCHIVOS_|WORKER_|CONCESION_|NODE_ENV)/.test(nombre),
    ),
  );
  const precarga = antes ? `--import=data:text/javascript,${encodeURIComponent(antes)}` : "";
  const { scripts } = JSON.parse(readFileSync(path.join(carpeta, "package.json"), "utf8"));
  const [programa, ...argumentos] = conStart
    ? (scripts.start as string).split(" ")
    : ["node", "--import", "tsx", ...(precarga ? [precarga] : []), "src/principal.ts"];
  const conTuberia = stdout === "atrasada" || stdout === "abandonada";
  const tuberia = conTuberia ? crearTuberia() : undefined;
  const destino = tuberia?.escritura ?? (stdout === "llena" ? openSync("/dev/full", "w") : undefined);
  const proceso = spawn(programa as string, argumentos, {
    cwd: carpeta,
    env: {
      ...heredado,
      // Lo que pnpm agrega al correr un script, y el mismo Node que corre los tests.
      PATH: [path.dirname(process.execPath), path.join(RAIZ_DEL_MONOREPO, "node_modules/.bin"), process.env.PATH].join(
        ":",
      ),
      NODE_ENV: "development",
      LOG_LEVEL: "info",
      DATABASE_URL: RECHAZA,
      ...(conStart && precarga ? { NODE_OPTIONS: precarga } : {}),
      ...entorno,
    },
    stdio: ["ignore", destino ?? "pipe", "pipe"],
  });
  if (destino !== undefined) closeSync(destino);
  let leido: Promise<string> | undefined;
  const leer = () => {
    if (tuberia) leido ??= text(new Socket({ fd: tuberia.lectura, readable: true, writable: false }));
    else if (proceso.stdout) leido ??= text(proceso.stdout);
    return leido;
  };
  if (stdout === "sana") leer();
  // Antes de que el proceso llegue a escribir: la primera línea ya no tiene quien la lea.
  if (stdout === "cerrada") proceso.stdout?.destroy();
  let seFue = false;
  const irse = () => {
    if (!seFue && tuberia) closeSync(tuberia.lectura);
    seFue = true;
  };
  let atraso: NodeJS.Timeout | undefined;
  const quedan = [...senales];
  let ultimaSenal = Number.NaN;
  const alAvisar = () => {
    const senal = quedan.shift();
    if (senal) {
      proceso.kill(senal);
      ultimaSenal = performance.now();
    } else if (senales.length) alRecibirlas?.();
    if (!quedan.length) atraso ??= setTimeout(stdout === "atrasada" ? leer : irse, ATRASO_DEL_LECTOR_MS);
  };
  const porVenir = [AVISO, ...senales.map(() => RECIBIDA)];
  let stderr = "";
  proceso.stderr?.setEncoding("utf8").on("data", (parte: string) => {
    stderr += parte;
    while (porVenir[0] && stderr.includes(porVenir[0])) {
      porVenir.shift();
      alAvisar();
    }
  });
  const limite = setTimeout(() => proceso.kill("SIGKILL"), PLAZO_DEL_PROCESO_MS);
  try {
    const [codigo, senal] = await once(proceso, "close");
    /** Desde la última señal hasta que el proceso terminó. */
    const demora = performance.now() - ultimaSenal;
    const lector = stdout === "atrasada" || stdout === "sana" ? leer() : undefined;
    return { termino: { codigo, senal }, stdout: (await lector) ?? "", stderr, demora };
  } finally {
    clearTimeout(atraso);
    clearTimeout(limite);
    if (stdout === "abandonada") irse();
  }
}

const lineas = (texto: string) =>
  texto
    .split("\n")
    .filter(Boolean)
    .map((linea) => JSON.parse(linea));
/** Lo que quedó en la salida de error de una última línea que no se pudo escribir en el log. */
function enLaDeError(stderr: string, texto: string) {
  const comienzo = `Worker: ${texto} {`;
  const linea = stderr.split("\n").find((una) => una.startsWith(comienzo));
  expect(linea, stderr).toBeDefined();
  return JSON.parse(linea?.slice(comienzo.length - 1) ?? "{}");
}
function sinDatos(texto: string) {
  for (const dato of ["Juana", "99111222"]) expect(texto).not.toContain(dato);
}

const comun = { time: expect.any(Number), proceso: "worker" };
const AVISO_DEL_ARRANQUE = { ...comun, level: 40, msg: AVISO_SIN_EXPORTACION };
const APAGANDO = { ...comun, level: 30, senal: "SIGTERM", msg: "apagando: se termina el trabajo en curso" };
const SEGUNDA = "segunda señal: salida inmediata sin esperar el trabajo en curso";
const SIN_ATENDER = "error sin atender: el worker se cierra";
const RESUMEN = { clase: "RangeError", pila: expect.any(Array) };
const DEL_LOG = (codigo: string) => ({ clase: "Error", codigo, pila: expect.any(Array) });
/** El texto de `MarcaNoAdmitida` cuando la base no contesta (marcaDeProduccion.ts). */
const sinRespuesta = (falla: string) =>
  `El worker no arranca: no se pudo leer la marca datos_de_prueba.marca (${falla}). No quiere decir que la marca falte: ` +
  "no la crees ni la cambies por este error. Revisá que la base responda, que nadie tenga bloqueada la tabla y la conexión " +
  "(DATABASE_URL_WORKER o, si falta, DATABASE_URL).";

// Cada test tiene su proceso, y casi todo es esperarlo.
describe.concurrent("el arranque del worker que falla", () => {
  it("con el log sano deja las líneas de siempre, y nada en la salida de error", async () => {
    const { termino, stdout, stderr } = await correr("sana");
    expect(termino).toEqual({ codigo: 1, senal: null });
    expect(lineas(stdout)).toEqual([
      AVISO_DEL_ARRANQUE,
      { ...comun, level: 50, motivo: "sin-respuesta", msg: sinRespuesta("ECONNREFUSED") },
    ]);
    expect(stderr).toBe("");
  });

  it.each([
    ["en un disco lleno", "llena", "ENOSPC"],
    ["sin nadie que la lea", "cerrada", "EPIPE"],
  ] as const)(
    "REQ-PLA-003: si la base no contesta, con la salida estándar %s, lo dice por la de error y sale con 1",
    async (_, stdout, codigo) => {
      const { termino, stderr } = await correr(stdout, { entorno: { ...SIN_AVISOS, DATABASE_URL: noContesta } });
      expect(termino).toEqual({ codigo: 1, senal: null });
      expect(enLaDeError(stderr, sinRespuesta("sin respuesta a tiempo"))).toEqual({
        motivo: "sin-respuesta",
        falloDelLog: DEL_LOG(codigo),
      });
      expect(stderr).not.toContain("se descartaron");
    },
  );

  it("REQ-PLA-003: si el aviso de configuración quedó sin escribir por el disco lleno, sale con 1 y dice por qué", async () => {
    const { termino, stderr } = await correr("llena", { entorno: { DATABASE_URL: noContesta } });
    expect(termino).toEqual({ codigo: 1, senal: null });
    expect(enLaDeError(stderr, SIN_ATENDER)).toEqual({
      falla: DEL_LOG("ENOSPC"),
      origen: "uncaughtException",
      falloDelLog: DEL_LOG("ENOSPC"),
    });
    expect(stderr).toContain("Worker: se descartaron 1 líneas del log sin escribir\n");
  });

  it("REQ-PLA-003: si el aviso quedó sin escribir porque nadie lee, lo dice y sigue; al fallar, sale con 1 y dice por qué", async () => {
    const { termino, stderr } = await correr("cerrada");
    expect(termino).toEqual({ codigo: 1, senal: null });
    expect(stderr).toContain("Worker: ya nadie lee el log (EPIPE): lo que se escriba desde ahora se descarta\n");
    expect(enLaDeError(stderr, sinRespuesta("ECONNREFUSED"))).toEqual({
      motivo: "sin-respuesta",
      falloDelLog: DEL_LOG("EPIPE"),
    });
    expect(stderr).toContain("Worker: se descartaron 1 líneas del log sin escribir\n");
  });
});

describe.concurrent("un cierre con quien lee el log atrasado", () => {
  const antes = `${CON_LA_SALIDA_OCUPADA} ${alAtenderSenales(`avisar(${JSON.stringify(AVISO)}); ${FALLAR}`)}`;

  it("REQ-PLA-003: si vuelve, llega lo pendiente, y al final el error; nada en la salida de error", async () => {
    const { termino, stdout, stderr } = await correr("atrasada", { antes });
    expect(termino).toEqual({ codigo: 1, senal: null });
    expect(lineas(stdout)).toEqual([
      AVISO_DEL_ARRANQUE,
      { ...comun, level: 60, falla: RESUMEN, origen: "uncaughtException", msg: SIN_ATENDER },
    ]);
    expect(stderr).toBe(AVISO);
    sinDatos(stdout);
  });

  it("REQ-PLA-003: si se va, el error sale por la de error, que dice cuántas líneas se descartaron, y sale con 1", async () => {
    const { termino, stderr } = await correr("abandonada", { antes });
    expect(termino).toEqual({ codigo: 1, senal: null });
    expect(enLaDeError(stderr, SIN_ATENDER)).toEqual({
      falla: RESUMEN,
      origen: "uncaughtException",
      falloDelLog: DEL_LOG("EPIPE"),
    });
    expect(stderr).toContain("Worker: se descartaron 1 líneas del log sin escribir\n");
    expect(stderr).not.toContain("exportacion.completa");
    sinDatos(stderr);
  });

  it("si vuelve, una salida cualquiera del proceso tampoco pierde lo pendiente", async () => {
    const { termino, stdout, stderr } = await correr("atrasada", {
      antes: `${CON_LA_SALIDA_OCUPADA} ${alAtenderSenales(`avisar(${JSON.stringify(AVISO)}); process.exit(0);`)}`,
    });
    expect(termino).toEqual({ codigo: 0, senal: null });
    expect(lineas(stdout)).toEqual([AVISO_DEL_ARRANQUE]);
    expect(stderr).toBe(AVISO);
  });

  it("REQ-PLA-003: con el script start, una señal mientras espera a quien lee no corta la espera ni pierde la causa", async () => {
    const { termino, stdout } = await correr("atrasada", { antes, senales: ["SIGTERM"], conStart: true });
    expect(termino).toEqual({ codigo: 1, senal: null });
    expect(lineas(stdout)).toEqual([
      AVISO_DEL_ARRANQUE,
      { ...comun, level: 60, falla: RESUMEN, origen: "uncaughtException", msg: SIN_ATENDER },
    ]);
  });
});

/** Avisa cuando el worker ya atiende las señales, y cuando recibió el SIGTERM. */
const AVISA_LAS_SENALES = alAtenderSenales(
  `process.on("SIGTERM", () => avisar(${JSON.stringify(RECIBIDA)})); avisar(${JSON.stringify(AVISO)});`,
);

// Con el `start` del paquete, como en producción. El cierre es lento porque espera al arranque, y la base no contesta.
describe.concurrent("dos señales seguidas durante un cierre lento, con el script start", () => {
  const senales: NodeJS.Signals[] = ["SIGTERM", "SIGINT"];
  const opciones = () => ({ entorno: { DATABASE_URL: noContesta }, senales, conStart: true });
  const LINEAS = [AVISO_DEL_ARRANQUE, APAGANDO, { ...comun, level: 40, senal: "SIGINT", msg: SEGUNDA }];

  it("REQ-PLA-003: con el log sano, sale enseguida con 1, y lo último que queda es la segunda señal", async () => {
    const { termino, stdout, stderr, demora } = await correr("sana", { ...opciones(), antes: AVISA_LAS_SENALES });
    expect(termino).toEqual({ codigo: 1, senal: null });
    expect(lineas(stdout)).toEqual(LINEAS);
    expect(stderr).toBe(AVISO + RECIBIDA);
    expect(demora).toBeLessThan(PLAZO_DE_SALIDA_MS);
  });

  it("REQ-PLA-003: con quien lee el log atrasado, llega lo pendiente, y al final la segunda señal", async () => {
    const { termino, stdout, stderr, demora } = await correr("atrasada", {
      ...opciones(),
      antes: `${CON_LA_SALIDA_OCUPADA} ${AVISA_LAS_SENALES}`,
    });
    expect(termino).toEqual({ codigo: 1, senal: null });
    expect(lineas(stdout)).toEqual(LINEAS);
    expect(stderr).toBe(AVISO + RECIBIDA);
    expect(demora).toBeLessThan(ATRASO_DEL_LECTOR_MS + PLAZO_DE_SALIDA_MS);
  });

  it("REQ-PLA-003: si quien lee se va, lo dice por la salida de error, con cuántas líneas se descartaron", async () => {
    const { termino, stderr, demora } = await correr("abandonada", {
      ...opciones(),
      antes: `${CON_LA_SALIDA_OCUPADA} ${AVISA_LAS_SENALES}`,
    });
    expect(termino).toEqual({ codigo: 1, senal: null });
    expect(enLaDeError(stderr, SEGUNDA)).toEqual({ senal: "SIGINT", falloDelLog: DEL_LOG("EPIPE") });
    expect(stderr).toContain("Worker: se descartaron 2 líneas del log sin escribir\n");
    expect(demora).toBeLessThan(ATRASO_DEL_LECTOR_MS + PLAZO_DE_SALIDA_MS);
  });
});

describe.concurrent("un arranque que falla cuando el worker ya se está apagando", () => {
  const NO_ARRANCO = "el worker no pudo arrancar";
  const FALLA = { clase: "DatabaseError", codigo: "42P01", pila: expect.any(Array) };
  async function correrlo(stdout: Salida) {
    const base = await baseQueFalla();
    try {
      return await correr(stdout, {
        entorno: { DATABASE_URL: base.url, DATABASE_URL_MIGRACION: base.url },
        antes: AVISA_LAS_SENALES,
        senales: ["SIGTERM"],
        alRecibirlas: base.contestar,
        conStart: true,
      });
    } finally {
      base.cerrar();
    }
  }

  it("REQ-PLA-003: sale con 1, y lo último que queda es por qué falló, sin lo que dijo la base", async () => {
    const { termino, stdout, stderr } = await correrlo("sana");
    expect(termino).toEqual({ codigo: 1, senal: null });
    expect(lineas(stdout)).toEqual([
      AVISO_DEL_ARRANQUE,
      APAGANDO,
      { ...comun, level: 50, falla: FALLA, msg: NO_ARRANCO },
    ]);
    expect(stderr).toBe(AVISO + RECIBIDA);
    sinDatos(stdout);
  });

  it("REQ-PLA-003: sin nadie que lea el log, lo mismo va a la salida de error, y sale con 1", async () => {
    const { termino, stderr } = await correrlo("cerrada");
    expect(termino).toEqual({ codigo: 1, senal: null });
    expect(enLaDeError(stderr, NO_ARRANCO)).toEqual({ falla: FALLA, falloDelLog: DEL_LOG("EPIPE") });
    sinDatos(stderr);
  });
});
