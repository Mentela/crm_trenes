// @vitest-environment jsdom
import { act, cleanup, renderHook } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { type FuenteDeSesion, ProveedorSesion } from "../sesion/contexto.tsx";
import type { UsuarioWeb } from "../sesion/usuario.ts";
import { type AlcancePermitido, SIN_RESTRICCION } from "./alcance.ts";
import { ProveedorAlcance, useAlcance } from "./contexto.tsx";
import { alcanceGuardado, claveDeAlcance, guardarAlcance } from "./guardado.ts";

const concesionario: UsuarioWeb = { id: "u-1", nombre: "Centro de Control", empresa: "c", roles: ["concesionario"] };
const operador: UsuarioWeb = { id: "u-2", nombre: "Operador", empresa: "o", roles: ["operador"] };

/** Una sesión que se puede cambiar en el test: usuario y alcance permitido, como la de apps/web. */
function sesionDePrueba(usuario: UsuarioWeb | null, permitido: AlcancePermitido) {
  const oyentes = new Set<() => void>();
  let actual = { usuario, permitido };
  const fuente: FuenteDeSesion = {
    usuario: () => actual.usuario,
    alcancePermitido: () => actual.permitido,
    suscribir: (oyente) => {
      oyentes.add(oyente);
      return () => oyentes.delete(oyente);
    },
  };
  const cambiar = (u: UsuarioWeb | null, p: AlcancePermitido) => {
    actual = { usuario: u, permitido: p };
    for (const oyente of oyentes) oyente();
  };
  return { fuente, cambiar };
}

function montar(fuente: FuenteDeSesion) {
  const envoltorio = ({ children }: { children: ReactNode }) => (
    <ProveedorSesion sesion={fuente}>
      <ProveedorAlcance>{children}</ProveedorAlcance>
    </ProveedorSesion>
  );
  return renderHook(() => useAlcance(), { wrapper: envoltorio });
}

const TODO: AlcancePermitido = { lineas: SIN_RESTRICCION, ramales: SIN_RESTRICCION };

beforeEach(() => localStorage.clear());
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("contexto de alcance (línea › ramal)", () => {
  it("REQ-PLA-006: ofrece solo lo que permite el login y arranca en la primera opción", () => {
    const { fuente } = sesionDePrueba(operador, { lineas: ["belgrano", "urquiza"], ramales: SIN_RESTRICCION });
    const { result } = montar(fuente);
    expect(result.current.opciones.map((o) => o.texto)).toEqual(["Todas tus líneas", "Belgrano", "Urquiza"]);
    expect(result.current.actual?.texto).toBe("Todas tus líneas");
    expect(result.current.ramalesPendientes).toBe(true);
  });

  it("elegir cambia el alcance que rige y lo guarda para ese usuario en este navegador", () => {
    const { fuente } = sesionDePrueba(concesionario, TODO);
    const { result } = montar(fuente);
    act(() => result.current.elegir({ linea: "urquiza", ramal: null }));
    expect(result.current.actual?.texto).toBe("Urquiza");
    expect(alcanceGuardado(concesionario.id)).toEqual({ linea: "urquiza", ramal: null });
  });

  it("arranca con lo guardado si el usuario todavía lo puede elegir", () => {
    guardarAlcance(concesionario.id, { linea: "san-martin", ramal: null });
    const { fuente } = sesionDePrueba(concesionario, TODO);
    expect(montar(fuente).result.current.actual?.texto).toBe("San Martín");
  });

  it("REQ-PLA-006: lo guardado que el login ya no permite no rige", () => {
    guardarAlcance(operador.id, { linea: "san-martin", ramal: null });
    const { fuente } = sesionDePrueba(operador, { lineas: ["urquiza"], ramales: SIN_RESTRICCION });
    expect(montar(fuente).result.current.actual?.texto).toBe("Urquiza");
  });

  it("si cambia la cuenta en la pestaña, rige lo de la cuenta nueva", () => {
    guardarAlcance(operador.id, { linea: "urquiza", ramal: null });
    const { fuente, cambiar } = sesionDePrueba(concesionario, TODO);
    const { result } = montar(fuente);
    act(() => result.current.elegir({ linea: "belgrano", ramal: null }));
    act(() => cambiar(operador, { lineas: ["belgrano", "urquiza"], ramales: SIN_RESTRICCION }));
    expect(result.current.actual?.texto).toBe("Urquiza");
  });

  it("sin sesión no hay alcance y elegir no hace nada", () => {
    const { fuente } = sesionDePrueba(null, { lineas: [], ramales: [] });
    const { result } = montar(fuente);
    expect(result.current.actual).toBeNull();
    act(() => result.current.elegir({ linea: "belgrano", ramal: null }));
    expect(result.current.actual).toBeNull();
    expect(localStorage.length).toBe(0);
  });

  it("fuera de <ProveedorAlcance> avisa dónde va", () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    expect(() => renderHook(() => useAlcance())).toThrow("useAlcance va dentro de <ProveedorAlcance>");
  });
});

describe("alcance guardado", () => {
  it("una clave por usuario", () => {
    expect(claveDeAlcance("u-1")).toBe("crm.alcance.u-1");
  });

  it("lo guardado roto o ausente es nada", () => {
    expect(alcanceGuardado("nadie")).toBeNull();
    localStorage.setItem(claveDeAlcance("roto"), "{no es json");
    expect(alcanceGuardado("roto")).toBeNull();
  });

  it("sin almacenamiento (ventana privada) el alcance vale solo para esta visita, sin romper", () => {
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new Error("bloqueado");
    });
    expect(() => guardarAlcance("u-1", { linea: "belgrano", ramal: null })).not.toThrow();
  });
});
