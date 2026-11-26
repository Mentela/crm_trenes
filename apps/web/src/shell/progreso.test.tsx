// @vitest-environment jsdom
import { act, cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { BarraDeProgreso, CIERRE_DE_PROGRESO, RETARDO_DE_PROGRESO } from "./BarraDeProgreso.tsx";

// Barra fina de progreso al navegar (T0-35): solo para las rutas que tardan.

const barra = () => screen.queryByRole("progressbar", { name: "Cargando la página" });

beforeEach(() => vi.useFakeTimers());

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe("barra de progreso de navegación", () => {
  it("una navegación que resuelve antes del retardo no la muestra", () => {
    const { rerender } = render(<BarraDeProgreso pendiente={false} />);
    rerender(<BarraDeProgreso pendiente />);
    act(() => vi.advanceTimersByTime(RETARDO_DE_PROGRESO - 1));
    rerender(<BarraDeProgreso pendiente={false} />);
    act(() => vi.advanceTimersByTime(CIERRE_DE_PROGRESO * 2));
    expect(barra()).toBeNull();
  });

  it("una que tarda la muestra hasta que termina; al terminar se llena y se va", () => {
    const { rerender } = render(<BarraDeProgreso pendiente={false} />);
    rerender(<BarraDeProgreso pendiente />);
    expect(barra()).toBeNull();
    act(() => vi.advanceTimersByTime(RETARDO_DE_PROGRESO));
    expect(barra()?.className).toBe("progreso progreso--cargando");
    rerender(<BarraDeProgreso pendiente={false} />);
    expect(barra()?.className).toBe("progreso progreso--terminando");
    act(() => vi.advanceTimersByTime(CIERRE_DE_PROGRESO));
    expect(barra()).toBeNull();
  });
});
