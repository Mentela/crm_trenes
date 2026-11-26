// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { EncabezadoPagina } from "./EncabezadoPagina.tsx";

afterEach(cleanup);

describe("encabezado de página", () => {
  it("lleva título, bajada, acciones y título de la pestaña del navegador", () => {
    render(<EncabezadoPagina titulo="Sucesos" bajada="Tres abiertos" extra={<button type="button">Nuevo</button>} />);
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("Sucesos");
    expect(screen.getByText("Tres abiertos")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Nuevo" })).toBeTruthy();
    expect(document.title).toBe("Sucesos · CRM ferroviario");
    expect(screen.queryByRole("navigation")).toBeNull();
  });

  it("con pestañas, las pone en una navegación nombrada por la página, fuera del encabezado (para que se peguen)", () => {
    render(
      <EncabezadoPagina
        titulo="SUC-2027-0012"
        pestanas={
          <>
            <a href="#resumen" aria-current="page">
              Resumen
            </a>
            <a href="#medidas">Medidas</a>
          </>
        }
      />,
    );
    const pestanas = screen.getByRole("navigation", { name: "Secciones de SUC-2027-0012" });
    expect(pestanas.querySelectorAll("a")).toHaveLength(2);
    expect(pestanas.closest("header")).toBeNull();
  });
});
