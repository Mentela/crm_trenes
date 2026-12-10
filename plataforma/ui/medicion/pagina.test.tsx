// @vitest-environment jsdom
// T1-247: la página que mide el reloj compacto en Chromium, Firefox y WebKit es la misma que midió T1-215:
// `tokens.css`, `base.css` y `reloj.css`, cuatro relojes compactos en una lista de 560 px, en tema claro u oscuro
// y con el texto normal o al 200 % (WCAG 2.2, 1.4.4). El zoom al 200 % lo pone el script (viewport a la mitad).
import { describe, expect, it } from "vitest";
import { paginaDeMedicion, RELOJES, textoAl200 } from "./pagina.tsx";

const documento = (html: string) => new DOMParser().parseFromString(html, "text/html");

describe("Página de medición del reloj compacto", () => {
  it("tiene los cuatro relojes compactos de T1-215, con sus cifras y estados", () => {
    const doc = documento(paginaDeMedicion({ tema: "claro", texto: "normal" }));
    const relojes = [...doc.querySelectorAll<HTMLElement>(".reloj")];
    expect(relojes).toHaveLength(4);
    expect(relojes.every((r) => r.classList.contains("reloj--compacto"))).toBe(true);
    expect(relojes.map((r) => r.querySelector("time")?.textContent)).toEqual([
      "2 h 15 min",
      "23 h 59 min",
      "1 d 4 h",
      "15/12 04:00",
    ]);
    expect(relojes.map((r) => [...r.classList].find((c) => c !== "reloj" && c !== "reloj--compacto"))).toEqual([
      "reloj--por-vencer",
      "reloj--cumplido-tarde",
      "reloj--vencido",
      "reloj--cumplido",
    ]);
    expect(RELOJES.map((r) => r.cifra)).toEqual(["2 h 15 min", "23 h 59 min", "1 d 4 h", "15/12 04:00"]);
  });

  it("los relojes van en una lista de 560 px, con los estilos del sistema y el idioma de la página", () => {
    const doc = documento(paginaDeMedicion({ tema: "claro", texto: "normal" }));
    const lista = doc.querySelector<HTMLElement>(".lista-de-relojes");
    expect(lista?.querySelectorAll(".reloj")).toHaveLength(4);
    expect(doc.documentElement.lang).toBe("es-AR");
    const estilos = [...doc.querySelectorAll("style")].map((s) => s.textContent ?? "").join("\n");
    expect(estilos).toContain("max-width: 560px");
    expect(estilos).toContain("--cifra-separacion"); // tokens.css
    expect(estilos).toContain(".reloj--compacto .reloj__corte"); // reloj.css
    expect(estilos).toContain("box-sizing"); // base.css
  });

  it("el tema oscuro es el del sistema: data-tema en la raíz", () => {
    expect(documento(paginaDeMedicion({ tema: "oscuro", texto: "normal" })).documentElement.dataset.tema).toBe(
      "oscuro",
    );
    expect(documento(paginaDeMedicion({ tema: "claro", texto: "normal" })).documentElement.dataset.tema).toBe(
      undefined,
    );
  });

  it("el texto al 200 % duplica cada token --texto-* en px, después de tokens.css", () => {
    const duplicados = textoAl200();
    expect(duplicados).toContain("--texto-dato: 28px;");
    expect(duplicados).toContain("--texto-dato-chico: 23px;");
    expect(duplicados).toContain("--texto-dato-grande: 38px;");
    expect(duplicados).not.toContain("--texto-campo:"); // es var(--texto-cuerpo): sigue al duplicado
    const conTexto = paginaDeMedicion({ tema: "claro", texto: "200" });
    expect(conTexto).toContain(duplicados);
    expect(conTexto.indexOf(duplicados)).toBeGreaterThan(conTexto.indexOf("--cifra-separacion"));
    expect(paginaDeMedicion({ tema: "claro", texto: "normal" })).not.toContain(duplicados);
  });
});
