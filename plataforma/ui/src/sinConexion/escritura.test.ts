import { IDBFactory } from "fake-indexeddb";
import { afterEach, describe, expect, it, vi } from "vitest";
import { conectarSesion, ErrorDeApi, type Pedir } from "../http.ts";
import type { UsuarioWeb } from "../sesion/usuario.ts";
import { type ColaSinConexion, crearColaSinConexion, type DescriptorDeEscritura, ErrorDeCola } from "./cola.ts";
import { ErrorSinConexion, enviarOEncolar, escucharReconexion, prepararCierreDeSesion } from "./escritura.ts";

const cuadrilla: UsuarioWeb = {
  id: "sub-cuadrilla",
  nombre: "Cuadrilla C3",
  empresa: "concesionaria",
  roles: ["concesionario"],
};
const otraCuadrilla: UsuarioWeb = {
  id: "sub-otra",
  nombre: "Cuadrilla C14",
  empresa: "concesionaria",
  roles: ["concesionario"],
};

const punto: DescriptorDeEscritura = {
  ruta: "/api/ambiente/puntos",
  metodo: "POST",
  cuerpo: { ramal: "C3", km: 12.4 },
  descripcion: "Punto km 12,4",
  sinConexion: true,
};
const { sinConexion: _, ...sinMarca } = punto;

let colas: ColaSinConexion[] = [];
function nuevaCola() {
  const cola = crearColaSinConexion({ indexedDB: new IDBFactory() });
  colas.push(cola);
  return cola;
}
afterEach(() => {
  for (const cola of colas) cola.cerrar();
  colas = [];
});

const ok = () => new Response(JSON.stringify({ id: "pt-1" }), { status: 201 });

describe("enviarOEncolar", () => {
  it("con conexión envía en el momento con una clave de idempotencia y no encola", async () => {
    const cola = nuevaCola();
    const pedir = vi.fn<Pedir>(async () => ok());
    const resultado = await enviarOEncolar(punto, { cola, usuario: cuadrilla, pedir, enLinea: () => true });
    expect(resultado.estado).toBe("enviado");
    expect(resultado.estado === "enviado" && resultado.respuesta.status).toBe(201);
    const [ruta, init] = pedir.mock.calls[0] ?? [];
    expect(ruta).toBe("/api/ambiente/puntos");
    expect(new Headers(init?.headers).get("idempotency-key")).toMatch(/^[0-9a-f-]{36}$/);
    expect(await cola.entradasDe(cuadrilla)).toEqual([]);
  });

  it("sin conexión, un pedido marcado sinConexion: true se encola sin intentar", async () => {
    const cola = nuevaCola();
    const pedir = vi.fn<Pedir>(async () => ok());
    const resultado = await enviarOEncolar(punto, { cola, usuario: cuadrilla, pedir, enLinea: () => false });
    expect(resultado).toMatchObject({ estado: "encolado", entrada: { descripcion: "Punto km 12,4" } });
    expect(pedir).not.toHaveBeenCalled();
  });

  it("si la red se corta en el envío, lo encola con la MISMA clave de idempotencia (por si el servidor lo recibió)", async () => {
    const cola = nuevaCola();
    const pedir = vi.fn<Pedir>(async () => {
      throw new TypeError("Failed to fetch");
    });
    const resultado = await enviarOEncolar(punto, { cola, usuario: cuadrilla, pedir, enLinea: () => true });
    const clave = new Headers(pedir.mock.calls[0]?.[1]?.headers).get("idempotency-key");
    expect(resultado).toMatchObject({ estado: "encolado", entrada: { clave } });
  });

  it("un pedido sin la marca no se encola: sin conexión falla con ErrorSinConexion", async () => {
    const cola = nuevaCola();
    await expect(enviarOEncolar(sinMarca, { cola, usuario: cuadrilla, enLinea: () => false })).rejects.toBeInstanceOf(
      ErrorSinConexion,
    );
    const cortada = vi.fn<Pedir>(async () => {
      throw new TypeError("Failed to fetch");
    });
    await expect(
      enviarOEncolar(sinMarca, { cola, usuario: cuadrilla, pedir: cortada, enLinea: () => true }),
    ).rejects.toThrow(/sin conexión/i);
    expect(await cola.entradasDe(cuadrilla)).toEqual([]);
  });

  it("un error que no es de red se propaga tal cual y no se encola", async () => {
    const cola = nuevaCola();
    const pedir = vi.fn<Pedir>(async () => {
      throw new ErrorDeApi(500, "falló");
    });
    await expect(enviarOEncolar(punto, { cola, usuario: cuadrilla, pedir, enLinea: () => true })).rejects.toThrow(
      "falló",
    );
    expect(await cola.entradasDe(cuadrilla)).toEqual([]);
  });

  it("un descriptor inválido no sale ni con conexión", async () => {
    const cola = nuevaCola();
    const pedir = vi.fn<Pedir>(async () => ok());
    await expect(
      enviarOEncolar({ ...punto, ruta: "https://otro.example/api/x" }, { cola, usuario: cuadrilla, pedir }),
    ).rejects.toBeInstanceOf(ErrorDeCola);
    expect(pedir).not.toHaveBeenCalled();
  });

  it("por omisión usa `pedir` de la sesión conectada y el estado de conexión del navegador", async () => {
    const cola = nuevaCola();
    const fetch = vi.fn(async () => ok());
    const original = globalThis.fetch;
    globalThis.fetch = fetch as unknown as typeof globalThis.fetch;
    conectarSesion({ token: () => "tok", renovar: async () => false, alVencer: () => {} });
    try {
      expect((await enviarOEncolar(punto, { cola, usuario: cuadrilla })).estado).toBe("enviado");
    } finally {
      globalThis.fetch = original;
      conectarSesion({ token: () => null, renovar: async () => false, alVencer: () => {} });
    }
    expect(fetch).toHaveBeenCalledTimes(1);
  });
});

