import { describe, expect, it, vi } from "vitest";
import { registrarServiceWorker } from "./registro.ts";

// El lado de la página del service worker (T1-68): registrarlo, avisar cuando hay una versión nueva esperando y
// recargar una sola vez cuando la nueva toma el control, para que ninguna pestaña quede con una mezcla de versiones.

class WorkerFalso extends EventTarget {
  state: string;
  mensajes: unknown[] = [];
  constructor(estado = "installing") {
    super();
    this.state = estado;
  }
  postMessage(mensaje: unknown) {
    this.mensajes.push(mensaje);
  }
  pasarA(estado: string) {
    this.state = estado;
    this.dispatchEvent(new Event("statechange"));
  }
}

class RegistroFalso extends EventTarget {
  installing: WorkerFalso | null = null;
  waiting: WorkerFalso | null = null;
  active: WorkerFalso | null = null;
  update = vi.fn(async () => {});
  instalarNuevo() {
    const nuevo = new WorkerFalso();
    this.installing = nuevo;
    this.dispatchEvent(new Event("updatefound"));
    return nuevo;
  }
}

class ContenedorFalso extends EventTarget {
  controller: WorkerFalso | null;
  registro = new RegistroFalso();
  register = vi.fn(async (_url: string, _opciones?: RegistrationOptions) => this.registro);
  constructor(controlada: boolean) {
    super();
    this.controller = controlada ? new WorkerFalso("activated") : null;
  }
  tomarControl() {
    this.controller = new WorkerFalso("activated");
    this.dispatchEvent(new Event("controllerchange"));
  }
}

function montar({ controlada = true, contenedor = new ContenedorFalso(controlada) } = {}) {
  const recargar = vi.fn();
  const alHaberVersionNueva = vi.fn<(activar: () => void) => void>();
  const ventana = new EventTarget();
  const registro = registrarServiceWorker({
    contenedor: contenedor as unknown as ServiceWorkerContainer,
    recargar,
    alHaberVersionNueva,
    ventana,
  });
  return { contenedor, recargar, alHaberVersionNueva, ventana, registro };
}

describe("registro del service worker", () => {
  it("registra /sw.js en todo el sitio y sin la caché HTTP de por medio, para ver cada versión nueva", async () => {
    const { contenedor, registro } = montar();
    await registro;
    expect(contenedor.register).toHaveBeenCalledWith("/sw.js", { scope: "/", updateViaCache: "none" });
  });

  it("sin soporte de service workers, o si el registro falla, la web sigue igual", async () => {
    const recargar = vi.fn();
    await expect(
      registrarServiceWorker({ contenedor: undefined, recargar, alHaberVersionNueva: vi.fn() }),
    ).resolves.toBeNull();
    const roto = new ContenedorFalso(true);
    roto.register.mockRejectedValueOnce(new Error("SecurityError"));
    await expect(montar({ contenedor: roto }).registro).resolves.toBeNull();
  });

  it("una versión nueva que termina de instalarse no se activa sola: avisa y espera a que la pidan", async () => {
    const { contenedor, alHaberVersionNueva, registro } = montar();
    await registro;
    const nuevo = contenedor.registro.instalarNuevo();
    expect(alHaberVersionNueva).not.toHaveBeenCalled();
    nuevo.pasarA("installed");
    expect(alHaberVersionNueva).toHaveBeenCalledTimes(1);
    expect(nuevo.mensajes).toEqual([]);

    const activar = alHaberVersionNueva.mock.calls[0]?.[0];
    activar?.();
    expect(nuevo.mensajes).toEqual([{ tipo: "activar" }]);
  });

  it("si al abrir ya había una versión esperando (otra pestaña la bajó), avisa enseguida", async () => {
    const contenedor = new ContenedorFalso(true);
    const esperando = new WorkerFalso("installed");
    contenedor.registro.waiting = esperando;
    const { alHaberVersionNueva, registro } = montar({ contenedor });
    await registro;
    expect(alHaberVersionNueva).toHaveBeenCalledTimes(1);
    alHaberVersionNueva.mock.calls[0]?.[0]();
    expect(esperando.mensajes).toEqual([{ tipo: "activar" }]);
  });

  it("la primera instalación no es una versión nueva: no avisa ni recarga al tomar el control", async () => {
    const { contenedor, alHaberVersionNueva, recargar, registro } = montar({ controlada: false });
    await registro;
    const primero = contenedor.registro.instalarNuevo();
    primero.pasarA("installed");
    contenedor.tomarControl();
    expect(alHaberVersionNueva).not.toHaveBeenCalled();
    expect(recargar).not.toHaveBeenCalled();
  });

  it("cuando la versión nueva toma el control, la página recarga una sola vez (también en las otras pestañas)", async () => {
    const { contenedor, recargar, registro } = montar();
    await registro;
    contenedor.tomarControl();
    contenedor.tomarControl();
    expect(recargar).toHaveBeenCalledTimes(1);
  });

  it("con la pestaña abierta todo el turno, igual busca versiones nuevas cada hora", async () => {
    vi.useFakeTimers();
    try {
      const { contenedor, registro } = montar();
      await registro;
      vi.advanceTimersByTime(59 * 60_000);
      expect(contenedor.registro.update).not.toHaveBeenCalled();
      vi.advanceTimersByTime(60_000);
      expect(contenedor.registro.update).toHaveBeenCalledTimes(1);
      vi.advanceTimersByTime(60 * 60_000);
      expect(contenedor.registro.update).toHaveBeenCalledTimes(2);
    } finally {
      vi.useRealTimers();
    }
  });

  it("busca versiones nuevas al volver la conexión", async () => {
    const { contenedor, ventana, registro } = montar();
    await registro;
    contenedor.registro.update.mockRejectedValueOnce(new TypeError("sin red"));
    ventana.dispatchEvent(new Event("online"));
    await Promise.resolve();
    expect(contenedor.registro.update).toHaveBeenCalledTimes(1);
  });
});
