// @vitest-environment jsdom
import { act, cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CLAVE_TEMA, elegirTema, leerPreferencia, reiniciarTema, temaEfectivo, useTema } from "./tema.ts";

// Tema de tres estados (T0-35): Claro, Oscuro o Sistema, que sigue `prefers-color-scheme` y reacciona al cambio.

/** Un `prefers-color-scheme` que el test puede cambiar, como lo hace el sistema operativo. */
function sistemaFalso(oscuro: boolean) {
  const oyentes = new Set<() => void>();
  const consulta = {
    get matches() {
      return oscuro;
    },
    addEventListener: (_: string, oyente: () => void) => oyentes.add(oyente),
    removeEventListener: (_: string, oyente: () => void) => oyentes.delete(oyente),
  };
  vi.stubGlobal(
    "matchMedia",
    vi.fn(() => consulta),
  );
  return {
    cambiar(valor: boolean) {
      oscuro = valor;
      for (const oyente of oyentes) oyente();
    },
    oyentes,
  };
}

function Muestra() {
  const { preferencia, tema } = useTema();
  return (
    <p>
      <span data-testid="preferencia">{preferencia}</span>
      <span data-testid="tema">{tema}</span>
    </p>
  );
}

beforeEach(() => reiniciarTema());

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  localStorage.clear();
  delete document.documentElement.dataset.tema;
});

describe("tema claro, oscuro o sistema", () => {
  it("la preferencia guardada vale si es una de las tres; sin nada o con algo roto, el claro de siempre", () => {
    expect(leerPreferencia("oscuro")).toBe("oscuro");
    expect(leerPreferencia("sistema")).toBe("sistema");
    expect(leerPreferencia("claro")).toBe("claro");
    expect(leerPreferencia(null)).toBe("claro");
    expect(leerPreferencia("nocturno")).toBe("claro");
  });

  it("Sistema toma el tema del sistema operativo; Claro y Oscuro no lo miran", () => {
    expect(temaEfectivo("sistema", true)).toBe("oscuro");
    expect(temaEfectivo("sistema", false)).toBe("claro");
    expect(temaEfectivo("claro", true)).toBe("claro");
    expect(temaEfectivo("oscuro", false)).toBe("oscuro");
  });

  it("elegir un tema lo aplica en el documento, lo recuerda y avisa a todos los que lo muestran", () => {
    sistemaFalso(false);
    render(
      <>
        <Muestra />
        <Muestra />
      </>,
    );
    act(() => elegirTema("oscuro"));
    expect(document.documentElement.dataset.tema).toBe("oscuro");
    expect(localStorage.getItem(CLAVE_TEMA)).toBe("oscuro");
    expect(screen.getAllByTestId("tema").map((t) => t.textContent)).toEqual(["oscuro", "oscuro"]);
    act(() => elegirTema("claro"));
    expect(document.documentElement.dataset.tema).toBeUndefined();
    expect(localStorage.getItem(CLAVE_TEMA)).toBe("claro");
  });

  it("con Sistema, el tema cambia en el momento en que cambia el del sistema operativo", () => {
    const sistema = sistemaFalso(false);
    render(<Muestra />);
    act(() => elegirTema("sistema"));
    expect(screen.getByTestId("preferencia").textContent).toBe("sistema");
    expect(screen.getByTestId("tema").textContent).toBe("claro");
    act(() => sistema.cambiar(true));
    expect(screen.getByTestId("tema").textContent).toBe("oscuro");
    expect(document.documentElement.dataset.tema).toBe("oscuro");
    act(() => sistema.cambiar(false));
    expect(document.documentElement.dataset.tema).toBeUndefined();
  });

  it("con Claro u Oscuro elegido, un cambio del sistema operativo no lo toca", () => {
    const sistema = sistemaFalso(false);
    render(<Muestra />);
    act(() => elegirTema("claro"));
    act(() => sistema.cambiar(true));
    expect(screen.getByTestId("tema").textContent).toBe("claro");
    expect(document.documentElement.dataset.tema).toBeUndefined();
  });

  it("arranca con la preferencia guardada y deja de escuchar al sistema cuando nadie muestra el tema", () => {
    const sistema = sistemaFalso(true);
    localStorage.setItem(CLAVE_TEMA, "sistema");
    const { unmount } = render(<Muestra />);
    expect(screen.getByTestId("preferencia").textContent).toBe("sistema");
    expect(screen.getByTestId("tema").textContent).toBe("oscuro");
    expect(sistema.oyentes.size).toBe(1);
    unmount();
    expect(sistema.oyentes.size).toBe(0);
  });
});
