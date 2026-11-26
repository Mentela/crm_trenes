import { EventEmitter } from "node:events";
import pino from "pino";
import { describe, expect, it, vi } from "vitest";
import { instalarApagado } from "./apagado.ts";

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

  it("desinstalar quita los manejadores de señales", () => {
    const detener = vi.fn(async () => {});
    const { proceso, desinstalar } = preparar(detener);
    desinstalar();
    expect(proceso.listenerCount("SIGTERM")).toBe(0);
    expect(proceso.listenerCount("SIGINT")).toBe(0);
  });
});
