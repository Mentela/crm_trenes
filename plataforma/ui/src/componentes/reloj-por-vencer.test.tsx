// @vitest-environment jsdom
// T1-176: el estado «por vencer» se dice en palabras dentro del reloj, no solo con el color de la cinta
// (WCAG 2.2, 1.4.1 uso del color y 1.3.1 información y relaciones).
import { cleanup, render, screen, within } from "@testing-library/react";
import axe from "axe-core";
import { afterEach, describe, expect, it } from "vitest";
import { RelojDePlazo } from "./RelojDePlazo.tsx";

afterEach(cleanup);

const inicio = new Date("2026-12-14T12:00:00Z");
const vence = new Date("2026-12-15T12:00:00Z");

type Caso = { ahora: Date; cumplido?: Date; compacto?: boolean };

const reloj = ({ ahora, cumplido, compacto }: Caso) => {
  render(
    <RelojDePlazo
      nombre="Hecho relevante a la CNRT"
      norma="Contrato 24.3.1"
      inicio={inicio}
      vence={vence}
      cumplido={cumplido}
      ahora={ahora}
      compacto={compacto}
    />,
  );
  return screen.getByRole("group", { name: "Hecho relevante a la CNRT" });
};

const POR_VENCER = new Date("2026-12-15T09:00:00Z");
const CORRIENDO = new Date("2026-12-14T18:00:00Z");

describe("RelojDePlazo: «por vencer» dicho en palabras", () => {
  it("un reloj por vencer lo dice con un texto visible dentro del group", () => {
    const grupo = reloj({ ahora: POR_VENCER });
    expect(grupo.className).toContain("reloj--por-vencer");
    const texto = within(grupo).getByText("por vencer");
    expect(texto.getAttribute("aria-hidden")).toBeNull();
    expect(texto.closest("[aria-hidden='true']")).toBeNull();
    expect(texto.closest(".reloj__cifra")).not.toBeNull();
    // La leyenda sigue diciendo cuánto resta, aparte del estado.
    expect(within(grupo).getByText("restan")).toBeTruthy();
    // Separados por espacios: el lector no lee «restanpor vencer»; el punto del medio es solo visual.
    expect(texto.closest("small")?.textContent).toBe("restan · por vencer");
  });

  it("también en la versión compacta", () => {
    const grupo = reloj({ ahora: POR_VENCER, compacto: true });
    expect(within(grupo).getByText("por vencer")).toBeTruthy();
  });

  it("un reloj que corre no dice «por vencer»", () => {
    const grupo = reloj({ ahora: CORRIENDO });
    expect(grupo.className).toContain("reloj--corriendo");
    expect(within(grupo).queryByText(/por vencer/)).toBeNull();
    expect(within(grupo).getByText("restan")).toBeTruthy();
  });

  it("vencido, cumplido y cumplido tarde siguen con su leyenda y sin «por vencer»", () => {
    const casos: [Caso, string, string][] = [
      [{ ahora: new Date("2026-12-15T13:30:00Z") }, "reloj--vencido", "vencido hace"],
      [{ ahora: POR_VENCER, cumplido: new Date("2026-12-15T08:00:00Z") }, "reloj--cumplido", "cumplido"],
      [
        { ahora: POR_VENCER, cumplido: new Date("2026-12-15T14:00:00Z") },
        "reloj--cumplido-tarde",
        "cumplido con atraso",
      ],
    ];
    for (const [caso, clase, leyenda] of casos) {
      const grupo = reloj(caso);
      expect(grupo.className).toContain(clase);
      expect(within(grupo).getByText(leyenda).tagName).toBe("SMALL");
      expect(within(grupo).queryByText(/por vencer/)).toBeNull();
      cleanup();
    }
  });

  it("axe no encuentra violaciones en los relojes por vencer y corriendo", async () => {
    const { container } = render(
      <main>
        <RelojDePlazo nombre="Por vencer" norma="Contrato 24.3.1" inicio={inicio} vence={vence} ahora={POR_VENCER} />
        <RelojDePlazo nombre="Corriendo" norma="Contrato 24.3.1" inicio={inicio} vence={vence} ahora={CORRIENDO} />
        <RelojDePlazo
          nombre="Compacto"
          norma="Contrato 24.3.1"
          inicio={inicio}
          vence={vence}
          ahora={POR_VENCER}
          compacto
        />
      </main>,
    );
    const resultado = await axe.run(container, { runOnly: { type: "tag", values: ["wcag2a", "wcag2aa", "wcag22aa"] } });
    expect(resultado.violations.map((v) => `${v.id}: ${v.help}`)).toEqual([]);
  });
});
