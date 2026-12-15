// @vitest-environment jsdom
// T1-215: en el reloj compacto la cifra parte entre grupos («2 h» / «15 min») y nunca entre el número y su unidad,
// para no desbordar su columna con el texto al 200 % (WCAG 2.2, 1.4.4 y 1.4.10); la leyenda partida usa el
// interlineado del texto corrido y corta entre palabras, con guiones, en vez de en cualquier letra (1.4.12).
import { readFileSync } from "node:fs";
import path from "node:path";
import { cleanup, render, screen, within } from "@testing-library/react";
import axe from "axe-core";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { RelojDePlazo } from "./RelojDePlazo.tsx";

// Vitest no inyecta el CSS importado por el componente: se carga a mano para que jsdom resuelva la cascada, con
// los tokens para que resuelva el interlineado y el cuerpo de la leyenda.
const css = ["../estilo/tokens.css", "reloj.css"]
  .map((archivo) => readFileSync(path.join(import.meta.dirname, archivo), "utf8"))
  .join("\n");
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
// Restan 2 h 15 min: dos grupos.
const AHORA = new Date("2026-12-15T09:45:00Z");

const reloj = (compacto: boolean, extra: { cumplido?: Date } = {}) => {
  render(
    <RelojDePlazo
      nombre="Hecho relevante a la CNRT"
      norma="Contrato 24.3.1"
      inicio={inicio}
      vence={vence}
      ahora={AHORA}
      compacto={compacto}
      {...extra}
    />,
  );
  const grupo = screen.getByRole("group", { name: "Hecho relevante a la CNRT" });
  const cifra = grupo.querySelector<HTMLElement>(".reloj__cifra");
  const tiempo = cifra?.querySelector("time");
  const leyenda = cifra?.querySelector("small");
  if (!cifra || !tiempo || !leyenda) throw new Error("el reloj no tiene cifra con leyenda");
  // Los tramos de texto que el corte separa: cada uno es un ítem anónimo de la caja flexible del compacto.
  const tramos: string[] = [];
  let tramo = "";
  for (const nodo of tiempo.childNodes) {
    if (nodo.nodeType === Node.TEXT_NODE) tramo += nodo.textContent ?? "";
    else if (nodo instanceof HTMLElement && nodo.classList.contains("reloj__corte")) {
      tramos.push(tramo);
      tramo = "";
    } else throw new Error(`la cifra solo lleva texto y cortes, no ${nodo.nodeName}`);
  }
  tramos.push(tramo);
  const cortes = [...tiempo.querySelectorAll<HTMLElement>(".reloj__corte")];
  return { grupo, cifra, tiempo, leyenda, tramos, cortes };
};

describe("RelojDePlazo compacto: la cifra parte entre grupos", () => {
  it("un corte separa los grupos; cada uno queda entero, con su número y su unidad", () => {
    const { cifra, tiempo, tramos } = reloj(true);
    expect(tramos.map((t) => t.trim())).toEqual(["2 h", "15 min"]);
    expect(getComputedStyle(tiempo).display).toBe("flex");
    expect(getComputedStyle(tiempo).flexWrap).toBe("wrap");
    expect(getComputedStyle(cifra).whiteSpace).toBe("nowrap");
  });

  it("el corte no ocupa lugar ni suma separación: va fuera del flujo y vacío", () => {
    const { cortes } = reloj(true);
    expect(cortes).toHaveLength(1);
    for (const corte of cortes) {
      expect(corte.textContent).toBe("");
      expect(getComputedStyle(corte).position).toBe("absolute");
    }
  });

  it("el texto de la cifra no cambia: va directo en <time>, con espacios comunes y sin espacios duros", () => {
    const { tiempo, grupo } = reloj(true);
    expect(tiempo.textContent).toBe("2 h 15 min");
    expect(within(grupo).getByText("2 h 15 min").tagName).toBe("TIME");
    expect(grupo.textContent).toBe("Hecho relevante a la CNRTContrato 24.3.12 h 15 minrestan · por vencer");
  });

  it("la fecha de un plazo cumplido parte entre el día y la hora, nunca dentro de ellos", () => {
    const { tramos, tiempo } = reloj(true, { cumplido: new Date("2026-12-15T07:00:00Z") });
    expect(tramos.map((t) => t.trim())).toEqual(["15/12", "04:00"]);
    expect(tiempo.textContent).toBe("15/12 04:00");
  });

  it("el reloj normal no cambia: la cifra sigue en línea y en un renglón", () => {
    const { cifra, tiempo, cortes } = reloj(false);
    expect(getComputedStyle(cifra).whiteSpace).toBe("nowrap");
    expect(getComputedStyle(tiempo).display).toBe("inline");
    for (const corte of cortes) expect(getComputedStyle(corte).position).toBe("static");
    expect(tiempo.textContent).toBe("2 h 15 min");
  });

  it("axe no encuentra violaciones en el reloj compacto con dos grupos", async () => {
    const { grupo } = reloj(true);
    const resultado = await axe.run(grupo, { runOnly: { type: "tag", values: ["wcag2a", "wcag2aa", "wcag22aa"] } });
    expect(resultado.violations.map((v) => `${v.id}: ${v.help}`)).toEqual([]);
  });
});

describe("RelojDePlazo compacto: la leyenda partida se lee como texto corrido", () => {
  it("usa el interlineado del texto corrido, no el de las cifras de un renglón", () => {
    const { leyenda } = reloj(true);
    const raiz = getComputedStyle(document.documentElement);
    const interlinea = Number(raiz.getPropertyValue("--interlinea"));
    const deDato = Number(raiz.getPropertyValue("--interlinea-dato"));
    const cuerpo = Number.parseFloat(getComputedStyle(leyenda).fontSize);
    expect(interlinea).toBeGreaterThan(deDato);
    expect(Number.parseFloat(getComputedStyle(leyenda).lineHeight)).toBeCloseTo(interlinea * cuerpo);
  });

  it("corta entre palabras y, si una no entra, con guion; nunca en cualquier letra", () => {
    const { leyenda } = reloj(true);
    const estilo = getComputedStyle(leyenda);
    expect(estilo.overflowWrap).toBe("break-word");
    expect(estilo.getPropertyValue("hyphens")).toBe("auto");
  });
});
