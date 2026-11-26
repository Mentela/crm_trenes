import { EventEmitter } from "node:events";
import { request as pedirHttp } from "node:http";
import { type BaseDePrueba, crearBaseDePrueba } from "@crm/db/pruebas";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { cerrarConTope, instalarApagado } from "./apagado.ts";
import { crearApp } from "./app.ts";
import { crearLog } from "./log.ts";
import { identidadDePrueba } from "./pruebas.test-utils.ts";

const log = crearLog("silent");
let base: BaseDePrueba;
beforeAll(async () => {
  base = await crearBaseDePrueba();
});
afterAll(() => base?.cerrar());

/** GET con una conexión nueva (sin keep-alive compartido): resuelve con el estado o rechaza si no conecta. */
function pedir(url: string): Promise<{ estado: number; cuerpo: string }> {
  return new Promise((resolver, rechazar) => {
    const solicitud = pedirHttp(url, { agent: false }, (respuesta) => {
      let cuerpo = "";
      respuesta.on("data", (parte) => (cuerpo += parte));
      respuesta.on("end", () => resolver({ estado: respuesta.statusCode ?? 0, cuerpo }));
    });
    solicitud.on("error", rechazar);
    solicitud.end();
  });
}

/** App escuchando en un puerto libre, con una ruta lenta que termina cuando el test la suelta. */
async function appConRutaLenta() {
  const { verificar } = await identidadDePrueba();
  const app = crearApp({ db: base.db, verificar });
  let soltar!: () => void;
  const suelta = new Promise<void>((listo) => (soltar = listo));
  let entro!: () => void;
  const entrada = new Promise<void>((listo) => (entro = listo));
  app.get("/lenta", { config: { permiso: "publico" } }, async () => {
    entro();
    await suelta;
    return { terminado: true };
  });
  const cerrada = vi.fn();
  app.addHook("onClose", async () => cerrada());
  const url = await app.listen({ port: 0, host: "127.0.0.1" });
  return { app, url, soltar, entrada, cerrada };
}

function senales(detener: () => Promise<void>) {
  const proceso = new EventEmitter();
  const salidas: number[] = [];
  instalarApagado({ proceso, detener, log, salir: (codigo) => salidas.push(codigo) });
  return { proceso, salidas };
}

describe("apagado prolijo", () => {
  it("REQ-PLA-010: al recibir SIGTERM termina los requests en curso antes de cerrar", async () => {
    const { app, url, soltar, entrada, cerrada } = await appConRutaLenta();
    const enCurso = pedir(`${url}/lenta`);
    await entrada;

    const { proceso, salidas } = senales(() => cerrarConTope(app, 10_000));
    proceso.emit("SIGTERM", "SIGTERM");

    // Ya no acepta conexiones nuevas, pero el request en curso sigue y la app no se cerró.
    await vi.waitFor(() => expect(pedir(`${url}/salud`)).rejects.toThrow(/ECONNREFUSED/));
    expect(cerrada).not.toHaveBeenCalled();
    expect(salidas).toEqual([]);

    soltar();
    await expect(enCurso).resolves.toEqual({ estado: 200, cuerpo: JSON.stringify({ terminado: true }) });
    await vi.waitFor(() => expect(salidas).toEqual([0]));
    expect(cerrada).toHaveBeenCalledTimes(1);
  });

  it("REQ-PLA-010: si los requests en curso no terminan dentro del tope, corta y sale con 1", async () => {
    const { app, url, soltar, entrada, cerrada } = await appConRutaLenta();
    const enCurso = pedir(`${url}/lenta`).catch((error: Error) => error);
    await entrada;

    const { proceso, salidas } = senales(() => cerrarConTope(app, 300));
    proceso.emit("SIGTERM", "SIGTERM");

    await vi.waitFor(() => expect(salidas).toEqual([1]), { timeout: 5000 });
    expect(await enCurso).toBeInstanceOf(Error);
    soltar();
    await vi.waitFor(() => expect(cerrada).toHaveBeenCalledTimes(1));
  });

  it("una segunda señal no vuelve a detener: fuerza la salida con 1", () => {
    const detener = vi.fn(() => new Promise<void>(() => {}));
    const { proceso, salidas } = senales(detener);
    proceso.emit("SIGTERM", "SIGTERM");
    proceso.emit("SIGINT", "SIGINT");
    expect(detener).toHaveBeenCalledTimes(1);
    expect(salidas).toEqual([1]);
  });

  it("SIGINT también apaga prolijo", async () => {
    const detener = vi.fn(async () => {});
    const { proceso, salidas } = senales(detener);
    proceso.emit("SIGINT", "SIGINT");
    await vi.waitFor(() => expect(salidas).toEqual([0]));
  });

  it("desinstalar quita los manejadores de señales", () => {
    const proceso = new EventEmitter();
    const desinstalar = instalarApagado({ proceso, detener: async () => {}, log, salir: () => {} });
    desinstalar();
    expect(proceso.listenerCount("SIGTERM")).toBe(0);
    expect(proceso.listenerCount("SIGINT")).toBe(0);
  });
});
