// @vitest-environment jsdom
import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { useVueltaDeCache } from "./useVueltaDeCache.ts";

afterEach(cleanup);

const mostrar = (persisted: boolean) =>
  act(() => {
    window.dispatchEvent(new PageTransitionEvent("pageshow", { persisted }));
  });

describe("vuelta de la caché del navegador (bfcache)", () => {
  it("avisa solo cuando la página se restaura de la caché, no en una carga normal", () => {
    const alVolver = vi.fn();
    renderHook(() => useVueltaDeCache(alVolver));
    mostrar(false);
    expect(alVolver).not.toHaveBeenCalled();
    mostrar(true);
    expect(alVolver).toHaveBeenCalledTimes(1);
  });

  it("usa la última función que recibió y deja de escuchar al desmontar", () => {
    const primera = vi.fn();
    const segunda = vi.fn();
    const { rerender, unmount } = renderHook(({ f }) => useVueltaDeCache(f), { initialProps: { f: primera } });
    rerender({ f: segunda });
    mostrar(true);
    expect(primera).not.toHaveBeenCalled();
    expect(segunda).toHaveBeenCalledTimes(1);
    unmount();
    mostrar(true);
    expect(segunda).toHaveBeenCalledTimes(1);
  });
});
