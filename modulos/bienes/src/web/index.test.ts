// @vitest-environment jsdom
import { migaDePagina, puedeVerPagina } from "@crm/ui";
import { describe, expect, it } from "vitest";
import { paginas } from "./index.ts";

describe("páginas que exporta el módulo de bienes (ADR 0010)", () => {
  it("REQ-BIE-008: declara el inventario, el relevamiento y la capa geográfica, de lectura y a todo el ancho", () => {
    expect(paginas.map((p) => [p.ruta, migaDePagina(p, {}), p.ancho, p.permiso])).toEqual([
      ["/", "Inventario", "completo", "leer"],
      ["/relevamiento", "Relevamiento", "completo", "leer"],
      ["/capa", "Capa de bienes", "completo", "leer"],
    ]);
  });

  it("la CNRT las ve: son de lectura", () => {
    const cnrt = { id: "u-cnrt", nombre: "CNRT", empresa: "cnrt", roles: ["cnrt"] as const };
    expect(paginas.every((p) => puedeVerPagina(cnrt, p))).toBe(true);
  });

  it("cada página carga su componente de forma diferida, como export por defecto", async () => {
    for (const pagina of paginas) {
      const { default: Componente } = await pagina.componente();
      expect(typeof Componente).toBe("function");
    }
  });
});
