import { EventEmitter } from "node:events";
import pino from "pino";
import { afterEach, describe, expect, it, vi } from "vitest";
import { instalarApagado } from "./apagado.ts";
import { logDePrueba } from "./exportacion/pruebas.test-utils.ts";
import { crearLog } from "./log.ts";

const log = pino({ level: "silent" });

function preparar(detener: () => Promise<void>) {
  const proceso = new EventEmitter();
  const salidas: number[] = [];
  const desinstalar = instalarApagado({ proceso, detener, log, salir: (codigo) => salidas.push(codigo) });
  return { proceso, salidas, desinstalar };
}

describe("apagado prolijo del proceso", () => {
  it("al recibir SIGTERM espera a que el worker se detenga y sale con 0", async () => {
    let terminar!: () => void;
    const detener = vi.fn(() => new Promise<void>((listo) => (terminar = listo)));
    const { proceso, salidas } = preparar(detener);

    proceso.emit("SIGTERM", "SIGTERM");
    expect(detener).toHaveBeenCalledTimes(1);
    await new Promise((listo) => setTimeout(listo, 20));
    expect(salidas).toEqual([]);

    terminar();
    await vi.waitFor(() => expect(salidas).toEqual([0]));
  });

  it("SIGINT también apaga prolijo", async () => {
    const detener = vi.fn(async () => {});
    const { proceso, salidas } = preparar(detener);
    proceso.emit("SIGINT", "SIGINT");
    await vi.waitFor(() => expect(salidas).toEqual([0]));
    expect(detener).toHaveBeenCalledTimes(1);
  });

  it("una segunda señal no vuelve a detener: fuerza la salida con 1", async () => {
    const detener = vi.fn(() => new Promise<void>(() => {}));
    const { proceso, salidas } = preparar(detener);
    proceso.emit("SIGTERM", "SIGTERM");
    proceso.emit("SIGINT", "SIGINT");
    expect(detener).toHaveBeenCalledTimes(1);
    expect(salidas).toEqual([1]);
  });

  it("si detener falla, sale con 1", async () => {
    const { proceso, salidas } = preparar(async () => {
      throw new Error("no se pudo cerrar el pool");
    });
    proceso.emit("SIGTERM", "SIGTERM");
    await vi.waitFor(() => expect(salidas).toEqual([1]));
  });

  it("REQ-PLA-003: si detener falla, el log dice dónde y no el mensaje del error", async () => {
    const { log: conLineas, lineas } = logDePrueba();
    const proceso = new EventEmitter();
    const salir = vi.fn();
    const detener = async () => {
      throw new RangeError("Juana Inventada");
    };
    instalarApagado({ proceso, detener, log: conLineas, salir });
    proceso.emit("SIGTERM", "SIGTERM");
    await vi.waitFor(() => expect(salir).toHaveBeenCalledWith(1));
    expect(lineas.at(-1)).toMatchObject({ msg: "el apagado falló", falla: { clase: "RangeError" } });
    expect(JSON.stringify(lineas)).not.toContain("Juana");
  });

  it("desinstalar quita los manejadores de señales", () => {
    const detener = vi.fn(async () => {});
    const { proceso, desinstalar } = preparar(detener);
    desinstalar();
    expect(proceso.listenerCount("SIGTERM")).toBe(0);
    expect(proceso.listenerCount("SIGINT")).toBe(0);
  });
});

describe("la última línea del apagado cuando el log no se puede escribir (T1-635)", () => {
  afterEach(() => vi.restoreAllMocks());

  const alSalir = crearLog("info", {
    write() {
      throw Object.assign(new Error("ENOSPC: no space left on device, write"), { code: "ENOSPC" });
    },
  });

  it("REQ-PLA-003: si el apagado falló, el resumen va a la salida de error, sin el mensaje, y sale con 1", async () => {
    const consola = vi.spyOn(console, "error").mockImplementation(() => {});
    const proceso = new EventEmitter();
    const salir = vi.fn();
    const detener = async () => {
      throw new RangeError("Juana Inventada");
    };
    instalarApagado({ proceso, detener, log, alSalir, salir });
    proceso.emit("SIGTERM", "SIGTERM");
    await vi.waitFor(() => expect(salir).toHaveBeenCalledWith(1));
    expect(consola.mock.calls).toEqual([["Worker: el apagado falló", expect.any(String)]]);
    expect(JSON.parse(consola.mock.calls[0]?.[1])).toMatchObject({
      falla: { clase: "RangeError" },
      falloDelLog: { clase: "Error", codigo: "ENOSPC" },
    });
    expect(JSON.stringify(consola.mock.calls)).not.toMatch(/Juana|no space left/);
  });
});
