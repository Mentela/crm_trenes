// @vitest-environment jsdom
import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { IDBFactory } from "fake-indexeddb";
import type { ReactNode } from "react";
import { afterEach, describe, expect, it } from "vitest";
import type { Pedir } from "../http.ts";
import { type FuenteDeSesion, ProveedorSesion } from "../sesion/contexto.tsx";
import type { UsuarioWeb } from "../sesion/usuario.ts";
import { type ColaSinConexion, crearColaSinConexion, type DescriptorDeEscritura } from "./cola.ts";
import { useColaSinConexion } from "./useColaSinConexion.ts";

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

const punto = (n: number): DescriptorDeEscritura => ({
  ruta: "/api/ambiente/puntos",
  metodo: "POST",
  cuerpo: { n },
  descripcion: `Punto ${n}`,
  sinConexion: true,
});

/** Sesión que se puede cambiar en el test, como la del teléfono compartido. */
function sesion(inicial: UsuarioWeb | null) {
  let actual = inicial;
  const oyentes = new Set<() => void>();
  const fuente: FuenteDeSesion = {
    usuario: () => actual,
    suscribir: (oyente) => {
      oyentes.add(oyente);
      return () => oyentes.delete(oyente);
    },
  };
  return {
    fuente,
    cambiar(usuario: UsuarioWeb | null) {
      actual = usuario;
      for (const oyente of oyentes) oyente();
    },
  };
}

let colas: ColaSinConexion[] = [];
afterEach(() => {
  cleanup();
  for (const cola of colas) cola.cerrar();
  colas = [];
});

function montar(cola: ColaSinConexion, fuente: FuenteDeSesion) {
  const envoltorio = ({ children }: { children: ReactNode }) => (
    <ProveedorSesion sesion={fuente}>{children}</ProveedorSesion>
  );
  return renderHook(() => useColaSinConexion(cola), { wrapper: envoltorio });
}

describe("useColaSinConexion", () => {
  it("muestra solo lo del usuario de la sesión, separando pendientes y rechazados, y se actualiza al cambiar la cola", async () => {
    const cola = crearColaSinConexion({ indexedDB: new IDBFactory() });
    colas.push(cola);
    await cola.encolar(punto(1), cuadrilla);
    await cola.encolar(punto(2), cuadrilla);
    await cola.encolar(punto(3), otraCuadrilla);
    const { fuente } = sesion(cuadrilla);
    const { result } = montar(cola, fuente);

    expect(result.current.cargando).toBe(true);
    await waitFor(() => expect(result.current.cargando).toBe(false));
    expect(result.current.pendientes.map((e) => e.descripcion)).toEqual(["Punto 1", "Punto 2"]);
    expect(result.current.rechazados).toEqual([]);

    const rechazaElDos: Pedir = async (_r, init) =>
      String(init?.body).includes('"n":2')
        ? Response.json({ detail: "Fuera del ramal" }, { status: 422 })
        : new Response(null, { status: 201 });
    await act(() => cola.enviarPendientes({ usuario: () => cuadrilla, pedir: rechazaElDos }));
    await waitFor(() => expect(result.current.pendientes).toEqual([]));
    expect(result.current.rechazados.map((e) => [e.descripcion, e.rechazo?.mensaje])).toEqual([
      ["Punto 2", "Fuera del ramal"],
    ]);
  });

  it("al cambiar de usuario en el mismo teléfono deja de mostrar lo del anterior", async () => {
    const cola = crearColaSinConexion({ indexedDB: new IDBFactory() });
    colas.push(cola);
    await cola.encolar(punto(1), cuadrilla);
    const s = sesion(cuadrilla);
    const { result } = montar(cola, s.fuente);
    await waitFor(() => expect(result.current.pendientes).toHaveLength(1));

    act(() => s.cambiar(otraCuadrilla));
    // En el mismo render del cambio, antes de que llegue la lectura nueva: nada del anterior a la vista.
    expect(result.current).toMatchObject({ cargando: true, pendientes: [] });
    await waitFor(() => expect(result.current.cargando).toBe(false));
    expect(result.current.pendientes).toEqual([]);
    act(() => s.cambiar(null));
    await waitFor(() => expect(result.current.cargando).toBe(false));
    expect(result.current.pendientes).toEqual([]);
  });

  it("si la cola no se puede leer, lo dice en vez de mostrar una lista vacía", async () => {
    const cola = crearColaSinConexion({ indexedDB: new IDBFactory() });
    colas.push(cola);
    cola.entradasDe = async () => {
      throw new Error("IndexedDB bloqueado");
    };
    const { result } = montar(cola, sesion(cuadrilla).fuente);
    await waitFor(() => expect(result.current.error).toBeInstanceOf(Error));
    expect(result.current.cargando).toBe(false);
  });

  it("una lectura que llega después de desmontar (o de cambiar de usuario) se ignora", async () => {
    const cola = crearColaSinConexion({ indexedDB: new IDBFactory() });
    colas.push(cola);
    const lecturas: { resolver: () => void; rechazar: () => void }[] = [];
    cola.entradasDe = () =>
      new Promise((resolver, rechazar) => {
        lecturas.push({ resolver: () => resolver([]), rechazar: () => rechazar("no es un Error") });
      });
    const { result, unmount } = montar(cola, sesion(cuadrilla).fuente);
    unmount();
    for (const lectura of lecturas) lectura.resolver();
    await Promise.resolve();
    expect(result.current.cargando).toBe(true);

    const segunda = montar(cola, sesion(cuadrilla).fuente);
    segunda.unmount();
    for (const lectura of lecturas) lectura.rechazar();
    await Promise.resolve();
    expect(segunda.result.current).toMatchObject({ cargando: true, error: null });

    // Un rechazo que no es un Error igual se muestra como error.
    const tercera = montar(cola, sesion(cuadrilla).fuente);
    await act(async () => {
      lecturas.at(-1)?.rechazar();
    });
    expect(tercera.result.current.error?.message).toBe("no es un Error");
  });
});
