// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it } from "vitest";
import { ConmutadorDeTema } from "./Banda.tsx";
import { CLAVE_TEMA } from "./tema.ts";

afterEach(() => {
  cleanup();
  localStorage.clear();
  delete document.documentElement.dataset.tema;
});

describe("conmutador del tema", () => {
  it("la barra de escritorio y el panel del teléfono comparten el tema: cambiar uno cambia los dos", async () => {
    render(
      <>
        <ConmutadorDeTema />
        <ConmutadorDeTema />
      </>,
    );
    const [uno, otro] = screen.getAllByRole("button", { name: "Tema oscuro" });
    expect(uno?.getAttribute("aria-pressed")).toBe("false");
    await userEvent.click(uno as HTMLElement);
    expect(document.documentElement.dataset.tema).toBe("oscuro");
    expect(localStorage.getItem(CLAVE_TEMA)).toBe("oscuro");
    expect(otro?.getAttribute("aria-pressed")).toBe("true");
    await userEvent.click(otro as HTMLElement);
    expect(uno?.getAttribute("aria-pressed")).toBe("false");
    expect(document.documentElement.dataset.tema).toBeUndefined();
  });

  it("arranca con el tema que index.html aplicó antes del primer pintado", () => {
    localStorage.setItem(CLAVE_TEMA, "oscuro");
    document.documentElement.dataset.tema = "oscuro";
    render(<ConmutadorDeTema />);
    expect(screen.getByRole("button", { name: "Tema oscuro" }).getAttribute("aria-pressed")).toBe("true");
  });
});
