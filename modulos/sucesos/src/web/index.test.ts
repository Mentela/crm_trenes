// @vitest-environment jsdom
import { migaDePagina, puedeVerPagina } from "@crm/ui";
import { describe, expect, it } from "vitest";
import { paginas } from "./index.ts";

describe("páginas que exporta el módulo de sucesos (ADR 0010)", () => {
  it("REQ-SUC-001: declara el aviso nuevo, de escritura y a todo el ancho", () => {
    expect(paginas.map((p) => [p.ruta, migaDePagina(p, {}), p.ancho, p.permiso])).toEqual([
      ["/nuevo", "Aviso nuevo", "completo", "escribir"],
    ]);
  });

  it("la CNRT no la ve (técnico 10.2) y el centro de control sí", () => {
    const cnrt = { id: "u-cnrt", nombre: "CNRT", empresa: "cnrt", roles: ["cnrt"] as const };
    const cct = { id: "u-cct", nombre: "CCT", empresa: "concesionaria", roles: ["concesionario"] as const };
    expect(paginas.every((p) => !puedeVerPagina(cnrt, p))).toBe(true);
    expect(paginas.every((p) => puedeVerPagina(cct, p))).toBe(true);
  });

  it("cada página carga su componente de forma diferida, como export por defecto", async () => {
    for (const pagina of paginas) {
      const { default: Componente } = await pagina.componente();
      expect(typeof Componente).toBe("function");
    }
  });
});