describe("prepararCierreDeSesion", () => {
  it("sin pendientes del usuario cierra sin preguntar", async () => {
    const cola = nuevaCola();
    await cola.encolar(punto, otraCuadrilla);
    const confirmar = vi.fn(async () => true);
    expect(await prepararCierreDeSesion(cola, cuadrilla, confirmar)).toBe(true);
    expect(confirmar).not.toHaveBeenCalled();
    expect(await cola.entradasDe(otraCuadrilla)).toHaveLength(1);
  });

  it("con pendientes pide confirmación con la cantidad; si confirma borra solo los suyos", async () => {
    const cola = nuevaCola();
    await cola.encolar(punto, cuadrilla);
    await cola.encolar(punto, cuadrilla);
    await cola.encolar(punto, otraCuadrilla);
    const confirmar = vi.fn(async () => true);
    expect(await prepararCierreDeSesion(cola, cuadrilla, confirmar)).toBe(true);
    expect(confirmar).toHaveBeenCalledWith(2);
    expect(await cola.entradasDe(cuadrilla)).toEqual([]);
    expect(await cola.entradasDe(otraCuadrilla)).toHaveLength(1);
  });

  it("si no confirma, no cierra la sesión ni borra nada", async () => {
    const cola = nuevaCola();
    await cola.encolar(punto, cuadrilla);
    expect(await prepararCierreDeSesion(cola, cuadrilla, () => false)).toBe(false);
    expect(await cola.entradasDe(cuadrilla)).toHaveLength(1);
  });

  it("sin sesión no hay nada que confirmar", async () => {
    const cola = nuevaCola();
    expect(await prepararCierreDeSesion(cola, null, () => false)).toBe(true);
  });
});

/** Una ventana de prueba con el evento `online` y el estado de conexión. */
function ventana(enLinea: boolean) {
  const objetivo = new EventTarget();
  return Object.assign(objetivo, { navigator: { onLine: enLinea } });
}

