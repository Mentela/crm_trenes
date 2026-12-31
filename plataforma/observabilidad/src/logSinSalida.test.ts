// La salida del log y la última línea en un proceso real (T1-636; T1-654), con la salida estándar en un disco lleno
// (/dev/full), sin nadie que la lea o con quien lee atrasado. El programa de prueba es chico y usa el paquete como lo usan la
// API y el worker. Los plazos y la cuenta se miden en salidaDelLog.test.ts, con una salida simulada. Datos inventados.
import { spawn } from "node:child_process";
import { once } from "node:events";
import { closeSync, openSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { PLAZO_DE_SALIDA_MS } from "./salidaDelLog.ts";

/** Es para reconocer al proceso que no termina nunca, no para medir. */
const PLAZO_DEL_PROCESO_MS = 45_000;
/** Lo que se le perdona a la máquina cargada por encima de `PLAZO_DE_SALIDA_MS`. */
const HOLGURA_MS = 20_000;
/** Lo que tarda el lector atrasado desde el aviso: menos que lo que el proceso espera al salir (`PLAZO_DE_SALIDA_MS`). */
const ATRASO_DEL_LECTOR_MS = 500;
/** Lo que escribe el proceso en la salida de error cuando terminó de escribir el log: ahí empieza a contar el atraso. */
const AVISO = "por fallar\n";

const desde = (archivo: string) => JSON.stringify(new URL(archivo, import.meta.url).href);
/** Lo que hace todo proceso que usa la salida, y después `cuerpo`. */
const programa = (cuerpo: string) => `
  import { writeSync } from "node:fs";
  import { resumenDelError } from "@crm/nucleo/errores-en-registros";
  import pino from "pino";
  import { crearSalidaDelLog } from ${desde("./salidaDelLog.ts")};
  import { ultimaLinea } from ${desde("./ultimaLinea.ts")};

  const salida = crearSalidaDelLog("Prueba");
  process.on("exit", () => {
    const descartadas = salida.cerrar();
    if (descartadas) console.error("Prueba: se descartaron " + descartadas + " líneas");
  });
  const alSalir = pino({ base: null }, salida.alSalir);
  process.on("uncaughtException", (error) => {
    try {
      ultimaLinea("Prueba", (...linea) => alSalir.fatal(...linea), { falla: resumenDelError(error) }, "se cierra");
    } finally {
      process.exit(1);
    }
  });
  const log = pino({ base: null }, salida);
  const fallar = () => { throw Object.assign(new RangeError("Juana Inventada"), { detail: "Key (dni)=(99111222)" }); };
  const muchas = (cuantas) => {
    for (let paso = 1; paso <= cuantas; paso++) log.info({ paso, relleno: "ñ".repeat(300) }, "antes de fallar");
    writeSync(2, ${JSON.stringify(AVISO)});
  };
  const seguir = () => setInterval(() => {}, 1_000);
  ${cuerpo}`;

/**
 * «trabada»: hay quien la lea, pero no la está leyendo. «atrasada»: empieza a leer un rato después del `AVISO`.
 * «abandonada»: a ese rato, se va sin haber leído.
 */
type Salida = "sana" | "llena" | "cerrada" | "trabada" | "atrasada" | "abandonada";
type SalidaDeError = "sana" | "llena" | "cerrada";

/**
 * Corre el programa hasta que termina y devuelve cómo salió y lo que escribió. Con `hasta`, lo mata apenas escribe eso en la
 * salida estándar: así lo que llegó salió mientras corría, y no al terminar.
 */
async function correr(cuerpo: string, stdout: Salida, stderr: SalidaDeError = "sana", hasta?: string) {
  const discoLleno = openSync("/dev/full", "w");
  const proceso = spawn(process.execPath, ["--input-type=module", "-e", programa(cuerpo)], {
    // Desde acá se encuentran `pino` y `@crm/nucleo`.
    cwd: path.resolve(import.meta.dirname, ".."),
    stdio: ["ignore", stdout === "llena" ? discoLleno : "pipe", stderr === "llena" ? discoLleno : "pipe"],
  });
  closeSync(discoLleno);
  const escrito = { stdout: "", stderr: "" };
  const leer = () =>
    proceso.stdout?.setEncoding("utf8").on("data", (parte: string) => {
      escrito.stdout += parte;
      if (hasta && escrito.stdout.endsWith(hasta)) proceso.kill("SIGKILL");
    });
  if (stdout === "sana") leer();
  let avisoEn = Number.NaN;
  let tardo = Number.NaN;
  let atraso: NodeJS.Timeout | undefined;
  proceso.stderr?.setEncoding("utf8").on("data", (parte: string) => {
    escrito.stderr += parte;
    if (!Number.isNaN(avisoEn) || !escrito.stderr.includes(AVISO)) return;
    avisoEn = performance.now();
    if (stdout === "atrasada") atraso = setTimeout(leer, ATRASO_DEL_LECTOR_MS);
    if (stdout === "abandonada") atraso = setTimeout(() => proceso.stdout?.destroy(), ATRASO_DEL_LECTOR_MS);
  });
  proceso.once("exit", () => {
    tardo = performance.now() - avisoEn;
    // Sin esto, «close» no llega: queda lo que nadie leyó.
    if (stdout === "trabada") proceso.stdout?.destroy();
  });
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

/** Mucho más de lo que entra en la salida sin que nadie lea (en Linux, unos cientos de KB): el resto queda en memoria. */
const CUANTAS = 3_000;
/** Unos 40 MB: mucho más de lo que salía en el plazo cuando se esperaban 20 ms cada vez que la salida se llenaba. */
const MUCHISIMAS = 60_000;
const pasosHasta = (cuantos: number) => Array.from({ length: cuantos }, (_, indice) => indice + 1);
const lineas = (texto: string) =>
  texto
    .split("\n")
    .filter(Boolean)
    .map((linea) => JSON.parse(linea));
function sinDatos(texto: string) {
  for (const dato of ["Juana", "99111222"]) expect(texto).not.toContain(dato);
}
const RESUMEN = { clase: "RangeError", pila: expect.any(Array) };
const ULTIMA = { level: 60, time: expect.any(Number), falla: RESUMEN, msg: "se cierra" };

/** Lo que quedó en la salida de error de la última línea que no se pudo escribir en el log. */
function ultimaEnLaDeError(stderr: string) {
  const linea = stderr.split("\n").find((una) => una.startsWith("Prueba: se cierra "));
  expect(linea, stderr).toBeDefined();
  return JSON.parse(linea?.slice("Prueba: se cierra ".length) ?? "{}");
}

// Cada test tiene su proceso, y casi todo es esperar: a la par tardan lo que el más largo.
describe.concurrent("la última línea de un proceso real", () => {
  it.each([
    ["en un disco lleno", "llena", "ENOSPC"],
    ["sin nadie que la lea", "cerrada", "EPIPE"],
  ] as const)(
    "REQ-PLA-003: con la salida estándar %s, va a la de error sin el mensaje ni el detalle, y sale con 1",
    async (_, stdout, codigo) => {
      const { termino, stderr } = await correr("fallar();", stdout);
      expect(termino).toEqual({ codigo: 1, senal: null });
      expect(ultimaEnLaDeError(stderr)).toEqual({
        falla: RESUMEN,
        falloDelLog: { clase: "Error", codigo, pila: expect.any(Array) },
      });
      sinDatos(stderr);
      expect(stderr).not.toContain("se descartaron");
    },
  );

  it("REQ-PLA-003: si quien lee se atrasa y vuelve, llegan todas las pendientes, enteras y en orden, y al final la última", async () => {
    const { termino, stdout, stderr } = await correr(`muchas(${CUANTAS}); fallar();`, "atrasada");
    expect(termino).toEqual({ codigo: 1, senal: null });
    const escritas = lineas(stdout);
    expect(escritas.slice(0, -1).map((linea) => linea.paso)).toEqual(pasosHasta(CUANTAS));
    expect(escritas.at(-1)).toEqual(ULTIMA);
    expect(stderr).toBe(AVISO);
    sinDatos(stdout);
  });

  it.each([
    ["no vuelve nunca", "trabada", "EAGAIN"],
    ["se va mientras se lo espera", "abandonada", "EPIPE"],
  ] as const)(
    "REQ-PLA-003: con líneas pendientes y un lector que %s, va a la salida de error, que dice cuántas se descartaron, y sale con 1 en el plazo",
    async (_, lector, codigo) => {
      const { termino, tardo, stderr } = await correr(`muchas(${CUANTAS}); fallar();`, lector);
      expect(termino).toEqual({ codigo: 1, senal: null });
      expect(tardo).toBeLessThan(PLAZO_DE_SALIDA_MS + HOLGURA_MS);
      expect(ultimaEnLaDeError(stderr)).toMatchObject({ falla: RESUMEN, falloDelLog: { clase: "Error", codigo } });
      const descartadas = Number(/Prueba: se descartaron (\d+) líneas\n/.exec(stderr)?.[1]);
      expect(descartadas, stderr).toBeGreaterThan(0);
      expect(descartadas).toBeLessThanOrEqual(CUANTAS);
      // Solo cuántas: nada de lo que decían.
      expect(stderr).not.toContain("antes de fallar");
      expect(stderr).not.toContain("ñ");
      sinDatos(stderr);
    },
  );

  it("con las dos salidas en un disco lleno, termina igual con 1", async () => {
    const { termino } = await correr("fallar();", "llena", "llena");
    expect(termino).toEqual({ codigo: 1, senal: null });
  });
});

describe.concurrent("el log de un proceso real mientras corre y al salir", () => {
  it("si quien lee se atrasa y vuelve, las pendientes llegan sin esperar a que el proceso salga", async () => {
    const { termino, stdout, stderr } = await correr(
      `muchas(${CUANTAS}); log.info("todas"); seguir();`,
      "atrasada",
      "sana",
      '"msg":"todas"}\n',
    );
    expect(termino).toEqual({ codigo: null, senal: "SIGKILL" });
    expect(lineas(stdout).map((linea) => linea.paso)).toEqual([...pasosHasta(CUANTAS), undefined]);
    expect(stderr).toBe(AVISO);
  });

  it("REQ-PLA-003: con el disco lleno, una línea cualquiera cierra el proceso con 1, y dice por qué", async () => {
    const { termino, stderr } = await correr('log.info("Juana Inventada"); seguir();', "llena");
    expect(termino).toEqual({ codigo: 1, senal: null });
    expect(ultimaEnLaDeError(stderr)).toMatchObject({ falla: { clase: "Error", codigo: "ENOSPC" } });
    expect(stderr).toContain("Prueba: se descartaron 1 líneas\n");
    sinDatos(stderr);
  });

  const TRES = `
    for (const paso of [1, 2, 3]) {
      log.info({ paso }, "Juana Inventada");
      await new Promise((listo) => setTimeout(listo, 20));
      try { writeSync(2, "sigue " + paso + "\\n"); } catch {}
    }
    process.exit(0);`;

  it("REQ-PLA-003: si quien lee se va, el proceso sigue y lo dice una sola vez en ese momento, sin citar ninguna línea", async () => {
    const { termino, stderr } = await correr(TRES, "cerrada");
    expect(termino).toEqual({ codigo: 0, senal: null });
    expect(stderr.split("\n")).toEqual([
      "Prueba: ya nadie lee el log (EPIPE): lo que se escriba desde ahora se descarta",
      "sigue 1",
      "sigue 2",
      "sigue 3",
      "Prueba: se descartaron 3 líneas",
      "",
    ]);
  });

  it("sin nadie que lea ninguna de las dos salidas, sigue: el aviso que nadie lee no lo cierra", async () => {
    const { termino } = await correr(TRES, "cerrada", "cerrada");
    expect(termino).toEqual({ codigo: 0, senal: null });
  });
});

// Solo, cuando los demás ya terminaron: sus 40 MB tienen que salir en el plazo real de 5 s, y con otros procesos a la vez
// una máquina muy cargada no llega.
describe("el log de un proceso real con mucho pendiente", () => {
  it("con 60.000 líneas pendientes y quien lee al día, al salir llegan todas", async () => {
    const { termino, stdout, stderr } = await correr(`muchas(${MUCHISIMAS}); process.exit(0);`, "sana");
    expect(stderr).toBe(AVISO);
    expect(termino).toEqual({ codigo: 0, senal: null });
    const pasos = lineas(stdout).map((linea) => linea.paso);
    expect(pasos).toHaveLength(MUCHISIMAS);
    expect(pasos).toEqual(pasosHasta(MUCHISIMAS));
  });
});
