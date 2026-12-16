// @vitest-environment jsdom
// T1-331: el pie de error de Campo y el giro de carga de Boton salen de @crm/ui para los controles propios de los
// módulos, con el mismo marcado que ya dibujaban Campo y Boton.
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import * as publico from "../index.ts";
import { Boton } from "./Boton.tsx";
import { Campo } from "./Campo.tsx";
import { GiroDeCarga } from "./GiroDeCarga.tsx";
import { PieDeError } from "./PieDeError.tsx";

afterEach(cleanup);

describe("PieDeError", () => {
  it("es un p.campo__error con el id pedido, el ícono decorativo y el mensaje", () => {
    const { container } = render(<PieDeError id="via-error">Elegí un ramal.</PieDeError>);
    const pie = container.querySelector("#via-error");
    expect(pie?.tagName).toBe("P");
    expect(pie?.className).toBe("campo__error");
    const icono = pie?.querySelector("svg");
    expect(icono?.getAttribute("aria-hidden")).toBe("true");
    expect(pie?.querySelector("span")?.textContent).toBe("Elegí un ramal.");
    // El ícono es decorativo: lo que se lee es solo el mensaje (WCAG 1.4.1 y 3.3.1).
    expect(pie?.textContent).toBe("Elegí un ramal.");
  });

  it("Campo con error dibuja el mismo marcado que PieDeError", () => {
    const { container } = render(<Campo id="km" etiqueta="Kilómetro" error="Falta el kilómetro." />);
    const enCampo = container.querySelector("#km-error");
    const suelto = render(<PieDeError id="km-error">Falta el kilómetro.</PieDeError>).container.firstElementChild;
    expect(enCampo?.outerHTML).toBe(suelto?.outerHTML);
    const input = screen.getByLabelText("Kilómetro");
    expect(input.getAttribute("aria-describedby")).toBe("km-error");
  });
});

describe("GiroDeCarga", () => {
  it("es el ícono que gira, con boton__giro y oculto a los lectores", () => {
    const { container } = render(<GiroDeCarga />);
    const icono = container.querySelector("svg");
    expect(icono?.getAttribute("class")).toContain("boton__giro");
    expect(icono?.getAttribute("aria-hidden")).toBe("true");
  });

  it("Boton cargando dibuja el mismo giro que GiroDeCarga", () => {
    render(<Boton cargando>Enviar</Boton>);
    const enBoton = screen.getByRole("button", { name: "Enviar" }).querySelector("svg");
    const suelto = render(<GiroDeCarga />).container.querySelector("svg");
    expect(enBoton?.outerHTML).toBe(suelto?.outerHTML);
  });
});

describe("entrada pública", () => {
  it("exporta PieDeError y GiroDeCarga", () => {
    expect(publico.PieDeError).toBe(PieDeError);
    expect(publico.GiroDeCarga).toBe(GiroDeCarga);
  });
});
