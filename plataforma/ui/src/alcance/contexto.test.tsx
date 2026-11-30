// @vitest-environment jsdom
import { act, cleanup, renderHook } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { type FuenteDeSesion, ProveedorSesion } from "../sesion/contexto.tsx";
import type { UsuarioWeb } from "../sesion/usuario.ts";
import { type AlcancePermitido, type CatalogoDeRamales, SIN_RESTRICCION } from "./alcance.ts";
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

/** Con el catálogo de ramales como prop, que el test puede cambiar (cargando → listo), como hará apps/web. */
function montarConCatalogo(fuente: FuenteDeSesion, inicial: CatalogoDeRamales) {
  let catalogo = inicial;
  const envoltorio = ({ children }: { children: ReactNode }) => (
    <ProveedorSesion sesion={fuente}>
      <ProveedorAlcance catalogo={catalogo}>{children}</ProveedorAlcance>
    </ProveedorSesion>
  );
  const montado = renderHook(() => useAlcance(), { wrapper: envoltorio });
  const rerender = ({ catalogo: nuevo }: { catalogo: CatalogoDeRamales }) => {
    catalogo = nuevo;
    montado.rerender();
  };
  return { result: montado.result, rerender };
}

const CATALOGO: CatalogoDeRamales = {
  estado: "listo",
  lineas: [
    {
      codigo: "belgrano",
      ramales: [
        { id: "C3", nombre: "C3" },
        { id: "F1", nombre: "F1" },
      ],
    },
  ],
};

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
    expect(result.current.ramales).toEqual({ estado: "sin-catalogo" });
    // Sobre los ramales, el contexto expone solo su estado (ADR 0014, T1-110).
    expect(Object.keys(result.current).sort()).toEqual(["actual", "elegir", "opciones", "ramales"]);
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

describe("contexto de alcance con el catálogo de ramales (ADR 0014)", () => {
  it("sin catálogo expone que no hay listado de la red", () => {
    const { fuente } = sesionDePrueba(concesionario, TODO);
    expect(montar(fuente).result.current.ramales).toEqual({ estado: "sin-catalogo" });
  });

  it("REQ-PLA-006: con el catálogo listo ofrece los ramales de cada línea y elegir uno rige y se guarda", () => {
    const { fuente } = sesionDePrueba(concesionario, TODO);
    const { result } = montarConCatalogo(fuente, CATALOGO);
    expect(result.current.ramales).toEqual({ estado: "listo" });
    expect(result.current.opciones.filter((o) => o.linea === "belgrano").map((o) => o.detalle)).toEqual([
      "Todos los ramales",
      "Ramal C3",
      "Ramal F1",
    ]);
    act(() => result.current.elegir({ linea: "belgrano", ramal: "F1" }));
    expect(result.current.actual).toMatchObject({ linea: "belgrano", ramal: "F1" });
    expect(alcanceGuardado(concesionario.id)).toEqual({ linea: "belgrano", ramal: "F1" });
  });

  it("mientras carga, lo guardado espera y rige cuando llega el catálogo", () => {
    guardarAlcance(concesionario.id, { linea: "belgrano", ramal: "C3" });
    const { fuente } = sesionDePrueba(concesionario, TODO);
    const { result, rerender } = montarConCatalogo(fuente, { estado: "cargando", lineas: [] });
    expect(result.current.ramales).toEqual({ estado: "cargando" });
    expect(result.current.actual?.ramal).toBeNull();
    rerender({ catalogo: CATALOGO });
    expect(result.current.actual).toMatchObject({ linea: "belgrano", ramal: "C3" });
  });

  it("REQ-PLA-006: con ramales asignados, mientras carga o si falló, lo guardado sigue rigiendo desde el claim", () => {
    const subcontratista: UsuarioWeb = { id: "u-4", nombre: "Vía Norte", empresa: "v", roles: ["subcontratista"] };
    guardarAlcance(subcontratista.id, { linea: "belgrano", ramal: "C3" });
    const { fuente } = sesionDePrueba(subcontratista, { lineas: ["belgrano"], ramales: ["C3"] });
    const { result, rerender } = montarConCatalogo(fuente, { estado: "cargando", lineas: [] });
    expect(result.current.opciones.map((o) => o.ramal)).toEqual(["C3"]);
    expect(result.current.actual).toMatchObject({ linea: "belgrano", ramal: "C3", detalle: "Ramal C3" });
    rerender({ catalogo: { estado: "error", lineas: [], motivo: "La red no responde" } });
    expect(result.current.ramales).toEqual({ estado: "error", motivo: "La red no responde" });
    expect(result.current.actual).toMatchObject({ linea: "belgrano", ramal: "C3" });
    rerender({ catalogo: CATALOGO });
    expect(result.current.actual).toMatchObject({ linea: "belgrano", ramal: "C3" });
  });

  it("si el catálogo falló o no hay ramales, expone el motivo", () => {
    const { fuente } = sesionDePrueba(concesionario, TODO);
    const { result, rerender } = montarConCatalogo(fuente, {
      estado: "error",
      lineas: [],
      motivo: "La red no responde",
    });
    expect(result.current.ramales).toEqual({ estado: "error", motivo: "La red no responde" });
    rerender({ catalogo: { estado: "listo", lineas: [] } });
    expect(result.current.ramales).toEqual({
      estado: "sin-ramales",
      motivo: "Todavía no hay ramales cargados en la red de tus líneas.",
    });
  });

  it("REQ-PLA-006: un ramal del catálogo que el login no permite no rige, aunque esté guardado", () => {
    const subcontratista: UsuarioWeb = { id: "u-3", nombre: "Vía Norte", empresa: "v", roles: ["subcontratista"] };
    guardarAlcance(subcontratista.id, { linea: "belgrano", ramal: "F1" });
    const { fuente } = sesionDePrueba(subcontratista, { lineas: ["belgrano"], ramales: ["C3"] });
    const { result } = montarConCatalogo(fuente, CATALOGO);
    expect(result.current.opciones.map((o) => o.ramal)).toEqual(["C3"]);
    expect(result.current.actual).toMatchObject({ linea: "belgrano", ramal: "C3" });
    act(() => result.current.elegir({ linea: "belgrano", ramal: "F1" }));
    expect(result.current.actual?.ramal).toBe("C3");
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
