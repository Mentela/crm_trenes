// La salida del log mientras el proceso corre y al salir (T1-636; T1-654), con una salida simulada: lo que pasa con un proceso
// real está en logSinSalida.test.ts. Sin plazos reales: el reloj y la espera los mueve el test.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { crearSalidaDelLog, PLAZO_DE_SALIDA_MS } from "./salidaDelLog.ts";

const falla = (codigo: string) => Object.assign(new Error(codigo), { code: codigo });
const linea = (paso: number) => `${JSON.stringify({ paso, relleno: "ñ".repeat(300) })}\n`;
const lineas = (cuantas: number) => Array.from({ length: cuantas }, (_, indice) => linea(indice + 1));
/** Lo que entra en una tubería de Linux sin que nadie la lea. */
const TUBERIA = 64 * 1024;

/** Una tubería: acepta lo que entra y, cuando está llena, avisa con EAGAIN. */
function tuberia() {
  const estado = {
    error: undefined as string | undefined,
    libre: TUBERIA,
    recibido: [] as Buffer[],
    mayor: 0,
    intentos: 0,
    leer: () => (estado.libre = TUBERIA),
    texto: () => Buffer.concat(estado.recibido).toString("utf8"),
    escribir(parte: Buffer) {
      estado.intentos++;
      estado.mayor = Math.max(estado.mayor, parte.length);
      if (estado.error) throw falla(estado.error);
      if (!estado.libre) throw falla("EAGAIN");
      const entra = Math.min(estado.libre, parte.length);
      estado.recibido.push(Buffer.from(parte.subarray(0, entra)));
      estado.libre -= entra;
      return entra;
    },
  };
  return estado;
}

let ahora = 0;
/** Lo que hace quien lee mientras el proceso duerme antes de salir. */
let mientrasDuerme = () => {};
let avisos: unknown[][] = [];

beforeEach(() => {
  ahora = 1_000;
  mientrasDuerme = () => {};
  avisos = [];
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "setImmediate", "clearImmediate"] });
  vi.spyOn(performance, "now").mockImplementation(() => ahora);
  vi.spyOn(Atomics, "wait").mockImplementation((_vista: unknown, _indice: unknown, _valor: unknown, ms?: number) => {
    ahora += ms ?? 0;
    mientrasDuerme();
    return "timed-out";
  });
  vi.spyOn(console, "error").mockImplementation((...partes) => void avisos.push(partes));
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("la salida del log mientras el proceso corre", () => {
  it("reintenta sola lo que no entró, sin que se escriba nada más, y llega todo en orden", () => {
    const salida = tuberia();
    const log = crearSalidaDelLog("Prueba", salida.escribir);
    const todas = lineas(300);
    for (const una of todas) log.write(una);
    expect(salida.texto().length).toBeLessThan(todas.join("").length);

    for (let vez = 0; vez < 10; vez++) {
      salida.leer();
      vi.advanceTimersToNextTimer();
    }
    expect(salida.texto()).toBe(todas.join(""));
    expect(vi.getTimerCount()).toBe(0);
    expect(log.cerrar()).toBe(0);
  });

  it("con quien lee al día, lo pendiente sale a más de 25 MB por segundo", () => {
    const salida = tuberia();
    const log = crearSalidaDelLog("Prueba", salida.escribir);
    const todas = lineas(20_000); // unos 12 MB
    for (const una of todas) log.write(una);

    for (let ms = 0; ms < 500; ms++) {
      salida.leer();
      vi.advanceTimersByTime(1);
    }
    expect(salida.texto()).toBe(todas.join(""));
  });

  it("mientras hay algo pendiente, una línea nueva espera su turno y no agrega otro reintento", () => {
    const salida = tuberia();
    const log = crearSalidaDelLog("Prueba", salida.escribir);
    for (const una of lineas(200)) log.write(una);
    const { intentos } = salida;
    for (const una of lineas(50)) log.write(una);
    expect(salida.intentos).toBe(intentos);
    expect(vi.getTimerCount()).toBe(1);
  });

  it("con el disco lleno, el error queda sin atender una sola vez, y eso cierra el proceso", () => {
    const salida = tuberia();
    salida.error = "ENOSPC";
    const log = crearSalidaDelLog("Prueba", salida.escribir);
    for (const una of lineas(3)) log.write(una);

    expect(() => vi.runAllTimers()).toThrow("ENOSPC");
    expect(() => vi.runAllTimers()).not.toThrow();
    expect(log.cerrar()).toBe(3);
  });

  it("si quien lee se va, sigue sin lanzar, lo dice una sola vez en ese momento y cuenta también lo que llega después", () => {
    const salida = tuberia();
    const log = crearSalidaDelLog("Prueba", salida.escribir);
    log.write(linea(1));
    expect(avisos).toEqual([]);

    salida.error = "EPIPE";
    for (const una of lineas(4)) log.write(una);
    expect(avisos).toEqual([["Prueba: ya nadie lee el log (EPIPE): lo que se escriba desde ahora se descarta"]]);
    expect(() => vi.runAllTimers()).not.toThrow();
    // Aunque la salida volviera, ya está rota: una línea suelta en el medio engañaría.
    salida.error = undefined;
    log.write(linea(6));

    expect(salida.texto()).toBe(linea(1));
    expect(log.cerrar()).toBe(5);
    expect(avisos).toHaveLength(1);
  });

  it("si quien lee se va con líneas pendientes, cuenta esas y las que llegan después", () => {
    const salida = tuberia();
    const log = crearSalidaDelLog("Prueba", salida.escribir);
    const todas = lineas(300);
    for (const una of todas) log.write(una);
    const enteras = salida.texto().split("\n").length - 1;

    salida.error = "EPIPE";
    vi.runAllTimers();
    for (const una of lineas(7)) log.write(una);
    expect(avisos).toHaveLength(1);
    expect(log.cerrar()).toBe(300 - enteras + 7);
  });
});

