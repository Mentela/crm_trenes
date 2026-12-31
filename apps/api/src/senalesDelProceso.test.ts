// Las señales que recibe la API y lo último que dice (T1-655; REQ-PLA-003): el proceso real, con el `start` del paquete, que
// es el comando de producción. La salida estándar está sana, o la lee alguien que se atrasa o que se va. La primera señal de
// los cierres lentos encuentra un pedido a medio mandar, que la API espera. Lo mismo del worker está en
// apps/worker/src/logSinSalida.test.ts. Datos inventados.
import { execFileSync, spawn } from "node:child_process";
import { once } from "node:events";
import { closeSync, constants, mkdtempSync, openSync, readFileSync, rmSync } from "node:fs";
import { type AddressInfo, connect, createServer, Socket } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import { text } from "node:stream/consumers";
import { type BaseDePrueba, crearBaseDePrueba } from "@crm/db/pruebas";
import { PLAZO_DE_SALIDA_MS } from "@crm/observabilidad";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { RAIZ_DEL_MONOREPO } from "./arranque.ts";

const carpeta = path.resolve(import.meta.dirname, "..");
/** Es para reconocer al proceso que no termina nunca, no para medir: con la máquina cargada, cargar la API lleva segundos. */
const PLAZO_DEL_PROCESO_MS = 90_000;
const PLAZO_DEL_TEST_MS = PLAZO_DEL_PROCESO_MS + 30_000;
/** Desde la última señal hasta que el lector atrasado vuelve: menos que lo que la API lo espera al salir. */
const ATRASO_DEL_LECTOR_MS = 500;
/** Lo que se le perdona a la máquina cargada. */
const HOLGURA_MS = 10_000;
/** El tope de los pedidos en curso en los tests de dos señales: si la segunda no cortara la espera, se notaría. */
const APAGADO_LARGO_MS = 60_000;

/** Lo que escribe la precarga en la salida de error: empieza el arranque, la API atiende, y recibió una señal. */
const ARRANCANDO = "arrancando\n";
const ESCUCHA = /escucha (\d+)\n/;
const RECIBIDA = "recibida\n";

let base: BaseDePrueba;
beforeAll(async () => {
  base = await crearBaseDePrueba();
  await base.migrar(RAIZ_DEL_MONOREPO);
}, 120_000);
afterAll(() => base?.cerrar());

/**
 * Un servidor delante de la base que acepta la conexión y no contesta nada hasta `seguir`. Desde ahí la une con la base de
 * verdad o, con `falla`, rechaza todo lo que se le pide con un error que cita a una persona.
 */
async function baseDemorada({ falla = false } = {}) {
  let seguir!: () => void;
  const permiso = new Promise<void>((listo) => (seguir = listo));
  const mensaje = (tipo: string, cuerpo: Buffer) => {
    const largo = Buffer.alloc(4);
    largo.writeInt32BE(cuerpo.length + 4);
    return Buffer.concat([Buffer.from(tipo), largo, cuerpo]);
  };
  const lista = mensaje("Z", Buffer.from("I"));
  const campos = ["SERROR", "C42P01", "MJuana Inventada", "DKey (dni)=(99111222)", ""].join("\0");
  const rechazo = Buffer.concat([mensaje("E", Buffer.from(`${campos}\0`)), lista]);
  const real = new URL(base.urlApp);
  const servidor = createServer((conexion) => {
    conexion.on("error", () => {});
    conexion.once("data", async (saludo) => {
      conexion.pause();
      await permiso;
      if (falla) {
        conexion.on("data", () => conexion.write(rechazo));
        conexion.write(Buffer.concat([mensaje("R", Buffer.alloc(4)), lista]));
        conexion.resume();
        return;
      }
      const destino = connect(Number(real.port || 5432), real.hostname);
      destino.on("error", () => conexion.destroy());
      conexion.on("close", () => destino.destroy());
      destino.write(saludo);
      conexion.pipe(destino).pipe(conexion);
    });
  }).listen(0, "127.0.0.1");
  await once(servidor, "listening");
  const url = new URL(base.urlApp);
  url.hostname = "127.0.0.1";
  url.port = String((servidor.address() as AddressInfo).port);
  return { url: url.href, seguir, cerrar: () => void servidor.close() };
}

