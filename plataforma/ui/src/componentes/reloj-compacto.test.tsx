// @vitest-environment jsdom
// T1-193: en el reloj compacto la leyenda («restan · por vencer») parte en renglones en vez de desbordar su
// columna de `calc(var(--cifra-ancho) * 0.7)` con la fuente de respaldo o el texto al 200 %
// (WCAG 2.2, 1.4.4 cambio de tamaño del texto y 1.4.10 reflujo). El reloj normal no cambia.
import { readFileSync } from "node:fs";
import path from "node:path";
import { cleanup, render, screen } from "@testing-library/react";
import axe from "axe-core";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { RelojDePlazo } from "./RelojDePlazo.tsx";

// Vitest no inyecta el CSS importado por el componente: se carga a mano para que jsdom resuelva la cascada.
const css = readFileSync(path.join(import.meta.dirname, "reloj.css"), "utf8");
let hoja: HTMLStyleElement;

beforeAll(() => {
  hoja = document.createElement("style");
  hoja.textContent = css;
  document.head.append(hoja);
});
afterAll(() => hoja.remove());
afterEach(cleanup);

const inicio = new Date("2026-12-14T12:00:00Z");
const vence = new Date("2026-12-15T12:00:00Z");
const POR_VENCER = new Date("2026-12-15T09:00:00Z");

const reloj = (nombre: string, compacto: boolean) => {
  render(
    <RelojDePlazo
      nombre={nombre}
      norma="Contrato 24.3.1"
      inicio={inicio}
      vence={vence}
      ahora={POR_VENCER}
      compacto={compacto}
    />,
  );
  const grupo = screen.getByRole("group", { name: nombre });
  const cifra = grupo.querySelector<HTMLElement>(".reloj__cifra");
  const leyenda = cifra?.querySelector("small");
  if (!cifra || !leyenda) throw new Error("el reloj no tiene cifra con leyenda");
  return { grupo, cifra, leyenda };
};

describe("RelojDePlazo compacto: la leyenda no desborda su columna", () => {
  it("la leyenda del reloj compacto parte en renglones en vez de desbordar", () => {
    const { leyenda } = reloj("Hecho relevante a la CNRT", true);
    expect(leyenda.textContent).toBe("restan · por vencer");
    expect(getComputedStyle(leyenda).whiteSpace).toBe("normal");
    // Si una palabra sola no entra (texto al 200 %), se corta dentro de la columna en vez de salirse.
    expect(getComputedStyle(leyenda).overflowWrap).toBe("break-word");
  });

  it("la cifra del reloj compacto parte entre grupos, nunca entre el número y su unidad", () => {
    const { cifra } = reloj("Hecho relevante a la CNRT", true);
    const tiempo = cifra.querySelector("time");
    if (!tiempo) throw new Error("la cifra no tiene <time>");
    // Los grupos son ítems de una caja flexible que baja de renglón; adentro de cada uno no se parte.
    expect(getComputedStyle(tiempo).display).toBe("flex");
    expect(getComputedStyle(tiempo).flexWrap).toBe("wrap");
    expect(getComputedStyle(cifra).whiteSpace).toBe("nowrap");
    // «3 h» es un solo grupo: sin corte adentro.
    expect(tiempo.querySelectorAll(".reloj__corte")).toHaveLength(0);
  });

  it("el reloj normal no cambia: su leyenda sigue en un renglón, como la cifra", () => {
    const { cifra, leyenda } = reloj("Hecho relevante a la CNRT", false);
    expect(getComputedStyle(cifra).whiteSpace).toBe("nowrap");
    expect(getComputedStyle(leyenda).whiteSpace).toBe("nowrap");
    expect(getComputedStyle(leyenda).overflowWrap).toBe("normal");
  });

  it("el orden de lectura no cambia: nombre, cifra y después la leyenda con el estado", () => {
    const { grupo } = reloj("Hecho relevante a la CNRT", true);
    expect(grupo.textContent).toBe("Hecho relevante a la CNRTContrato 24.3.13 hrestan · por vencer");
  });

  it("axe no encuentra violaciones en el reloj compacto por vencer", async () => {
    const { grupo } = reloj("Hecho relevante a la CNRT", true);
    const resultado = await axe.run(grupo, { runOnly: { type: "tag", values: ["wcag2a", "wcag2aa", "wcag22aa"] } });
    expect(resultado.violations.map((v) => `${v.id}: ${v.help}`)).toEqual([]);
  });
});