describe("la salida del log al salir", () => {
  it("con quien lee al día y mucho pendiente, llegan todas las líneas y al final la última", () => {
    const salida = tuberia();
    const log = crearSalidaDelLog("Prueba", salida.escribir);
    const todas = lineas(60_000); // unos 37 MB
    for (const una of todas) log.write(una);

    mientrasDuerme = salida.leer;
    log.alSalir.write("la última\n");
    expect(log.cerrar()).toBe(0);
    // Sin comparar los textos con toBe: si fallara, el informe del test los mostraría enteros.
    expect(salida.texto() === `${todas.join("")}la última\n`).toBe(true);
  });

  it("el plazo es uno solo: si lo pendiente tarda 4 s en entrar, a la última línea le queda 1 s", () => {
    const salida = tuberia();
    const log = crearSalidaDelLog("Prueba", salida.escribir);
    const pendientes = lineas(200).join("");
    log.write(pendientes);
    const empezo = ahora;
    const vuelve = () => {
      if (ahora - empezo < 4_000) return;
      // Entra justo lo que faltaba, y no vuelve a leer.
      salida.libre = Buffer.byteLength(pendientes) - Buffer.concat(salida.recibido).length;
      mientrasDuerme = () => {};
    };
    mientrasDuerme = vuelve;

    expect(() => log.alSalir.write("la última\n")).toThrow("EAGAIN");
    expect(salida.texto()).toBe(pendientes);
    expect(ahora - empezo).toBeGreaterThanOrEqual(PLAZO_DE_SALIDA_MS);
    expect(ahora - empezo).toBeLessThan(PLAZO_DE_SALIDA_MS + 100);
    // La última la recibió quien la escribió: no cuenta como descartada.
    expect(log.cerrar()).toBe(0);
  });

  it("el plazo es uno solo: el cierre no vuelve a esperar lo que ya esperó la última línea", () => {
    const salida = tuberia();
    const log = crearSalidaDelLog("Prueba", salida.escribir);
    for (const una of lineas(200)) log.write(una);
    const enteras = salida.texto().split("\n").length - 1;
    const empezo = ahora;

    expect(() => log.alSalir.write("la última\n")).toThrow("EAGAIN");
    expect(log.cerrar()).toBe(200 - enteras);
    expect(ahora - empezo).toBeGreaterThanOrEqual(PLAZO_DE_SALIDA_MS);
    expect(ahora - empezo).toBeLessThan(PLAZO_DE_SALIDA_MS + 100);
  });

  it("si quien lee se va mientras se espera para la última línea, esa la recibe quien la escribió y no cuenta como descartada", () => {
    const salida = tuberia();
    const log = crearSalidaDelLog("Prueba", salida.escribir);
    salida.libre = 0;
    mientrasDuerme = () => (salida.error = "EPIPE");
    expect(() => log.alSalir.write("la última\n")).toThrow("EPIPE");
    expect(log.cerrar()).toBe(0);
    // Al salir lo dice quien escribe la última línea: el aviso de mientras corre sería repetirlo.
    expect(avisos).toEqual([]);
  });

  it("nunca junta todo lo pendiente en un solo texto: escribe de a lotes", () => {
    const salida = tuberia();
    const log = crearSalidaDelLog("Prueba", salida.escribir);
    for (const una of lineas(5_000)) log.write(una); // unos 3 MB
    mientrasDuerme = salida.leer;
    expect(log.cerrar()).toBe(0);
    expect(salida.mayor).toBeLessThanOrEqual(2 * TUBERIA);
  });

  it("con más líneas pendientes que las que entran en un texto, ni escribir ni cerrar lanzan, y dice cuántas descartó", () => {
    // La misma línea de 1 MB repetida: suma más de los 512 MB que admite un texto de Node, pero en memoria está una vez.
    const larga = `${"x".repeat(1024 * 1024)}\n`;
    const salida = tuberia();
    salida.libre = 0;
    const log = crearSalidaDelLog("Prueba", salida.escribir);
    for (let vez = 0; vez < 600; vez++) log.write(larga);
    expect(log.cerrar()).toBe(600);
  });
});