/**
 * Avisa por la salida de error, sin pasar por el log. Una sola vez y solo en el proceso de la API: el comando `tsx` la carga
 * también en el suyo, donde nadie atiende los errores. `alArrancar` corre cuando la API ya instaló sus manejadores y está
 * esperando a la base.
 */
const avisos = (alArrancar = "") => `
  import { writeSync } from "node:fs";
  import net from "node:net";
  const avisar = (texto) => writeSync(2, texto);
  let atiende = false;
  process.on("newListener", (evento) => {
    if (evento !== "unhandledRejection" || atiende) return;
    atiende = true;
    process.nextTick(() => { avisar(${JSON.stringify(ARRANCANDO)}); ${alArrancar} });
  });
  let senales = false;
  process.on("newListener", (evento, manejador) => {
    if (evento !== "SIGINT" || !atiende || senales) return;
    senales = true;
    for (const senal of ["SIGTERM", "SIGINT"]) process.prependListener(senal, () => avisar(${JSON.stringify(RECIBIDA)}));
    if (escucha) avisar(escucha);
  });
  let escucha;
  const { listen } = net.Server.prototype;
  net.Server.prototype.listen = function (...argumentos) {
    this.once("listening", () => {
      const puerto = this.address()?.port;
      if (puerto) escucha = "escucha " + puerto + "\\n";
      if (escucha && senales) avisar(escucha);
    });
    return listen.apply(this, argumentos);
  };`;
/**
 * Llena la tubería, que nadie lee todavía: desde ahí, todo lo que escribe la API queda pendiente. Solo en el hilo principal:
 * `tsx` compila en otro hilo lo que no tiene en su caché, y ahí también se carga esto, pero no hay salida que llenar.
 */
