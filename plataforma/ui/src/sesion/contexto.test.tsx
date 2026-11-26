// @vitest-environment jsdom
import { act, cleanup, render, renderHook, screen } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { SIN_ALCANCE, SIN_RESTRICCION } from "../alcance/alcance.ts";
import { Escritura, type FuenteDeSesion, ProveedorSesion, useAlcancePermitido, useUsuario } from "./contexto.tsx";
import type { UsuarioWeb } from "./usuario.ts";

afterEach(cleanup);

const concesionario: UsuarioWeb = {
  id: "1",
  nombre: "Centro de Control",
  empresa: "concesionaria",
  roles: ["concesionario"],
};
const cnrt: UsuarioWeb = { id: "4", nombre: "Inspección CNRT", empresa: "cnrt", roles: ["cnrt"] };

function fuente(usuario: UsuarioWeb | null): FuenteDeSesion {
  return { usuario: () => usuario, suscribir: () => () => {} };
}

function conSesion(usuario: UsuarioWeb | null, contenido: ReactNode) {
  return render(<ProveedorSesion sesion={fuente(usuario)}>{contenido}</ProveedorSesion>);
}

/** Una fuente con estado en la instancia, como la clase Sesion de apps/web: sus métodos dependen de `this`. */
class FuenteConEstado {
  private oyentes = new Set<() => void>();
  constructor(private actual: UsuarioWeb | null) {}
  usuario() {
    return this.actual;
  }
  /** El mismo objeto mientras no cambie la sesión, como la clase Sesion (useSyncExternalStore lo exige). */
  private readonly alcanceDelLogin = { lineas: ["belgrano"], ramales: ["C3"] };
  alcancePermitido() {
    return this.actual ? this.alcanceDelLogin : SIN_ALCANCE;
  }
  suscribir(oyente: () => void) {
    this.oyentes.add(oyente);
    return () => this.oyentes.delete(oyente);
  }
  cambiar(usuario: UsuarioWeb | null) {
    this.actual = usuario;
    for (const oyente of this.oyentes) oyente();
  }
}

describe("acciones de escritura", () => {
  it("REQ-PLA-006: con una sesión de verdad (una clase), la acción aparece y desaparece cuando cambia el usuario", () => {
    const sesion = new FuenteConEstado(concesionario);
    render(
      <ProveedorSesion sesion={sesion}>
        <Escritura>
          <button type="button">Nuevo registro</button>
        </Escritura>
      </ProveedorSesion>,
    );
    expect(screen.getByRole("button", { name: "Nuevo registro" })).toBeTruthy();
    act(() => sesion.cambiar(cnrt));
    expect(screen.queryByRole("button", { name: "Nuevo registro" })).toBeNull();
  });

  const accion = (
    <Escritura>
      <button type="button">Nuevo registro</button>
    </Escritura>
  );

  it("REQ-PLA-006: el usuario CNRT no ve acciones de escritura", () => {
    conSesion(cnrt, accion);
    expect(screen.queryByRole("button", { name: "Nuevo registro" })).toBeNull();
  });

  it("REQ-PLA-006: el concesionario sí las ve", () => {
    conSesion(concesionario, accion);
    expect(screen.getByRole("button", { name: "Nuevo registro" })).toBeTruthy();
  });

  it("REQ-PLA-006: sin sesión no hay acciones de escritura", () => {
    conSesion(null, accion);
    expect(screen.queryByRole("button", { name: "Nuevo registro" })).toBeNull();
  });

  it("REQ-PLA-006: lo que reemplaza a la acción en solo lectura se muestra solo a la CNRT", () => {
    const conReemplazo = (
      <Escritura sino={<p>Solo lectura</p>}>
        <button type="button">Nuevo registro</button>
      </Escritura>
    );
    conSesion(cnrt, conReemplazo);
    expect(screen.getByText("Solo lectura")).toBeTruthy();
    cleanup();
    conSesion(concesionario, conReemplazo);
    expect(screen.queryByText("Solo lectura")).toBeNull();
  });
});

describe("lectura de la sesión", () => {
  const envoltorio =
    (sesion: FuenteDeSesion) =>
    ({ children }: { children: ReactNode }) => <ProveedorSesion sesion={sesion}>{children}</ProveedorSesion>;

  it("useUsuario sigue a la sesión cuando ingresa o sale alguien", () => {
    const sesion = new FuenteConEstado(null);
    const { result } = renderHook(() => useUsuario(), { wrapper: envoltorio(sesion) });
    expect(result.current).toBeNull();
    act(() => sesion.cambiar(concesionario));
    expect(result.current).toEqual(concesionario);
  });

  it("REQ-PLA-006: useAlcancePermitido da las líneas y los ramales del login y cambia con la sesión", () => {
    const sesion = new FuenteConEstado(concesionario);
    const { result } = renderHook(() => useAlcancePermitido(), { wrapper: envoltorio(sesion) });
    expect(result.current).toEqual({ lineas: ["belgrano"], ramales: ["C3"] });
    act(() => sesion.cambiar(null));
    expect(result.current).toEqual(SIN_ALCANCE);
  });

  it("REQ-PLA-006: una fuente sin alcance no permite ninguna línea (mínimo privilegio)", () => {
    const { result } = renderHook(() => useAlcancePermitido(), { wrapper: envoltorio(fuente(concesionario)) });
    expect(result.current).toEqual(SIN_ALCANCE);
    expect(result.current.lineas).not.toBe(SIN_RESTRICCION);
  });

  it("fuera de <ProveedorSesion> los hooks avisan dónde van", () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      expect(() => renderHook(() => useUsuario())).toThrow("useUsuario va dentro de <ProveedorSesion>");
      expect(() => renderHook(() => useAlcancePermitido())).toThrow(
        "useAlcancePermitido va dentro de <ProveedorSesion>",
      );
    } finally {
      vi.restoreAllMocks();
    }
  });
});