describe("escucharReconexion", () => {
  it("al volver la conexión envía lo pendiente del usuario de la sesión; al arrancar con conexión, también", async () => {
    const cola = nuevaCola();
    await cola.encolar(punto, cuadrilla);
    const enviar = vi.spyOn(cola, "enviarPendientes");
    const pedir = vi.fn<Pedir>(async () => ok());
    const v = ventana(true);
    const dejar = escucharReconexion({ cola, usuario: () => cuadrilla, pedir, ventana: v });
    expect(enviar).toHaveBeenCalledTimes(1);
    await vi.waitFor(() => expect(pedir).toHaveBeenCalledTimes(1));

    await cola.encolar(punto, cuadrilla);
    v.dispatchEvent(new Event("online"));
    expect(enviar).toHaveBeenCalledTimes(2);
    await vi.waitFor(() => expect(pedir).toHaveBeenCalledTimes(2));

    dejar();
    v.dispatchEvent(new Event("online"));
    expect(enviar).toHaveBeenCalledTimes(2);
  });

  it("sin conexión al arrancar no intenta hasta el evento online, y un fallo del envío no rompe nada", async () => {
    const cola = nuevaCola();
    const enviar = vi.spyOn(cola, "enviarPendientes").mockRejectedValue(new Error("IndexedDB no disponible"));
    const v = ventana(false);
    const dejar = escucharReconexion({ cola, usuario: () => cuadrilla, ventana: v });
    expect(enviar).not.toHaveBeenCalled();
    v.dispatchEvent(new Event("online"));
    expect(enviar).toHaveBeenCalledTimes(1);
    await Promise.resolve();
    dejar();
  });

  it("cuando vuelve a entrar quien capturó, envía lo que tenía retenido (sin esperar al evento online)", async () => {
    const cola = nuevaCola();
    await cola.encolar(punto, cuadrilla);
    let actual: UsuarioWeb | null = otraCuadrilla;
    const oyentes = new Set<() => void>();
    const suscribir = (oyente: () => void) => {
      oyentes.add(oyente);
      return () => oyentes.delete(oyente);
    };
    const cambiar = (usuario: UsuarioWeb | null) => {
      actual = usuario;
      for (const oyente of oyentes) oyente();
    };
    const pedir = vi.fn<Pedir>(async () => ok());
    const enviar = vi.spyOn(cola, "enviarPendientes");
    const v = ventana(true);
    const dejar = escucharReconexion({ cola, usuario: () => actual, pedir, alCambiarSesion: suscribir, ventana: v });
    await vi.waitFor(() => expect(enviar).toHaveBeenCalledTimes(1));
    expect(pedir).not.toHaveBeenCalled();

    // Sale la otra cuadrilla (sin sesión no hay nada que enviar) y vuelve quien capturó.
    cambiar(null);
    expect(enviar).toHaveBeenCalledTimes(1);
    cambiar(cuadrilla);
    expect(enviar).toHaveBeenCalledTimes(2);
    await vi.waitFor(() => expect(pedir).toHaveBeenCalledTimes(1));

    // Sin conexión, un cambio de sesión no intenta.
    v.navigator.onLine = false;
    cambiar(otraCuadrilla);
    expect(enviar).toHaveBeenCalledTimes(2);

    dejar();
    expect(oyentes.size).toBe(0);
  });

  it("por omisión escucha en la ventana del navegador", () => {
    const cola = nuevaCola();
    const enviar = vi.spyOn(cola, "enviarPendientes").mockResolvedValue({
      enviados: 0,
      rechazados: 0,
      pendientes: 0,
      detenido: null,
    });
    const objetivo = new EventTarget();
    vi.stubGlobal("addEventListener", objetivo.addEventListener.bind(objetivo));
    vi.stubGlobal("removeEventListener", objetivo.removeEventListener.bind(objetivo));
    try {
      const dejar = escucharReconexion({ cola, usuario: () => cuadrilla });
      objetivo.dispatchEvent(new Event("online"));
      dejar();
      objetivo.dispatchEvent(new Event("online"));
    } finally {
      vi.unstubAllGlobals();
    }
    // Una al arrancar (node no dice que esté sin conexión) y otra por el evento.
    expect(enviar).toHaveBeenCalledTimes(2);
  });

  it("sin ventana (tests en node, server) no hace nada", () => {
    const cola = nuevaCola();
    const enviar = vi.spyOn(cola, "enviarPendientes");
    const dejar = escucharReconexion({ cola, usuario: () => cuadrilla, ventana: undefined });
    dejar();
    expect(enviar).not.toHaveBeenCalled();
  });
});