const CON_LA_SALIDA_OCUPADA = `
  import { writeSync as escribirEnLaSalida } from "node:fs";
  import { isMainThread } from "node:worker_threads";
  const salida = isMainThread ? process.stdout.fd : undefined;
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
type Salida = "sana" | "atrasada" | "abandonada";
type Opciones = {
  entorno?: Record<string, string>;
  /** Lo que hace la precarga cuando la API empieza a arrancar. */
  alArrancar?: string;
  /** Cuándo va la primera señal: apenas empieza el arranque, o con la API atendiendo y un pedido a medio mandar. */
  desde: "el arranque" | "un pedido en curso";
  /** La segunda se manda cuando la API dice que recibió la primera. */
  senales: NodeJS.Signals[];
  /** Lo que se hace cuando la API dice que recibió la última. */
  alRecibirlas?: () => void;
};

async function correr(stdout: Salida, { entorno = {}, alArrancar, desde, senales, alRecibirlas }: Opciones) {
  const heredado = Object.fromEntries(
    Object.entries(process.env).filter(([nombre]) => !/^(DATABASE_URL|API_|NODE_ENV)/.test(nombre)),
  );
  const precarga = `${stdout === "sana" ? "" : CON_LA_SALIDA_OCUPADA} ${avisos(alArrancar)}`;
  const { scripts } = JSON.parse(readFileSync(path.join(carpeta, "package.json"), "utf8"));
  const [programa, ...argumentos] = (scripts.start as string).split(" ");
  const tuberia = stdout === "sana" ? undefined : crearTuberia();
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
      PUERTO_API: "0",
      HOST_API: "127.0.0.1",
      DATABASE_URL: base.urlApp,
      DATABASE_URL_MIGRACION: base.url,
      NODE_OPTIONS: `--import=data:text/javascript,${encodeURIComponent(precarga)}`,
      ...entorno,
    },
    stdio: ["ignore", tuberia?.escritura ?? "pipe", "pipe"],
  });
  if (tuberia) closeSync(tuberia.escritura);
  let leido: Promise<string> | undefined;
  const leer = () => {
    if (tuberia) leido ??= text(new Socket({ fd: tuberia.lectura, readable: true, writable: false }));
    else if (proceso.stdout) leido ??= text(proceso.stdout);
    return leido;
  };
  if (stdout === "sana") leer();
  let seFue = false;
  const irse = () => {
    if (!seFue && tuberia) closeSync(tuberia.lectura);
    seFue = true;
  };
  let atraso: NodeJS.Timeout | undefined;
  let pedido: Socket | undefined;
  let ultimaSenal = Number.NaN;
  let ultimaRecibida = Number.NaN;
  const quedan = [...senales];
  const mandar = () => {
    const senal = quedan.shift();
    if (senal) {
      proceso.kill(senal);
      ultimaSenal = performance.now();
    } else {
      ultimaRecibida = performance.now();
      alRecibirlas?.();
    }
    if (!quedan.length) atraso ??= setTimeout(stdout === "atrasada" ? leer : irse, ATRASO_DEL_LECTOR_MS);
  };
  /** Las cabeceras a medio mandar: para la API es un pedido en curso, y no cierra hasta que termine o venza el tope. */
  const pedirAMedias = async (puerto: number) => {
    pedido = connect(puerto, "127.0.0.1").on("error", () => {});
    await once(pedido, "connect");
    pedido.write("GET /salud HTTP/1.1\r\nHost: prueba\r\n");
    // Atendido por la misma API: cuando contesta este, ya leyó lo del otro, que llegó antes.
    await fetch(`http://127.0.0.1:${puerto}/api/openapi.json`, { headers: { connection: "close" } }).then((r) =>
      r.text(),
    );
    mandar();
  };
  const porVenir: [RegExp | string, (puerto: number) => void][] = [
    desde === "el arranque" ? [ARRANCANDO, mandar] : [ESCUCHA, (puerto) => void pedirAMedias(puerto)],
    ...senales.map((): [string, () => void] => [RECIBIDA, mandar]),
  ];
  let stderr = "";
  let vistos = 0;
  proceso.stderr?.setEncoding("utf8").on("data", (parte: string) => {
    stderr += parte;
    for (;;) {
      const [marca, hacer] = porVenir[0] ?? [];
      const resto = stderr.slice(vistos);
      const encontrado = marca === undefined ? undefined : resto.match(marca);
      if (!encontrado || !hacer) return;
      vistos += (encontrado.index ?? 0) + encontrado[0].length;
      porVenir.shift();
      hacer(Number(encontrado[1]));
    }
  });
  const limite = setTimeout(() => proceso.kill("SIGKILL"), PLAZO_DEL_PROCESO_MS);
  try {
    const [codigo, senal] = await once(proceso, "close");
    /** Desde la última señal hasta que el proceso terminó. */
    const demora = performance.now() - ultimaSenal;
    /**
     * Lo mismo, desde que la API dijo que la recibió: para los topes. Mientras carga, no atiende señales, y con la máquina
     * ocupada eso solo lleva más que el tope que se mide.
     */
    const demoraDesdeRecibida = performance.now() - ultimaRecibida;
    const lector = stdout === "abandonada" ? undefined : leer();
    return { termino: { codigo, senal }, stdout: (await lector) ?? "", stderr, demora, demoraDesdeRecibida };
  } finally {
    clearTimeout(atraso);
    clearTimeout(limite);
    pedido?.destroy();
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
  const comienzo = `API: ${texto} {`;
  const linea = stderr.split("\n").find((una) => una.startsWith(comienzo));
  expect(linea, stderr).toBeDefined();
  return JSON.parse(linea?.slice(comienzo.length - 1) ?? "{}");
}
function sinDatos(texto: string) {
  for (const dato of ["Juana", "99111222"]) expect(texto).not.toContain(dato);
}

const comun = { time: expect.any(Number), proceso: "api" };
const ESCUCHANDO = { ...comun, level: 30, url: expect.any(String), msg: "api escuchando" };
const APAGANDO = { ...comun, level: 30, senal: "SIGTERM", msg: "apagando: se terminan los requests en curso" };
const TEXTO_DE_LA_SEGUNDA = "segunda señal: salida inmediata sin esperar los requests en curso";
const SEGUNDA = { ...comun, level: 40, senal: "SIGINT", msg: TEXTO_DE_LA_SEGUNDA };
const SIN_PROLIJIDAD = "el apagado no terminó prolijo";
const NO_ARRANCO = "la api no pudo arrancar";
const SIN_ATENDER = "error sin atender: la api se cierra";
const falla = (clase: string, codigo?: string) => ({ clase, ...(codigo && { codigo }), pila: expect.any(Array) });

// Técnico 9.2.2; ADR 0008: la segunda señal no espera más. Por qué se cerró tiene que quedar.
describe.concurrent("dos señales seguidas durante un cierre lento, con el script start", () => {
  const opciones: Opciones = {
    entorno: { API_APAGADO_MS: String(APAGADO_LARGO_MS) },
    desde: "un pedido en curso",
    senales: ["SIGTERM", "SIGINT"],
  };

  it(
    "REQ-PLA-003: con el log sano, sale enseguida con 1, y lo último que queda es la segunda señal",
    async () => {
      const { termino, stdout, stderr, demoraDesdeRecibida } = await correr("sana", opciones);
      expect(termino).toEqual({ codigo: 1, senal: null });
      expect(lineas(stdout).slice(-2)).toEqual([APAGANDO, SEGUNDA]);
      expect(stderr.replace(ESCUCHA, "")).toBe(ARRANCANDO + RECIBIDA + RECIBIDA);
      expect(demoraDesdeRecibida).toBeLessThan(HOLGURA_MS);
    },
    PLAZO_DEL_TEST_MS,
  );

  it(
    "REQ-PLA-003: con quien lee el log atrasado, llega todo lo pendiente, y al final la segunda señal",
    async () => {
      const { termino, stdout, stderr, demoraDesdeRecibida } = await correr("atrasada", opciones);
      expect(termino).toEqual({ codigo: 1, senal: null });
      const escritas = lineas(stdout);
      expect(escritas).toContainEqual(ESCUCHANDO);
      expect(escritas.slice(-2)).toEqual([APAGANDO, SEGUNDA]);
      expect(stderr.replace(ESCUCHA, "")).toBe(ARRANCANDO + RECIBIDA + RECIBIDA);
      expect(demoraDesdeRecibida).toBeLessThan(ATRASO_DEL_LECTOR_MS + PLAZO_DE_SALIDA_MS + HOLGURA_MS);
    },
    PLAZO_DEL_TEST_MS,
  );

  it(
    "REQ-PLA-003: otra señal más, mientras espera a quien lee el log, no corta la espera ni pierde la causa",
    async () => {
      const { termino, stdout } = await correr("atrasada", { ...opciones, senales: ["SIGTERM", "SIGINT", "SIGTERM"] });
      expect(termino).toEqual({ codigo: 1, senal: null });
      expect(lineas(stdout).slice(-2)).toEqual([APAGANDO, SEGUNDA]);
    },
    PLAZO_DEL_TEST_MS,
  );

  it(
    "REQ-PLA-003: si quien lee se va, lo dice por la salida de error, con cuántas líneas se descartaron, y sale con 1",
    async () => {
      const { termino, stderr, demoraDesdeRecibida } = await correr("abandonada", opciones);
      expect(termino).toEqual({ codigo: 1, senal: null });
      expect(enLaDeError(stderr, TEXTO_DE_LA_SEGUNDA)).toEqual({
        senal: "SIGINT",
        falloDelLog: falla("Error", "EPIPE"),
      });
      expect(stderr).toMatch(/API: se descartaron \d+ líneas del log sin escribir\n/);
      expect(demoraDesdeRecibida).toBeLessThan(ATRASO_DEL_LECTOR_MS + PLAZO_DE_SALIDA_MS + HOLGURA_MS);
    },
    PLAZO_DEL_TEST_MS,
  );
});

describe.concurrent("una sola señal, con el script start", () => {
  it(
    "REQ-PLA-003: si el pedido en curso no termina en API_APAGADO_MS y nadie lee el log, dice por qué y sale con 1 en su plazo",
    async () => {
      const { termino, stderr, demora, demoraDesdeRecibida } = await correr("abandonada", {
        entorno: { API_APAGADO_MS: "1500" },
        desde: "un pedido en curso",
        senales: ["SIGTERM"],
      });
      expect(termino).toEqual({ codigo: 1, senal: null });
      expect(enLaDeError(stderr, SIN_PROLIJIDAD)).toEqual({
        falla: falla("ApagadoVencido"),
        falloDelLog: falla("Error", "EPIPE"),
      });
      expect(demora).toBeGreaterThanOrEqual(1_400);
      expect(demoraDesdeRecibida).toBeLessThan(1_500 + PLAZO_DE_SALIDA_MS + HOLGURA_MS);
    },
    PLAZO_DEL_TEST_MS,
  );

  it(
    "REQ-PLA-003: mientras la API espera a quien lee para escribir una falla, no corta la espera ni pierde la causa",
    async () => {
      const { termino, stdout } = await correr("atrasada", {
        alArrancar: `throw Object.assign(new RangeError("Juana Inventada"), { detail: "Key (dni)=(99111222)" });`,
        desde: "el arranque",
        senales: ["SIGTERM"],
      });
      expect(termino).toEqual({ codigo: 1, senal: null });
      expect(lineas(stdout)).toEqual([
        { ...comun, level: 60, falla: falla("RangeError"), origen: "uncaughtException", msg: SIN_ATENDER },
      ]);
      sinDatos(stdout);
    },
    PLAZO_DEL_TEST_MS,
  );
});

// De a uno: cada proceso carga la API entera mientras le llega la señal, y varios a la vez se demoran entre sí.
describe("una señal durante el arranque, con el script start", () => {
  async function correrlo(opciones: { falla?: boolean; seguir?: boolean; entorno?: Record<string, string> }) {
    const demorada = await baseDemorada(opciones);
    try {
      return await correr("sana", {
        entorno: {
          DATABASE_URL: demorada.url,
          DATABASE_URL_MIGRACION: opciones.falla ? demorada.url : base.url,
          ...opciones.entorno,
        },
        desde: "el arranque",
        senales: ["SIGTERM"],
        ...(opciones.seguir === false ? {} : { alRecibirlas: demorada.seguir }),
      });
    } finally {
      demorada.cerrar();
    }
  }

  it(
    "si el arranque termina, la API se cierra prolija y sale con 0",
    async () => {
      const { termino, stdout } = await correrlo({});
      expect(termino).toEqual({ codigo: 0, senal: null });
      expect(lineas(stdout)).toEqual([
        APAGANDO,
        { ...comun, level: 30, msg: expect.stringMatching(/^Server listening at /) },
        ESCUCHANDO,
        { ...comun, level: 30, msg: "api detenida" },
      ]);
    },
    PLAZO_DEL_TEST_MS,
  );

  it(
    "REQ-PLA-003: si el arranque falla, sale con 1, y lo último que queda es por qué falló, sin lo que dijo la base",
    async () => {
      const { termino, stdout, stderr } = await correrlo({ falla: true });
      expect(termino).toEqual({ codigo: 1, senal: null });
      expect(lineas(stdout)).toEqual([
        APAGANDO,
        { ...comun, level: 50, falla: falla("DatabaseError", "42P01"), msg: NO_ARRANCO },
      ]);
      sinDatos(stdout + stderr);
    },
    PLAZO_DEL_TEST_MS,
  );

  it(
    "REQ-PLA-003: si el arranque no termina en API_APAGADO_MS, no lo espera más: lo dice y sale con 1",
    async () => {
      const { termino, stdout, demoraDesdeRecibida } = await correrlo({
        seguir: false,
        entorno: { API_APAGADO_MS: "1000" },
      });
      expect(termino).toEqual({ codigo: 1, senal: null });
      expect(lineas(stdout)).toEqual([
        APAGANDO,
        { ...comun, level: 50, falla: falla("ArranqueSinTerminar"), msg: SIN_PROLIJIDAD },
      ]);
      expect(demoraDesdeRecibida).toBeLessThan(1_000 + HOLGURA_MS);
    },
    PLAZO_DEL_TEST_MS,
  );
});
